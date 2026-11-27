/**
 * CanvasText – Smart Canvas Text Extractor
 * scripts/fit-semantics-extractor.js
 *
 * Dedicated Extractor for <fit-semantics> (and <flt-semantics>) Custom HTML Elements:
 * - Detects <fit-semantics> elements across the main document and all open Shadow DOM roots.
 * - Extracts readable document text from descendant <span> elements and text nodes.
 * - Robust against transparent, zero-opacity, or user-select:none overlays by using textContent.
 * - Reconstructs natural reading order and preserves paragraph breaks.
 * - Filters out empty spans, whitespace noise, and duplicate nested text.
 * - Observes dynamic content updates and lazy loading via MutationObserver.
 * - Entirely read-only; does not modify page DOM or make external network calls.
 */

(function () {
  'use strict';

  // Target tag names and selectors for semantics trees
  const SEMANTICS_TAGS = ['fit-semantics', 'flt-semantics'];
  const SEMANTICS_SELECTOR = 'fit-semantics, flt-semantics, [is="fit-semantics"], [is="flt-semantics"]';

  class FitSemanticsExtractor {
    constructor() {
      this._elements = [];
      this._blocks = [];
      this._fullText = '';
      this._totalChars = 0;
      this._lastFingerprint = '';
      this._mutationObserver = null;
      this._observedRoots = new Set();
      this._listeners = new Map();
      this._isScanning = false;
      this._debounceTimer = null;
      this._isEnabled = true;
    }

    /**
     * Subscribe to extractor events ('change', 'scan')
     */
    on(event, callback) {
      if (!this._listeners.has(event)) {
        this._listeners.set(event, []);
      }
      this._listeners.get(event).push(callback);
      return () => this.off(event, callback);
    }

    off(event, callback) {
      if (this._listeners.has(event)) {
        const filtered = this._listeners.get(event).filter((cb) => cb !== callback);
        this._listeners.set(event, filtered);
      }
    }

    _emit(event, ...args) {
      if (this._listeners.has(event)) {
        for (const cb of this._listeners.get(event)) {
          try {
            cb(...args);
          } catch (err) {
            console.warn('[FitSemanticsExtractor] Listener error:', err);
          }
        }
      }
    }

    /**
     * Initialize the extractor and setup MutationObserver
     */
    init() {
      this.scan();
      this._setupObserver();
      return this.getData();
    }

    /**
     * Setup DOM mutation observation for dynamic documents and virtualized lists
     */
    _setupObserver() {
      if (typeof MutationObserver === 'undefined') return;
      if (this._mutationObserver) return;

      this._mutationObserver = new MutationObserver((mutations) => {
        if (!this._isEnabled) return;

        let shouldRescan = false;
        for (const mutation of mutations) {
          // If childList change occurred inside or directly on a semantics element
          if (mutation.type === 'childList') {
            if (
              (mutation.target && mutation.target.closest && mutation.target.closest(SEMANTICS_SELECTOR)) ||
              (mutation.target && mutation.target.matches && mutation.target.matches(SEMANTICS_SELECTOR))
            ) {
              shouldRescan = true;
              break;
            }

            // Also check if any added node is or contains a semantics element
            for (let i = 0; i < mutation.addedNodes.length; i++) {
              const node = mutation.addedNodes[i];
              if (node.nodeType === 1) { // Element node
                const tag = node.tagName.toLowerCase();
                if (
                  tag.includes('semantics') ||
                  (node.querySelector && node.querySelector(SEMANTICS_SELECTOR)) ||
                  node.shadowRoot
                ) {
                  shouldRescan = true;
                  break;
                }
              }
            }
            if (shouldRescan) break;
          }

          // Check for text updates inside existing semantics elements
          if (mutation.type === 'characterData' && mutation.target.parentElement) {
            if (mutation.target.parentElement.closest(SEMANTICS_SELECTOR)) {
              shouldRescan = true;
              break;
            }
          }
        }

        if (shouldRescan) {
          this._debouncedScan();
        }
      });

      if (typeof document !== 'undefined' && document.documentElement) {
        this._mutationObserver.observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true
        });
        this._observedRoots.add(document.documentElement);
      }
    }

    _debouncedScan() {
      if (this._debounceTimer) clearTimeout(this._debounceTimer);
      this._debounceTimer = setTimeout(() => {
        this.scan();
      }, 150);
    }

    /**
     * Discover all semantics elements across the light DOM and open Shadow DOM trees
     */
    _discoverSemanticsElements(rootNode = document) {
      const discovered = [];
      const visitedRoots = new Set();

      const traverse = (node) => {
        if (!node || visitedRoots.has(node)) return;
        visitedRoots.add(node);

        // 1. Direct query in current node / root
        try {
          if (node.querySelectorAll) {
            const matches = node.querySelectorAll(SEMANTICS_SELECTOR);
            for (let i = 0; i < matches.length; i++) {
              discovered.push(matches[i]);
            }
          }
        } catch (_) {}

        // 2. Traverse all child elements to locate open shadow roots
        try {
          if (node.querySelectorAll) {
            const allElements = node.querySelectorAll('*');
            for (let i = 0; i < allElements.length; i++) {
              const el = allElements[i];
              if (el.shadowRoot) {
                // If shadowRoot has not been observed yet, observe it
                if (this._mutationObserver && !this._observedRoots.has(el.shadowRoot)) {
                  try {
                    this._mutationObserver.observe(el.shadowRoot, {
                      childList: true,
                      subtree: true,
                      characterData: true
                    });
                    this._observedRoots.add(el.shadowRoot);
                  } catch (_) {}
                }
                traverse(el.shadowRoot);
              }
            }
          }
        } catch (_) {}
      };

      traverse(rootNode);
      return discovered;
    }

    /**
     * Scan the page and extract all text blocks from detected <fit-semantics> elements
     */
    scan() {
      if (this._isScanning) return this.getData();
      this._isScanning = true;

      try {
        const rawElements = this._discoverSemanticsElements(document);

        // Filter out nested semantics elements whose parent is already a semantics element
        // to avoid duplicate extractions while preserving reading hierarchy
        const topLevelElements = rawElements.filter((el) => {
          let p = el.parentElement;
          while (p) {
            const pTag = p.tagName.toLowerCase();
            if (pTag === 'fit-semantics' || pTag === 'flt-semantics') {
              return false; // has a parent semantics element
            }
            p = p.parentElement;
          }
          return true;
        });

        const elementsToProcess = topLevelElements.length > 0 ? topLevelElements : rawElements;
        const blocks = [];

        elementsToProcess.forEach((elem, index) => {
          const extracted = this._extractFromSemanticsElement(elem, index);
          if (extracted && extracted.paragraphs.length > 0) {
            blocks.push(extracted);
          }
        });

        // Compute full concatenated text preserving paragraph breaks
        const fullTextParts = [];
        for (const block of blocks) {
          for (const para of block.paragraphs) {
            if (para.trim().length > 0) {
              fullTextParts.push(para.trim());
            }
          }
        }

        const fullText = fullTextParts.join('\n\n');
        const totalChars = fullText.length;
        const fingerprint = `${blocks.length}:${totalChars}:${fullText.slice(0, 100)}`;

        this._elements = elementsToProcess;
        this._blocks = blocks;
        this._fullText = fullText;
        this._totalChars = totalChars;

        const hasChanged = fingerprint !== this._lastFingerprint;
        this._lastFingerprint = fingerprint;

        if (hasChanged) {
          this._emit('change', this.getData());
        }

        this._emit('scan', this.getData());
      } catch (err) {
        console.error('[FitSemanticsExtractor] Scan error:', err);
      } finally {
        this._isScanning = false;
      }

      return this.getData();
    }

    /**
     * Extract structured paragraphs and lines from a single <fit-semantics> element
     */
    _extractFromSemanticsElement(semanticsEl, elementIndex) {
      if (!semanticsEl) return null;

      // Extract all descendant spans or leaf text-bearing nodes
      const spans = semanticsEl.querySelectorAll('span');
      const lines = [];

      if (spans.length > 0) {
        // Collect individual span items with layout if available
        const spanItems = [];
        const seenTexts = new Set();

        for (let i = 0; i < spans.length; i++) {
          const span = spans[i];
          
          // Use textContent directly (bypasses opacity: 0 / user-select: none / transparent text)
          const text = (span.textContent || span.innerText || '').trim();
          if (!text) continue;

          // Check if span is a container of other child spans with the exact same text
          const hasChildSpans = span.querySelector('span');
          if (hasChildSpans && hasChildSpans.textContent.trim() === text) {
            continue; // Skip parent wrapper, process inner leaf spans
          }

          // Geometry for line sorting if layout rendered
          let top = 0;
          let left = 0;
          let hasRect = false;

          try {
            const rect = span.getBoundingClientRect();
            if (rect.width > 0 || rect.height > 0 || rect.top !== 0 || rect.left !== 0) {
              top = rect.top;
              left = rect.left;
              hasRect = true;
            }
          } catch (_) {}

          spanItems.push({
            el: span,
            text,
            top,
            left,
            hasRect,
            order: i
          });
        }

        // Check if layout-based grouping is appropriate
        const itemsWithRect = spanItems.filter(item => item.hasRect);
        if (itemsWithRect.length >= spanItems.length * 0.7 && itemsWithRect.length > 1) {
          // Sort geometrically: top-to-bottom, left-to-right (threshold: 6px for same line)
          itemsWithRect.sort((a, b) => {
            if (Math.abs(a.top - b.top) <= 6) {
              return a.left - b.left;
            }
            return a.top - b.top;
          });

          // Group into lines and paragraphs
          let currentLine = [];
          let currentTop = itemsWithRect[0].top;
          const groupedLines = [];

          for (const item of itemsWithRect) {
            if (Math.abs(item.top - currentTop) <= 6) {
              currentLine.push(item.text);
            } else {
              if (currentLine.length > 0) {
                groupedLines.push({
                  text: currentLine.join(' '),
                  top: currentTop
                });
              }
              currentLine = [item.text];
              currentTop = item.top;
            }
          }
          if (currentLine.length > 0) {
            groupedLines.push({
              text: currentLine.join(' '),
              top: currentTop
            });
          }

          // Build paragraphs from grouped lines (gap > 18px indicates paragraph break)
          const paragraphs = [];
          let currentParaLines = [];
          let prevTop = groupedLines.length > 0 ? groupedLines[0].top : 0;

          for (const line of groupedLines) {
            const gap = line.top - prevTop;
            if (gap > 22 && currentParaLines.length > 0) {
              paragraphs.push(currentParaLines.join(' '));
              currentParaLines = [line.text];
            } else {
              currentParaLines.push(line.text);
            }
            prevTop = line.top;
          }
          if (currentParaLines.length > 0) {
            paragraphs.push(currentParaLines.join(' '));
          }

          lines.push(...paragraphs);
        } else {
          // Layout not rendered or absolute offscreen (DOM order fallback)
          // Group by parent block or entry structure
          const paragraphs = [];
          let currentPara = [];

          for (let i = 0; i < spanItems.length; i++) {
            const item = spanItems[i];
            const text = item.text;

            // Check if text looks like a heading, definition number (e.g. "1.", "2."), or entry header
            const isEntryStart = /^\d+[\.\)]|^[A-Z\s]{3,}:|^\[\d+\]/.test(text);

            if (isEntryStart && currentPara.length > 0) {
              paragraphs.push(currentPara.join(' '));
              currentPara = [text];
            } else {
              currentPara.push(text);
            }
          }

          if (currentPara.length > 0) {
            paragraphs.push(currentPara.join(' '));
          }

          lines.push(...paragraphs);
        }
      } else {
        // Fallback: No <span> tags; read textContent of element directly
        const rawText = (semanticsEl.textContent || semanticsEl.innerText || '').trim();
        if (rawText) {
          // Split on multiple newlines to preserve raw paragraphs
          const splitParas = rawText.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
          if (splitParas.length > 0) {
            lines.push(...splitParas);
          } else {
            lines.push(rawText);
          }
        }
      }

      // Filter empty paragraphs
      const cleanParagraphs = lines.map(p => p.trim()).filter(p => p.length > 0);

      // De-duplicate any immediate duplicate paragraphs
      const deduplicated = [];
      for (let i = 0; i < cleanParagraphs.length; i++) {
        if (i === 0 || cleanParagraphs[i] !== cleanParagraphs[i - 1]) {
          deduplicated.push(cleanParagraphs[i]);
        }
      }

      return {
        id: semanticsEl.id || `fit-semantics-${elementIndex + 1}`,
        tagName: semanticsEl.tagName.toLowerCase(),
        paragraphs: deduplicated,
        spanCount: spans.length,
        charCount: deduplicated.reduce((sum, p) => sum + p.length, 0)
      };
    }

    /**
     * Get current extracted state
     */
    getData() {
      return {
        success: true,
        detected: this._elements.length > 0,
        elementCount: this._elements.length,
        blockCount: this._blocks.length,
        blocks: this._blocks,
        fullText: this._fullText,
        totalChars: this._totalChars,
        timestamp: Date.now()
      };
    }

    /**
     * Clear extracted data
     */
    clear() {
      this._elements = [];
      this._blocks = [];
      this._fullText = '';
      this._totalChars = 0;
      this._lastFingerprint = '';
      this._emit('change', this.getData());
      return this.getData();
    }
  }

  // Export to window scope
  if (typeof window !== 'undefined') {
    window.FitSemanticsExtractor = FitSemanticsExtractor;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FitSemanticsExtractor;
  }
})();
