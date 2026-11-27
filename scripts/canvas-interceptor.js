/**
 * CanvasText – Smart Canvas Text Extractor
 * scripts/canvas-interceptor.js
 *
 * Phase 2 (P2): MAIN World Canvas API Text Interceptor
 *
 * Runs in the webpage's MAIN JavaScript world at document_start.
 * Intercepts CanvasRenderingContext2D.prototype.fillText() and strokeText()
 * (and OffscreenCanvasRenderingContext2D where available) to capture
 * text-rendering calls before they execute, without altering rendering behavior
 * or introducing latency.
 *
 * Communicates with the extension's ISOLATED content script via a hardened
 * dual-dispatch CustomEvent bridge (document + window) with batching, validation,
 * history synchronization buffer, health ping/pong handshakes, and recursion protection.
 */

(function () {
  'use strict';

  // Guard against duplicate execution
  if (typeof window === 'undefined' || window.__canvasTextInterceptorInstalled) {
    return;
  }
  window.__canvasTextInterceptorInstalled = true;

  // Interception state
  let isCaptureEnabled = true;
  let isInternalCall = false;
  let callCounter = 0;
  let canvasIdCounter = 0;
  let pendingBatch = [];
  const historyBuffer = [];
  let isFlushScheduled = false;
  let isDebugEnabled = false;

  const MAX_TEXT_LENGTH = 2000;
  const MAX_QUEUE_SIZE = 1000;
  const MAX_HISTORY_BUFFER = 500;
  const BATCH_FLUSH_THRESHOLD = 30;

  // Bridge event constants
  const EVENT_DISPATCH = '__CANVASTEXT_CAPTURE_BATCH__';
  const EVENT_CONTROL = '__CANVASTEXT_CONTROL_EVENT__';
  const EVENT_PING = '__CANVASTEXT_PING__';
  const EVENT_PONG = '__CANVASTEXT_PONG__';

  /**
   * Diagnostic logging behind debug flag
   */
  function logDebug(...args) {
    if (isDebugEnabled || (typeof window !== 'undefined' && window.__CANVASTEXT_DEBUG__)) {
      console.log('[CanvasText Interceptor Debug]', ...args);
    }
  }

  /**
   * Dispatch an event across the bridge using document (which bubbles to window)
   */
  function dispatchBridgeEvent(eventName, detail) {
    try {
      const evt = new CustomEvent(eventName, {
        bubbles: true,
        composed: true,
        detail
      });
      if (typeof document !== 'undefined' && document.dispatchEvent) {
        document.dispatchEvent(evt);
      } else if (typeof window !== 'undefined' && window.dispatchEvent) {
        window.dispatchEvent(evt);
      }
    } catch (err) {
      logDebug('Bridge dispatch error:', err && err.message);
    }
  }

  /**
   * Safely stringify fillStyle or strokeStyle (handling gradients, patterns, objects)
   */
  function safeSerializePaint(style) {
    if (typeof style === 'string') {
      return style;
    }
    if (!style) {
      return '#000000';
    }
    if (typeof CanvasGradient !== 'undefined' && style instanceof CanvasGradient) {
      return '[CanvasGradient]';
    }
    if (typeof CanvasPattern !== 'undefined' && style instanceof CanvasPattern) {
      return '[CanvasPattern]';
    }
    try {
      return String(style);
    } catch (_) {
      return '[Object Paint]';
    }
  }

  /**
   * Robust parser for CSS Canvas font strings
   */
  function parseFontString(fontStr) {
    const fallback = {
      font: fontStr || '10px sans-serif',
      fontSize: '10px',
      fontFamily: 'sans-serif',
      fontWeight: 'normal',
      fontStyle: 'normal'
    };

    if (!fontStr || typeof fontStr !== 'string') {
      return fallback;
    }

    try {
      const trimmed = fontStr.trim();
      let fontStyle = 'normal';
      let fontWeight = 'normal';
      let fontSize = '10px';
      let fontFamily = 'sans-serif';

      // Match font-style
      const styleMatch = trimmed.match(/\b(italic|oblique)\b/i);
      if (styleMatch) {
        fontStyle = styleMatch[1].toLowerCase();
      }

      // Match font-weight
      const weightMatch = trimmed.match(/\b(bold|bolder|lighter|[1-9]00)\b/i);
      if (weightMatch) {
        fontWeight = weightMatch[1].toLowerCase();
      }

      // Match font size e.g. 16px, 1.2em, 14pt, 100%, 2rem (optionally with line-height /1.2)
      const sizeMatch = trimmed.match(/\b(\d+(?:\.\d+)?(?:px|em|rem|pt|%)?)(?:\s*\/\s*[\d.]+(?:px|em|rem|%)?)?\s+([^;]+)$/i);
      if (sizeMatch) {
        fontSize = sizeMatch[1];
        fontFamily = sizeMatch[2].trim().replace(/^['"]|['"]$/g, '');
      } else {
        const parts = trimmed.split(/\s+/);
        if (parts.length >= 2) {
          fontSize = parts[parts.length - 2];
          fontFamily = parts[parts.length - 1];
        }
      }

      return {
        font: fontStr,
        fontSize,
        fontFamily,
        fontWeight,
        fontStyle
      };
    } catch (_) {
      return fallback;
    }
  }

  /**
   * Associate or retrieve a unique canvas ID (handles HTMLCanvasElement and OffscreenCanvas)
   */
  function getOrCreateCanvasId(canvas) {
    if (!canvas) return 'detached-canvas';

    // Check if OffscreenCanvas
    if (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas) {
      if (!canvas._canvasTextId) {
        canvas._canvasTextId = `ct-offscreen-${++canvasIdCounter}`;
      }
      return canvas._canvasTextId;
    }

    // Check if detached or non-element
    if (typeof canvas.getAttribute !== 'function' && !canvas.dataset) {
      if (!canvas._canvasTextId) {
        canvas._canvasTextId = `ct-detached-${++canvasIdCounter}`;
      }
      return canvas._canvasTextId;
    }

    try {
      let id = canvas.dataset ? canvas.dataset.canvastextId : (canvas.getAttribute ? canvas.getAttribute('data-canvastext-id') : null);
      if (!id) {
        // Inspect DOM for existing ct-canvas-N IDs to avoid collisions
        let maxId = 0;
        try {
          if (typeof document !== 'undefined' && document.querySelectorAll) {
            const existing = document.querySelectorAll('canvas');
            for (let i = 0; i < existing.length; i++) {
              const c = existing[i];
              const cid = c.dataset ? c.dataset.canvastextId : (c.getAttribute ? c.getAttribute('data-canvastext-id') : null);
              if (cid) {
                const m = cid.match(/ct-canvas-(\d+)/);
                if (m) maxId = Math.max(maxId, parseInt(m[1], 10));
              }
            }
          }
        } catch (_) {}

        canvasIdCounter = Math.max(canvasIdCounter, maxId);
        id = `ct-canvas-${++canvasIdCounter}`;
        if (canvas.dataset) {
          canvas.dataset.canvastextId = id;
        } else if (canvas.setAttribute) {
          canvas.setAttribute('data-canvastext-id', id);
        }
      }
      return id;
    } catch (_) {
      return 'inaccessible-canvas';
    }
  }

  /**
   * Flush pending batch across the event bridge to the isolated world
   */
  function flushBatch() {
    isFlushScheduled = false;
    if (pendingBatch.length === 0) return;

    const records = pendingBatch;
    pendingBatch = [];

    logDebug(`Flushing batch of ${records.length} records`);
    dispatchBridgeEvent(EVENT_DISPATCH, {
      batch: records,
      timestamp: Date.now()
    });
  }

  /**
   * Queue a captured text-rendering call
   */
  function queueCapture(ctx, method, text, x, y, maxWidth) {
    if (!isCaptureEnabled) return;

    // Convert text to string and skip empty text
    const textStr = text === null || text === undefined ? '' : String(text);
    if (textStr.trim().length === 0) {
      return;
    }

    // Limit text length to prevent memory exhaustion
    const sanitizedText = textStr.length > MAX_TEXT_LENGTH
      ? textStr.slice(0, MAX_TEXT_LENGTH)
      : textStr;

    const canvas = ctx.canvas || null;
    const canvasId = getOrCreateCanvasId(canvas);
    const fontInfo = parseFontString(ctx.font);

    const record = {
      id: `ct-cap-${++callCounter}`,
      canvasId,
      canvasWidth: canvas ? canvas.width : 0,
      canvasHeight: canvas ? canvas.height : 0,
      method,
      text: sanitizedText,
      x: typeof x === 'number' ? x : Number(x) || 0,
      y: typeof y === 'number' ? y : Number(y) || 0,
      maxWidth: maxWidth !== undefined && maxWidth !== null ? Number(maxWidth) : null,
      font: fontInfo.font,
      fontSize: fontInfo.fontSize,
      fontFamily: fontInfo.fontFamily,
      fontWeight: fontInfo.fontWeight,
      fontStyle: fontInfo.fontStyle,
      textAlign: ctx.textAlign || 'start',
      textBaseline: ctx.textBaseline || 'alphabetic',
      fillStyle: safeSerializePaint(ctx.fillStyle),
      strokeStyle: safeSerializePaint(ctx.strokeStyle),
      timestamp: Date.now(),
      frameUrl: typeof window !== 'undefined' && window.location ? window.location.href : ''
    };

    logDebug(`Queued call ${record.id}: ${method} on ${canvasId} (len: ${sanitizedText.length})`);

    if (pendingBatch.length < MAX_QUEUE_SIZE) {
      pendingBatch.push(record);
    }

    // Keep history buffer bounded for synchronization handshakes
    historyBuffer.push(record);
    if (historyBuffer.length > MAX_HISTORY_BUFFER) {
      historyBuffer.splice(0, historyBuffer.length - MAX_HISTORY_BUFFER);
    }

    // Flush immediately if batch is large, otherwise schedule microtask
    if (pendingBatch.length >= BATCH_FLUSH_THRESHOLD) {
      flushBatch();
    } else if (!isFlushScheduled) {
      isFlushScheduled = true;
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(flushBatch);
      } else {
        setTimeout(flushBatch, 0);
      }
    }
  }

  /**
   * Respond to ping health check and re-sync any recent history
   */
  function respondPong(event) {
    const requestId = event && event.detail && event.detail.requestId ? event.detail.requestId : null;
    logDebug('Responding to health ping with pong', requestId ? `(requestId: ${requestId})` : '');

    // Flush any pending batch immediately
    if (pendingBatch.length > 0) {
      flushBatch();
    }

    // Dispatch full recent history so newly connected content scripts never miss early page-load calls
    if (historyBuffer.length > 0) {
      dispatchBridgeEvent(EVENT_DISPATCH, {
        batch: [...historyBuffer],
        timestamp: Date.now()
      });
    }

    dispatchBridgeEvent(EVENT_PONG, {
      installed: true,
      hooked: true,
      captureEnabled: isCaptureEnabled,
      totalCaptured: callCounter,
      pendingCount: pendingBatch.length,
      source: 'interceptor',
      version: 'P2',
      requestId,
      timestamp: Date.now()
    });
  }

  /**
   * Install prototype hooks on CanvasRenderingContext2D and OffscreenCanvasRenderingContext2D
   */
  function installHooks() {
    if (typeof CanvasRenderingContext2D === 'undefined' || !CanvasRenderingContext2D.prototype) {
      logDebug('CanvasRenderingContext2D prototype not found');
      return false;
    }

    const proto = CanvasRenderingContext2D.prototype;
    const originalFillText = proto.fillText;
    const originalStrokeText = proto.strokeText;

    if (typeof originalFillText !== 'function' || typeof originalStrokeText !== 'function') {
      logDebug('fillText or strokeText not function on prototype');
      return false;
    }

    // Wrap fillText
    proto.fillText = function (text, x, y, maxWidth) {
      if (!isInternalCall && isCaptureEnabled) {
        isInternalCall = true;
        try {
          queueCapture(this, 'fillText', text, x, y, maxWidth);
        } catch (err) {
          logDebug('queueCapture error in fillText:', err && err.message);
        } finally {
          isInternalCall = false;
        }
      }

      if (arguments.length > 3) {
        return originalFillText.call(this, text, x, y, maxWidth);
      }
      return originalFillText.call(this, text, x, y);
    };

    // Wrap strokeText
    proto.strokeText = function (text, x, y, maxWidth) {
      if (!isInternalCall && isCaptureEnabled) {
        isInternalCall = true;
        try {
          queueCapture(this, 'strokeText', text, x, y, maxWidth);
        } catch (err) {
          logDebug('queueCapture error in strokeText:', err && err.message);
        } finally {
          isInternalCall = false;
        }
      }

      if (arguments.length > 3) {
        return originalStrokeText.call(this, text, x, y, maxWidth);
      }
      return originalStrokeText.call(this, text, x, y);
    };

    // Also wrap OffscreenCanvasRenderingContext2D if available in modern browsers
    if (typeof OffscreenCanvasRenderingContext2D !== 'undefined' && OffscreenCanvasRenderingContext2D.prototype) {
      try {
        const offProto = OffscreenCanvasRenderingContext2D.prototype;
        const origOffFill = offProto.fillText;
        const origOffStroke = offProto.strokeText;

        if (typeof origOffFill === 'function') {
          offProto.fillText = function (text, x, y, maxWidth) {
            if (!isInternalCall && isCaptureEnabled) {
              isInternalCall = true;
              try {
                queueCapture(this, 'fillText', text, x, y, maxWidth);
              } catch (err) {
                logDebug('queueCapture error in Offscreen fillText:', err && err.message);
              } finally {
                isInternalCall = false;
              }
            }
            if (arguments.length > 3) {
              return origOffFill.call(this, text, x, y, maxWidth);
            }
            return origOffFill.call(this, text, x, y);
          };
        }

        if (typeof origOffStroke === 'function') {
          offProto.strokeText = function (text, x, y, maxWidth) {
            if (!isInternalCall && isCaptureEnabled) {
              isInternalCall = true;
              try {
                queueCapture(this, 'strokeText', text, x, y, maxWidth);
              } catch (err) {
                logDebug('queueCapture error in Offscreen strokeText:', err && err.message);
              } finally {
                isInternalCall = false;
              }
            }
            if (arguments.length > 3) {
              return origOffStroke.call(this, text, x, y, maxWidth);
            }
            return origOffStroke.call(this, text, x, y);
          };
        }
      } catch (_) {}
    }

    logDebug('Hooks installed successfully');
    return true;
  }

  /**
   * Handle control events from isolated world (Pause / Resume / Clear / Flush / Ping / Debug)
   */
  function handleControlEvent(event) {
    if (!event || !event.detail || typeof event.detail.action !== 'string') {
      return;
    }

    logDebug('Received control action:', event.detail.action);

    switch (event.detail.action) {
      case 'PAUSE':
        isCaptureEnabled = false;
        flushBatch();
        break;

      case 'RESUME':
        isCaptureEnabled = true;
        break;

      case 'CLEAR':
        pendingBatch = [];
        historyBuffer.length = 0;
        break;

      case 'FLUSH':
        flushBatch();
        if (historyBuffer.length > 0) {
          dispatchBridgeEvent(EVENT_DISPATCH, {
            batch: [...historyBuffer],
            timestamp: Date.now()
          });
        }
        break;

      case 'PING':
        respondPong(event);
        break;

      case 'SET_DEBUG':
        isDebugEnabled = Boolean(event.detail.debug);
        break;

      default:
        break;
    }
  }

  function onPingEvent(event) {
    if (!event) return;
    respondPong(event);
  }

  // Listen for control and ping events on document (with window fallback)
  if (typeof document !== 'undefined') {
    document.addEventListener(EVENT_CONTROL, handleControlEvent);
    document.addEventListener(EVENT_PING, onPingEvent);
  } else if (typeof window !== 'undefined') {
    window.addEventListener(EVENT_CONTROL, handleControlEvent);
    window.addEventListener(EVENT_PING, onPingEvent);
  }

  // Install hooks immediately at document_start
  installHooks();

  // Self-test pong to announce presence if content script is already listening
  respondPong();
})();
