/**
 * CanvasText – Smart Canvas Text Extractor
 * content.js
 *
 * Content script bridging webpage DOM with Chrome extension:
 * - Coordinates with CanvasDetector (P1)
 * - Receives and validates text interception events from MAIN world (P2)
 * - Manages in-memory capture buffer with strict limits and sanitation
 * - Performs health handshakes (ping/pong) with MAIN world interceptor
 * - Handles popup queries, scanning, highlighting, and capture controls
 * - Reports canvas counts to background service worker for badge updates
 */

(function () {
  'use strict';

  // Guard against multiple injections
  if (window.__canvasTextContentScriptLoaded) {
    return;
  }
  window.__canvasTextContentScriptLoaded = true;

  // Ensure detector is present
  const detector = window.__canvasTextDetectorInstance || new window.CanvasDetector();
  window.__canvasTextDetectorInstance = detector;

  // Initialize detection engine
  const initialCanvases = detector.init();

  // Fit Semantics Extractor (WorkScribe / Semantics DOM trees)
  let fitExtractor = null;
  if (typeof window.FitSemanticsExtractor === 'function') {
    fitExtractor = window.__fitSemanticsExtractorInstance || new window.FitSemanticsExtractor();
    window.__fitSemanticsExtractorInstance = fitExtractor;
    fitExtractor.init();
  }

  // Helper to report status to background service worker
  function reportCountToBackground(canvases) {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        const visibleCount = canvases.filter((c) => c.visibility && c.visibility.isVisible).length;
        chrome.runtime.sendMessage({
          action: 'CANVAS_COUNT_UPDATED',
          count: canvases.length,
          visibleCount
        }).catch(() => {
          // Extension context may be invalidated during reload; safe to ignore
        });
      } catch (_) {}
    }
  }

  // Report initial counts
  reportCountToBackground(initialCanvases);

  // Listen for detector changes (dynamic additions, removals, resizes)
  detector.on('change', (canvases) => {
    reportCountToBackground(canvases);
  });

  // =========================================================================
  // P2: Text Interception Bridge & Health Management
  // =========================================================================

  const MAX_CAPTURE_STORAGE = 1000;
  const capturedRecords = [];
  const seenRecordIds = new Set();
  let captureEnabled = true;

  const EVENT_DISPATCH = '__CANVASTEXT_CAPTURE_BATCH__';
  const EVENT_CONTROL = '__CANVASTEXT_CONTROL_EVENT__';
  const EVENT_PING = '__CANVASTEXT_PING__';
  const EVENT_PONG = '__CANVASTEXT_PONG__';
  const EVENT_ACK = '__CANVASTEXT_BRIDGE_ACK__';

  // Interception Health State
  const healthState = {
    interceptorInjected: false,
    bridgeConnected: false,
    lastPongReceived: 0,
    totalCallsReportedByInterceptor: 0,
    lastCaptureTimestamp: 0,
    lastError: null
  };

  /**
   * Validate incoming record from untrusted MAIN world
   */
  function isValidRecord(rec) {
    if (!rec || typeof rec !== 'object') return false;
    if (typeof rec.id !== 'string') return false;
    if (rec.method !== 'fillText' && rec.method !== 'strokeText') return false;
    if (typeof rec.text !== 'string' || rec.text.length > 2000) return false;
    if (typeof rec.x !== 'number' || isNaN(rec.x)) return false;
    if (typeof rec.y !== 'number' || isNaN(rec.y)) return false;
    return true;
  }

  /**
   * Dispatch control event to MAIN world via document (with window fallback)
   */
  function sendBridgeControl(action, payload = {}) {
    try {
      const evt = new CustomEvent(EVENT_CONTROL, {
        bubbles: true,
        composed: true,
        detail: { action, ...payload, timestamp: Date.now() }
      });
      if (typeof document !== 'undefined' && document.dispatchEvent) {
        document.dispatchEvent(evt);
      } else if (typeof window !== 'undefined' && window.dispatchEvent) {
        window.dispatchEvent(evt);
      }
    } catch (err) {
      healthState.lastError = err && err.message;
    }
  }

  /**
   * Ping the MAIN world interceptor to verify its availability
   */
  function pingInterceptor(requestId = null) {
    try {
      const pingEvt = new CustomEvent(EVENT_PING, {
        bubbles: true,
        composed: true,
        detail: { source: 'content-script', requestId, timestamp: Date.now() }
      });
      if (typeof document !== 'undefined' && document.dispatchEvent) {
        document.dispatchEvent(pingEvt);
      } else if (typeof window !== 'undefined' && window.dispatchEvent) {
        window.dispatchEvent(pingEvt);
      }
    } catch (err) {
      healthState.lastError = err && err.message;
    }
  }

  /**
   * Acknowledge bridge connection into DOM for diagnostic verification
   */
  function sendBridgeAck(requestId = null) {
    try {
      const ackEvt = new CustomEvent(EVENT_ACK, {
        bubbles: true,
        composed: true,
        detail: {
          bridgeConnected: true,
          interceptorInjected: healthState.interceptorInjected,
          recordsCount: capturedRecords.length,
          source: 'content-script',
          version: 'P2',
          requestId,
          timestamp: Date.now()
        }
      });
      if (typeof document !== 'undefined' && document.dispatchEvent) {
        document.dispatchEvent(ackEvt);
      } else if (typeof window !== 'undefined' && window.dispatchEvent) {
        window.dispatchEvent(ackEvt);
      }
    } catch (_) {}
  }

  /**
   * Handle incoming pong from MAIN world interceptor
   */
  function handlePong(event) {
    if (!event || !event.detail) return;
    if (event._ctPongReceivedByContent) return;
    event._ctPongReceivedByContent = true;

    const d = event.detail;
    if (d.source === 'content-script') return;

    healthState.interceptorInjected = Boolean(d.installed && d.hooked);
    healthState.bridgeConnected = true;
    healthState.lastPongReceived = Date.now();
    if (typeof d.totalCaptured === 'number') {
      healthState.totalCallsReportedByInterceptor = d.totalCaptured;
    }

    sendBridgeAck(d.requestId || null);
  }

  /**
   * Handle ping from page DOM to acknowledge bridge or query interceptor
   */
  function handlePingFromDOM(event) {
    if (!event || event._ctPingHandledByContent) return;
    event._ctPingHandledByContent = true;

    const requestId = event.detail && event.detail.requestId ? event.detail.requestId : null;
    if (healthState.bridgeConnected) {
      sendBridgeAck(requestId);
    } else {
      pingInterceptor(requestId);
    }
  }

  // Listen on document with window fallback
  if (typeof document !== 'undefined') {
    document.addEventListener(EVENT_PONG, handlePong);
    document.addEventListener(EVENT_PING, handlePingFromDOM);
  } else if (typeof window !== 'undefined') {
    window.addEventListener(EVENT_PONG, handlePong);
    window.addEventListener(EVENT_PING, handlePingFromDOM);
  }

  /**
   * Process a captured batch of records
   */
  function handleCaptureBatch(event) {
    if (!captureEnabled) return;
    if (!event || !event.detail || !Array.isArray(event.detail.batch)) return;

    // Receiving a batch proves the bridge is functioning
    healthState.interceptorInjected = true;
    healthState.bridgeConnected = true;

    const batch = event.detail.batch;
    for (const raw of batch) {
      if (!isValidRecord(raw)) continue;

      // Prevent duplicate ingestion if both document and window events fired
      if (seenRecordIds.has(raw.id)) continue;
      seenRecordIds.add(raw.id);

      // Keep seenRecordIds bounded
      if (seenRecordIds.size > MAX_CAPTURE_STORAGE * 2) {
        const firstHalf = Array.from(seenRecordIds).slice(0, MAX_CAPTURE_STORAGE);
        for (const id of firstHalf) {
          seenRecordIds.delete(id);
        }
      }

      // Sanitize and normalize record
      const record = {
        id: raw.id,
        canvasId: typeof raw.canvasId === 'string' ? raw.canvasId : 'unknown-canvas',
        canvasWidth: Number(raw.canvasWidth) || 0,
        canvasHeight: Number(raw.canvasHeight) || 0,
        method: raw.method,
        text: String(raw.text),
        x: Math.round(raw.x * 100) / 100,
        y: Math.round(raw.y * 100) / 100,
        maxWidth: raw.maxWidth !== null && raw.maxWidth !== undefined ? Number(raw.maxWidth) : null,
        font: String(raw.font || '10px sans-serif'),
        fontSize: String(raw.fontSize || '10px'),
        fontFamily: String(raw.fontFamily || 'sans-serif'),
        fontWeight: String(raw.fontWeight || 'normal'),
        fontStyle: String(raw.fontStyle || 'normal'),
        textAlign: String(raw.textAlign || 'start'),
        textBaseline: String(raw.textBaseline || 'alphabetic'),
        fillStyle: String(raw.fillStyle || '#000000'),
        strokeStyle: String(raw.strokeStyle || '#000000'),
        timestamp: Number(raw.timestamp) || Date.now(),
        frameUrl: String(raw.frameUrl || (typeof window !== 'undefined' && window.location ? window.location.href : ''))
      };

      capturedRecords.push(record);
      healthState.lastCaptureTimestamp = record.timestamp;

      // Bound in-memory size
      if (capturedRecords.length > MAX_CAPTURE_STORAGE) {
        capturedRecords.splice(0, capturedRecords.length - MAX_CAPTURE_STORAGE);
      }
    }
  }

  // Listen on both document and window
  if (typeof document !== 'undefined') {
    document.addEventListener(EVENT_DISPATCH, handleCaptureBatch);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener(EVENT_DISPATCH, handleCaptureBatch);
  }

  // Send an initial ping to establish connection state
  pingInterceptor();

  // Calculate unique canvases that had text rendered
  function getUniqueCanvasesCount() {
    const set = new Set();
    for (const r of capturedRecords) {
      if (r.canvasId) set.add(r.canvasId);
    }
    return set.size;
  }

  function inspectWorkScribeEditor(customSelector) {
    let target = null;
    if (customSelector) {
      target = document.querySelector(customSelector);
    } else {
      const candidates = [
        ...document.querySelectorAll('textarea[aria-label="start typing here..."]'),
        ...document.querySelectorAll('textarea[aria-label^="start typing here"]'),
        ...document.querySelectorAll('textarea')
      ];
      const seen = new Set();
      for (const t of candidates) {
        if (seen.has(t)) continue;
        seen.add(t);
        if (t.getAttribute('aria-hidden') === 'true') continue;
        if (t.closest && t.closest('fit-semantics, flt-semantics')) continue;
        const label = (t.getAttribute('aria-label') || '').toLowerCase();
        if (label.includes('start typing') || label.includes('typing here')) {
          target = t;
          break;
        }
      }
    }

    if (!target) {
      return {
        detected: false,
        visible: false,
        editable: false,
        hasExistingContent: false,
        existingLength: 0,
        error: 'Editor not detected.'
      };
    }

    if (target.getAttribute('aria-hidden') === 'true' || (target.closest && target.closest('fit-semantics, flt-semantics'))) {
      return {
        detected: false,
        visible: false,
        editable: false,
        hasExistingContent: false,
        existingLength: 0,
        error: 'Editor not detected.'
      };
    }

    const style = window.getComputedStyle(target);
    const rect = target.getBoundingClientRect();
    const isVisible = style.display !== 'none' &&
                      style.visibility !== 'hidden' &&
                      style.opacity !== '0' &&
                      rect.width > 0 &&
                      rect.height > 0;
    const isEditable = !target.disabled && !target.readOnly;
    const val = typeof target.value === 'string' ? target.value : '';

    return {
      detected: true,
      visible: isVisible,
      editable: isEditable,
      hasExistingContent: val.trim().length > 0,
      existingLength: val.length,
      ariaLabel: target.getAttribute('aria-label') || 'textarea',
      element: target
    };
  }

  // =========================================================================
  // Extension Messaging Protocol (P1 + P2)
  // =========================================================================

  function handleExtensionMessage(request, sender, sendResponse) {
    if (!request || !request.action) {
      return false;
    }

    switch (request.action) {
      // P1 Core Messages
      case 'PING':
        pingInterceptor();
        sendResponse({
          success: true,
          status: 'ready',
          initialized: true,
          interceptorInjected: healthState.interceptorInjected,
          bridgeConnected: healthState.bridgeConnected
        });
        break;

      case 'GET_CANVAS_DATA': {
        const canvases = detector.getCanvases();
        sendResponse({
          success: true,
          canvases,
          pageUrl: window.location.href,
          pageTitle: document.title,
          isIframe: window.self !== window.top
        });
        break;
      }

      case 'SCAN_PAGE': {
        const canvases = detector.scan();
        sendResponse({
          success: true,
          canvases,
          pageUrl: window.location.href,
          pageTitle: document.title,
          isIframe: window.self !== window.top
        });
        break;
      }

      case 'HIGHLIGHT_CANVAS': {
        const result = detector.highlightCanvas(request.canvasId);
        sendResponse(result);
        break;
      }

      case 'CLEAR_HIGHLIGHT': {
        detector.removeHighlight();
        sendResponse({ success: true });
        break;
      }

      // P2 Text Capture Messages
      case 'GET_CAPTURE_DATA': {
        // Request immediate flush of any pending microtask batch in MAIN world
        sendBridgeControl('FLUSH');
        pingInterceptor();

        sendResponse({
          success: true,
          enabled: captureEnabled,
          total: capturedRecords.length,
          canvasesCount: getUniqueCanvasesCount(),
          records: capturedRecords.slice(-150),
          pageUrl: window.location.href,
          health: {
            interceptorInjected: healthState.interceptorInjected,
            bridgeConnected: healthState.bridgeConnected,
            lastPongReceived: healthState.lastPongReceived,
            totalCalls: Math.max(capturedRecords.length, healthState.totalCallsReportedByInterceptor),
            lastCaptureTimestamp: healthState.lastCaptureTimestamp,
            lastError: healthState.lastError
          }
        });
        break;
      }

      case 'GET_HEALTH_STATUS': {
        pingInterceptor();
        sendResponse({
          success: true,
          health: {
            interceptorInjected: healthState.interceptorInjected,
            bridgeConnected: healthState.bridgeConnected,
            lastPongReceived: healthState.lastPongReceived,
            totalCalls: Math.max(capturedRecords.length, healthState.totalCallsReportedByInterceptor),
            lastCaptureTimestamp: healthState.lastCaptureTimestamp,
            lastError: healthState.lastError
          }
        });
        break;
      }

      case 'PAUSE_CAPTURE': {
        captureEnabled = false;
        sendBridgeControl('PAUSE');
        sendResponse({
          success: true,
          enabled: false,
          total: capturedRecords.length
        });
        break;
      }

      case 'RESUME_CAPTURE': {
        captureEnabled = true;
        sendBridgeControl('RESUME');
        sendResponse({
          success: true,
          enabled: true,
          total: capturedRecords.length
        });
        break;
      }

      case 'CLEAR_CAPTURE_DATA': {
        capturedRecords.length = 0;
        seenRecordIds.clear();
        sendBridgeControl('CLEAR');
        sendResponse({
          success: true,
          total: 0,
          canvasesCount: 0
        });
        break;
      }

      case 'CAPTURE_STATUS': {
        sendResponse({
          success: true,
          enabled: captureEnabled,
          total: capturedRecords.length,
          canvasesCount: getUniqueCanvasesCount()
        });
        break;
      }

      // Fit Semantics Extractor Messages
      case 'GET_FIT_SEMANTICS_DATA': {
        if (!fitExtractor && typeof window.FitSemanticsExtractor === 'function') {
          fitExtractor = new window.FitSemanticsExtractor();
          window.__fitSemanticsExtractorInstance = fitExtractor;
          fitExtractor.init();
        }
        const data = fitExtractor ? fitExtractor.getData() : {
          success: true,
          detected: false,
          elementCount: 0,
          blockCount: 0,
          blocks: [],
          fullText: '',
          totalChars: 0
        };
        sendResponse(data);
        break;
      }

      case 'SCAN_FIT_SEMANTICS': {
        if (!fitExtractor && typeof window.FitSemanticsExtractor === 'function') {
          fitExtractor = new window.FitSemanticsExtractor();
          window.__fitSemanticsExtractorInstance = fitExtractor;
          fitExtractor.init();
        }
        const data = fitExtractor ? fitExtractor.scan() : {
          success: true,
          detected: false,
          elementCount: 0,
          blockCount: 0,
          blocks: [],
          fullText: '',
          totalChars: 0
        };
        sendResponse(data);
        break;
      }

      case 'CLEAR_FIT_SEMANTICS_DATA': {
        if (fitExtractor) {
          fitExtractor.clear();
        }
        sendResponse({ success: true, cleared: true });
        break;
      }

      // P5: WorkScribe Left-Side Editor Detection & Focus (Read-only, non-mutating)
      case 'CHECK_WORKSCRIBE_EDITOR': {
        const isChildIframe = (typeof window !== 'undefined' && window.self !== window.top);
        const info = inspectWorkScribeEditor(request.selector);
        if (isChildIframe && !info.detected) {
          return false; // Defer to top or editor-owning frame
        }
        sendResponse({
          detected: info.detected,
          visible: info.visible,
          editable: info.editable,
          hasExistingContent: info.hasExistingContent,
          existingLength: info.existingLength,
          ariaLabel: info.ariaLabel,
          error: info.error
        });
        break;
      }

      case 'FOCUS_WORKSCRIBE_EDITOR': {
        const isChildIframe = (typeof window !== 'undefined' && window.self !== window.top);
        const info = inspectWorkScribeEditor(request.selector);
        if (isChildIframe && !info.detected) {
          return false;
        }
        if (!info.detected) {
          sendResponse({ success: false, focused: false, error: 'Editor not detected.' });
          break;
        }
        if (!info.editable || !info.visible) {
          sendResponse({ success: false, focused: false, error: 'Paste unavailable – editor rejected the operation.' });
          break;
        }
        try {
          if (typeof info.element.scrollIntoView === 'function') {
            info.element.scrollIntoView({ block: 'center', behavior: 'smooth' });
          }
          info.element.focus();
          const isFocused = document.activeElement === info.element;
          sendResponse({
            success: true,
            focused: isFocused,
            ariaLabel: info.ariaLabel
          });
        } catch (err) {
          sendResponse({
            success: false,
            focused: false,
            error: (err && err.message) || 'Failed to focus WorkScribe editor.'
          });
        }
        break;
      }

      default:
        sendResponse({ success: false, error: `Unknown action: ${request.action}` });
        break;
    }

    return true;
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(handleExtensionMessage);
  }
  window.__canvasTextMessageHandler = handleExtensionMessage;
})();
