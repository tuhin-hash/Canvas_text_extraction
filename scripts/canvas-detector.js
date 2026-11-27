/**
 * CanvasText – Smart Canvas Text Extractor
 * scripts/canvas-detector.js
 *
 * Core Canvas Detection Engine:
 * - Discovers existing, dynamic, and updated <canvas> elements
 * - Observes DOM mutations and element resize changes without redundant full-DOM scans
 * - Gathers detailed geometric, visibility, and heuristic metadata
 * - Provides non-destructive highlighting overlay
 */

(function (root) {
  'use strict';

  class CanvasDetector {
    constructor() {
      // Internal tracking: Map<string, { id: string, element: HTMLCanvasElement, metadata: object }>
      this.canvasMap = new Map();
      this.idCounter = 0;
      this.mutationObserver = null;
      this.resizeObserver = null;
      this.listeners = new Map();
      this.activeHighlightOverlay = null;
      this.highlightTimeout = null;
      this.initialized = false;
      this.boundOnWindowResize = this._throttle(this._handleWindowChange.bind(this), 150);
    }

    /**
     * Initialize the detector, run initial scan and setup observers.
     */
    init() {
      if (this.initialized) {
        return this.getCanvases();
      }

      this._setupMutationObserver();
      this._setupResizeObserver();
      window.addEventListener('resize', this.boundOnWindowResize, { passive: true });
      window.addEventListener('scroll', this.boundOnWindowResize, { passive: true });

      this.scan();
      this.initialized = true;
      return this.getCanvases();
    }

    /**
     * Subscribe to detector events (e.g., 'change').
     */
    on(event, callback) {
      if (!this.listeners.has(event)) {
        this.listeners.set(event, new Set());
      }
      this.listeners.get(event).add(callback);
      return () => this.off(event, callback);
    }

    /**
     * Unsubscribe from detector events.
     */
    off(event, callback) {
      if (this.listeners.has(event)) {
        this.listeners.get(event).delete(callback);
      }
    }

    /**
     * Emit an event to all subscribers.
     */
    emit(event, data) {
      if (this.listeners.has(event)) {
        for (const callback of this.listeners.get(event)) {
          try {
            callback(data);
          } catch (err) {
            console.error('[CanvasText] Error in event listener:', err);
          }
        }
      }
    }

    /**
     * Setup MutationObserver to watch for added/removed canvases and attribute updates.
     */
    _setupMutationObserver() {
      if (typeof MutationObserver === 'undefined') return;

      this.mutationObserver = new MutationObserver((mutations) => {
        let hasChanges = false;

        for (const mutation of mutations) {
          if (mutation.type === 'childList') {
            // Check added nodes
            for (const node of mutation.addedNodes) {
              if (node.nodeType !== Node.ELEMENT_NODE) continue;
              if (node.nodeName === 'CANVAS') {
                this._registerCanvas(node);
                hasChanges = true;
              } else if (node.querySelectorAll) {
                const nested = node.querySelectorAll('canvas');
                if (nested.length > 0) {
                  nested.forEach((c) => this._registerCanvas(c));
                  hasChanges = true;
                }
              }
            }

            // Check removed nodes
            for (const node of mutation.removedNodes) {
              if (node.nodeType !== Node.ELEMENT_NODE) continue;
              if (node.nodeName === 'CANVAS') {
                if (this._unregisterCanvas(node)) {
                  hasChanges = true;
                }
              } else if (node.querySelectorAll) {
                // If a container was removed, find which tracked canvases were inside
                for (const [id, entry] of this.canvasMap.entries()) {
                  if (node.contains(entry.element)) {
                    this._unregisterCanvasById(id);
                    hasChanges = true;
                  }
                }
              }
            }
          } else if (mutation.type === 'attributes') {
            const target = mutation.target;
            if (target && target.nodeName === 'CANVAS') {
              const canvasId = target.dataset.canvastextId;
              if (canvasId && this.canvasMap.has(canvasId)) {
                this._refreshCanvasMetadata(canvasId);
                hasChanges = true;
              }
            }
          }
        }

        if (hasChanges) {
          this.emit('change', this.getCanvases());
        }
      });

      this.mutationObserver.observe(document.documentElement || document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'width', 'height', 'hidden']
      });
    }

    /**
     * Setup ResizeObserver to detect canvas layout and dimension changes.
     */
    _setupResizeObserver() {
      if (typeof ResizeObserver === 'undefined') return;

      this.resizeObserver = new ResizeObserver((entries) => {
        let hasChanges = false;
        for (const entry of entries) {
          const target = entry.target;
          if (target && target.dataset && target.dataset.canvastextId) {
            const id = target.dataset.canvastextId;
            if (this.canvasMap.has(id)) {
              this._refreshCanvasMetadata(id);
              hasChanges = true;
            }
          }
        }
        if (hasChanges) {
          this.emit('change', this.getCanvases());
        }
      });
    }

    /**
     * Check if element is currently attached to either the root document or an attached iframe.
     */
    _isElementAttached(element) {
      if (!element) return false;
      const doc = element.ownerDocument;
      if (!doc) return false;
      if (doc === document) {
        return document.contains(element);
      }
      if (doc.contains && doc.contains(element)) {
        const frameEl = doc.defaultView ? doc.defaultView.frameElement : null;
        return frameEl ? document.contains(frameEl) : true;
      }
      return false;
    }

    /**
     * Perform a full scan and reconciliation of all canvas elements in the DOM.
     * Also checks accessible same-origin child iframes.
     */
    scan() {
      const liveElements = Array.from(document.querySelectorAll('canvas'));

      // Check accessible same-origin child iframes
      try {
        const iframes = document.querySelectorAll('iframe');
        for (const iframe of iframes) {
          try {
            const iframeDoc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
            if (iframeDoc) {
              const iframeCanvases = iframeDoc.querySelectorAll('canvas');
              iframeCanvases.forEach((ic) => liveElements.push(ic));
            }
          } catch (_) {
            // Cross-origin iframe (handled independently if all_frames is active)
          }
        }
      } catch (_) {}

      const liveSet = new Set(liveElements);

      // Clean up any removed canvases that weren't caught
      for (const [id, entry] of this.canvasMap.entries()) {
        if (!liveSet.has(entry.element) || !this._isElementAttached(entry.element)) {
          this._unregisterCanvasById(id);
        }
      }

      // Register or update each live canvas
      for (const canvas of liveElements) {
        this._registerCanvas(canvas);
      }

      const results = this.getCanvases();
      this.emit('change', results);
      return results;
    }

    /**
     * Assign unique ID, register element, observe it, and compute metadata.
     */
    _registerCanvas(canvas) {
      if (!canvas || canvas.nodeName !== 'CANVAS') return null;

      let id = canvas.dataset.canvastextId;
      // If id is not set, or if id is already registered by a DIFFERENT element
      if (!id || (this.canvasMap.has(id) && this.canvasMap.get(id).element !== canvas)) {
        id = `ct-canvas-${++this.idCounter}`;
        canvas.dataset.canvastextId = id;
      } else {
        const numMatch = id.match(/ct-canvas-(\d+)/);
        if (numMatch) {
          const num = parseInt(numMatch[1], 10);
          if (!isNaN(num) && num > this.idCounter) {
            this.idCounter = num;
          }
        }
      }

      const metadata = this._extractCanvasMetadata(canvas, id);
      this.canvasMap.set(id, {
        id,
        element: canvas,
        metadata
      });

      if (this.resizeObserver) {
        try {
          this.resizeObserver.observe(canvas);
        } catch (_) {}
      }

      return metadata;
    }

    /**
     * Unregister a canvas element.
     */
    _unregisterCanvas(canvas) {
      const id = canvas.dataset ? canvas.dataset.canvastextId : null;
      if (id) {
        return this._unregisterCanvasById(id);
      }
      return false;
    }

    /**
     * Unregister a canvas by its identifier.
     */
    _unregisterCanvasById(id) {
      const entry = this.canvasMap.get(id);
      if (entry) {
        if (this.resizeObserver && entry.element) {
          try {
            this.resizeObserver.unobserve(entry.element);
          } catch (_) {}
        }
        this.canvasMap.delete(id);
        return true;
      }
      return false;
    }

    /**
     * Re-calculate metadata for a tracked canvas.
     */
    _refreshCanvasMetadata(id) {
      const entry = this.canvasMap.get(id);
      if (entry && entry.element && this._isElementAttached(entry.element)) {
        entry.metadata = this._extractCanvasMetadata(entry.element, id);
        return entry.metadata;
      }
      return null;
    }

    /**
     * Extract comprehensive metadata for a canvas element.
     */
    _extractCanvasMetadata(canvas, id) {
      const win = canvas.ownerDocument && canvas.ownerDocument.defaultView ? canvas.ownerDocument.defaultView : window;
      const rect = canvas.getBoundingClientRect();
      const style = win.getComputedStyle ? win.getComputedStyle(canvas) : window.getComputedStyle(canvas);

      // Determine visibility
      const visibility = this._calculateVisibility(canvas, rect, style);

      // Inspect parent element
      const parent = canvas.parentElement;
      const parentInfo = parent
        ? {
            tagName: parent.tagName.toLowerCase(),
            id: parent.id || null,
            className: parent.className && typeof parent.className === 'string' ? parent.className.trim() : null
          }
        : null;

      // Position information (relative to document and viewport)
      const scrollX = win.pageXOffset || win.document.documentElement.scrollLeft || 0;
      const scrollY = win.pageYOffset || win.document.documentElement.scrollTop || 0;

      const position = {
        top: Math.round(rect.top + scrollY),
        left: Math.round(rect.left + scrollX),
        viewportX: Math.round(rect.left),
        viewportY: Math.round(rect.top),
        width: Math.round(rect.width * 100) / 100,
        height: Math.round(rect.height * 100) / 100
      };

      // Heuristic: Check if canvas appears to have rendered content
      const contentState = this._detectRenderedContent(canvas);

      // Heuristic: Check if this canvas is likely a text editor or document canvas
      const textEditorHeuristics = this._evaluateTextEditorHeuristics(canvas, rect, parent, style);

      return {
        id,
        domId: canvas.id || null,
        domClasses: Array.from(canvas.classList || []),
        internalWidth: canvas.width,
        internalHeight: canvas.height,
        displayWidth: Math.round(rect.width * 100) / 100,
        displayHeight: Math.round(rect.height * 100) / 100,
        position,
        visibility,
        parentElement: parentInfo,
        isIframe: (window.self !== window.top) || (canvas.ownerDocument !== document),
        detectionTimestamp: new Date().toISOString(),
        hasContent: contentState.hasContent,
        contentDetails: contentState.details,
        isLikelyEditor: textEditorHeuristics.isLikely,
        editorConfidence: textEditorHeuristics.confidence,
        editorReasons: textEditorHeuristics.reasons
      };
    }

    /**
     * Calculate visibility status with detailed explanation.
     */
    _calculateVisibility(canvas, rect, style) {
      if (canvas.hasAttribute('hidden')) {
        return { isVisible: false, status: 'Hidden', reason: 'hidden attribute present' };
      }
      if (style.display === 'none') {
        return { isVisible: false, status: 'Hidden', reason: 'display: none' };
      }
      if (style.visibility === 'hidden' || style.visibility === 'collapse') {
        return { isVisible: false, status: 'Hidden', reason: `visibility: ${style.visibility}` };
      }
      if (parseFloat(style.opacity) === 0) {
        return { isVisible: false, status: 'Hidden', reason: 'opacity: 0' };
      }
      if (rect.width === 0 || rect.height === 0) {
        return { isVisible: false, status: 'Hidden', reason: 'zero display dimensions (0x0)' };
      }
      if (canvas.width === 0 || canvas.height === 0) {
        return { isVisible: false, status: 'Hidden', reason: 'zero internal dimensions (0x0)' };
      }

      // Check if completely clipped or off-screen
      const docW = Math.max(document.documentElement.clientWidth, window.innerWidth || 0);
      const docH = Math.max(document.documentElement.clientHeight, window.innerHeight || 0);
      const isOffscreen = (rect.bottom < -1000 || rect.right < -1000 || rect.top > docH + 10000);

      return {
        isVisible: true,
        status: 'Visible',
        reason: isOffscreen ? 'Visible (offscreen position)' : 'Visible in document'
      };
    }

    /**
     * Non-destructive heuristic to check if canvas contains drawn content.
     */
    _detectRenderedContent(canvas) {
      if (canvas.width === 0 || canvas.height === 0) {
        return { hasContent: false, details: 'Canvas has 0 dimensions' };
      }

      try {
        // Attempt 2D context inspection if available
        const ctx2d = canvas.getContext('2d');
        if (ctx2d) {
          // Check small representative patch in center or text region
          const sampleW = Math.min(120, canvas.width);
          const sampleH = Math.min(80, canvas.height);
          const sampleX = Math.max(0, Math.floor((canvas.width - sampleW) / 2));
          const sampleY = Math.max(0, Math.floor((canvas.height - sampleH) / 2));

          let nonZeroFound = false;
          if (sampleW > 0 && sampleH > 0) {
            const imgData = ctx2d.getImageData(sampleX, sampleY, sampleW, sampleH).data;
            for (let i = 0; i < imgData.length; i += 4) {
              if (imgData[i + 3] > 0 || imgData[i] > 0 || imgData[i + 1] > 0 || imgData[i + 2] > 0) {
                nonZeroFound = true;
                break;
              }
            }
          }

          // Also check sample points across quadrants if center patch was blank
          if (!nonZeroFound) {
            const checkPoints = [
              [55, 70], [55, 100], [55, 140],
              [10, 10], [canvas.width - 20, canvas.height - 20]
            ];
            for (const [px, py] of checkPoints) {
              if (px >= 0 && px < canvas.width && py >= 0 && py < canvas.height) {
                const pixel = ctx2d.getImageData(px, py, 1, 1).data;
                if (pixel[3] > 0 || pixel[0] > 0 || pixel[1] > 0 || pixel[2] > 0) {
                  nonZeroFound = true;
                  break;
                }
              }
            }
          }

          return {
            hasContent: nonZeroFound,
            details: nonZeroFound ? 'Rendered 2D content detected' : 'Empty / Blank 2D canvas'
          };
        }

        // WebGL inspection
        const gl = canvas.getContext('webgl') || canvas.getContext('webgl2');
        if (gl) {
          const isLost = gl.isContextLost ? gl.isContextLost() : false;
          return {
            hasContent: !isLost,
            details: isLost ? 'WebGL context lost' : 'Active WebGL context'
          };
        }

        // If context type cannot be determined or custom context
        return {
          hasContent: true,
          details: 'Active canvas context'
        };
      } catch (err) {
        // Tainted canvas or security restriction (e.g. cross-origin image)
        return {
          hasContent: true,
          details: 'Protected/Tainted canvas with active rendering'
        };
      }
    }

    /**
     * Evaluate heuristics to identify if canvas might be a text editor or document canvas.
     */
    _evaluateTextEditorHeuristics(canvas, rect, parent) {
      const reasons = [];
      let score = 0;

      // 1. Reasonable dimensions for a document or editor
      const isSubstantialSize = rect.width >= 300 && rect.height >= 200;
      if (isSubstantialSize) {
        score += 25;
        reasons.push('Substantial editor-grade dimensions (≥300x200)');
      }

      // 2. Aspect ratio typical of document/sheet/slide (between 0.5 and 2.5)
      const ratio = rect.width / (rect.height || 1);
      if (ratio >= 0.5 && ratio <= 2.5 && isSubstantialSize) {
        score += 15;
        reasons.push(`Document-like aspect ratio (${ratio.toFixed(2)})`);
      }

      // 3. TabIndex or focusable attributes
      if (canvas.hasAttribute('tabindex') || canvas.tabIndex >= 0) {
        score += 20;
        reasons.push('Canvas is focusable (tabindex present)');
      }

      // 4. Cursor style
      const cursor = window.getComputedStyle(canvas).cursor;
      if (cursor === 'text') {
        score += 35;
        reasons.push('Text cursor active on canvas');
      } else if (cursor === 'crosshair' || cursor === 'default') {
        score += 10;
        reasons.push(`Interactive cursor (${cursor})`);
      }

      // 5. Parent or sibling editor markers
      const checkKeywords = (str) => {
        if (!str || typeof str !== 'string') return false;
        const lower = str.toLowerCase();
        return ['editor', 'doc', 'sheet', 'slide', 'text', 'canvas', 'surface', 'page', 'draw', 'pdf', 'workspace'].some(
          (k) => lower.includes(k)
        );
      };

      if (parent) {
        if (checkKeywords(parent.id) || checkKeywords(parent.className)) {
          score += 20;
          reasons.push(`Parent element matches editor naming (${parent.id || parent.className})`);
        }

        // Hidden input / textarea or contenteditable nearby for keyboard handling
        const hasInputSibling = parent.querySelector('textarea, input, [contenteditable="true"]');
        if (hasInputSibling && hasInputSibling !== canvas) {
          score += 25;
          reasons.push('Adjacent text input or contenteditable element detected (IME input handler)');
        }
      }

      // 6. Canvas ID/class naming
      if (checkKeywords(canvas.id) || checkKeywords(canvas.className)) {
        score += 15;
        reasons.push('Canvas ID or class indicates text/document purpose');
      }

      let confidence = 'none';
      if (score >= 60) confidence = 'high';
      else if (score >= 35) confidence = 'medium';
      else if (score >= 20) confidence = 'low';

      return {
        isLikely: score >= 35,
        confidence,
        score,
        reasons: reasons.length > 0 ? reasons : ['No editor-specific markers detected']
      };
    }

    /**
     * Get serializable list of all detected canvases.
     */
    getCanvases() {
      const list = [];
      for (const entry of this.canvasMap.values()) {
        // Re-verify that element is still attached
        if (entry.element && this._isElementAttached(entry.element)) {
          list.push(entry.metadata);
        } else {
          this._unregisterCanvasById(entry.id);
        }
      }
      return list;
    }

    /**
     * Retrieve the actual DOM element for a canvas ID.
     */
    getCanvasElement(id) {
      const entry = this.canvasMap.get(id);
      return entry && entry.element && this._isElementAttached(entry.element) ? entry.element : null;
    }

    /**
     * Highlight a canvas with a non-destructive temporary overlay.
     */
    highlightCanvas(id) {
      const element = this.getCanvasElement(id);
      if (!element) {
        return { success: false, error: 'Canvas element not found or detached' };
      }

      // Smoothly scroll into view if offscreen
      try {
        element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      } catch (_) {}

      // Clean up previous overlay if any
      this.removeHighlight();

      // Compute bounding coordinates relative to top window viewport
      const rect = element.getBoundingClientRect();
      let top = rect.top;
      let left = rect.left;

      if (element.ownerDocument !== document) {
        const frameEl = element.ownerDocument.defaultView ? element.ownerDocument.defaultView.frameElement : null;
        if (frameEl) {
          const frameRect = frameEl.getBoundingClientRect();
          top += frameRect.top;
          left += frameRect.left;
        }
      }

      // Create overlay element
      const overlay = document.createElement('div');
      overlay.id = 'canvastext-highlight-overlay';
      overlay.setAttribute('aria-hidden', 'true');

      // Style overlay without altering host DOM styles
      Object.assign(overlay.style, {
        position: 'fixed',
        top: `${top}px`,
        left: `${left}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        border: '3px solid #FF6B35',
        backgroundColor: 'rgba(255, 107, 53, 0.12)',
        boxShadow: '0 0 20px rgba(255, 107, 53, 0.75), inset 0 0 15px rgba(255, 107, 53, 0.35)',
        zIndex: '2147483647',
        pointerEvents: 'none',
        borderRadius: '4px',
        boxSizing: 'border-box',
        transition: 'opacity 0.35s ease, transform 0.2s ease',
        opacity: '1'
      });

      // Add badge
      const badge = document.createElement('div');
      badge.textContent = `🎯 ${id} (${element.width}×${element.height}px)`;
      Object.assign(badge.style, {
        position: 'absolute',
        top: '-28px',
        left: '0',
        backgroundColor: '#101114',
        color: '#FF6B35',
        border: '1px solid #FF6B35',
        padding: '2px 8px',
        fontSize: '12px',
        fontWeight: 'bold',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        borderRadius: '4px',
        whiteSpace: 'nowrap',
        boxShadow: '0 2px 8px rgba(0,0,0,0.5)'
      });

      overlay.appendChild(badge);
      document.documentElement.appendChild(overlay);
      this.activeHighlightOverlay = overlay;

      // Keep overlay aligned on scroll/resize
      const updatePosition = () => {
        if (!this.activeHighlightOverlay || !this._isElementAttached(element)) {
          this.removeHighlight();
          return;
        }
        const updatedRect = element.getBoundingClientRect();
        let uTop = updatedRect.top;
        let uLeft = updatedRect.left;
        if (element.ownerDocument !== document) {
          const frameEl = element.ownerDocument.defaultView ? element.ownerDocument.defaultView.frameElement : null;
          if (frameEl) {
            const fRect = frameEl.getBoundingClientRect();
            uTop += fRect.top;
            uLeft += fRect.left;
          }
        }

        Object.assign(this.activeHighlightOverlay.style, {
          top: `${uTop}px`,
          left: `${uLeft}px`,
          width: `${updatedRect.width}px`,
          height: `${updatedRect.height}px`
        });
      };

      window.addEventListener('scroll', updatePosition, { passive: true });
      window.addEventListener('resize', updatePosition, { passive: true });
      this._overlayRepositionHandler = updatePosition;

      // Auto fade-out after 3.5 seconds
      this.highlightTimeout = setTimeout(() => {
        if (this.activeHighlightOverlay) {
          this.activeHighlightOverlay.style.opacity = '0';
          setTimeout(() => this.removeHighlight(), 350);
        }
      }, 3500);

      return { success: true, id, rect: { width: rect.width, height: rect.height } };
    }

    /**
     * Remove existing highlight overlay.
     */
    removeHighlight() {
      if (this.highlightTimeout) {
        clearTimeout(this.highlightTimeout);
        this.highlightTimeout = null;
      }
      if (this._overlayRepositionHandler) {
        window.removeEventListener('scroll', this._overlayRepositionHandler);
        window.removeEventListener('resize', this._overlayRepositionHandler);
        this._overlayRepositionHandler = null;
      }
      if (this.activeHighlightOverlay) {
        if (this.activeHighlightOverlay.parentElement) {
          this.activeHighlightOverlay.parentElement.removeChild(this.activeHighlightOverlay);
        }
        this.activeHighlightOverlay = null;
      }
    }

    _handleWindowChange() {
      let hasChanges = false;
      for (const [id, entry] of this.canvasMap.entries()) {
        if (entry.element && this._isElementAttached(entry.element)) {
          this._refreshCanvasMetadata(id);
          hasChanges = true;
        }
      }
      if (hasChanges) {
        this.emit('change', this.getCanvases());
      }
    }

    _throttle(func, wait) {
      let timeout = null;
      return function (...args) {
        if (!timeout) {
          timeout = setTimeout(() => {
            timeout = null;
            func.apply(this, args);
          }, wait);
        }
      };
    }

    /**
     * Clean up all observers and listeners.
     */
    destroy() {
      this.removeHighlight();
      if (this.mutationObserver) {
        this.mutationObserver.disconnect();
        this.mutationObserver = null;
      }
      if (this.resizeObserver) {
        this.resizeObserver.disconnect();
        this.resizeObserver = null;
      }
      window.removeEventListener('resize', this.boundOnWindowResize);
      window.removeEventListener('scroll', this.boundOnWindowResize);
      this.canvasMap.clear();
      this.listeners.clear();
      this.initialized = false;
    }
  }

  // Export to window
  root.CanvasDetector = CanvasDetector;
  if (!root.__canvasTextDetectorInstance) {
    root.__canvasTextDetectorInstance = new CanvasDetector();
  }
})(typeof window !== 'undefined' ? window : this);
