/**
 * CanvasText – Smart Canvas Text Extractor
 * popup/popup.js
 *
 * Controller for the extension popup interface:
 * - Queries active tab and ensures content script availability
 * - Requests canvas detection data (P1) and manual page scans
 * - Requests canvas text capture data (P2) and handles pause/resume/clear
 * - Displays live Interception Health Diagnostics (Interceptor Injected, Bridge Connected, Call Counts)
 * - Manages tab switching between Canvases (P1) and Text Capture (P2)
 * - Renders dynamic canvas cards and captured text records with safe textContent assignments
 * - Manages canvas highlighting actions
 * - Gracefully handles unsupported browser pages
 */

'use strict';

document.addEventListener('DOMContentLoaded', () => {
  // Common UI Elements
  const statusIndicator = document.getElementById('statusIndicator');
  const statusLabel = document.getElementById('statusLabel');
  const tabHost = document.getElementById('tabHost');
  const lastScanTime = document.getElementById('lastScanTime');
  const unsupportedBanner = document.getElementById('unsupportedBanner');
  const bannerTitle = document.getElementById('bannerTitle');
  const bannerMessage = document.getElementById('bannerMessage');
  const mainContent = document.getElementById('mainContent');

  // View Switcher
  const btnViewCanvases = document.getElementById('btnViewCanvases');
  const btnViewCapture = document.getElementById('btnViewCapture');
  const btnViewFitSemantics = document.getElementById('btnViewFitSemantics');
  const canvasesView = document.getElementById('canvasesView');
  const captureView = document.getElementById('captureView');
  const fitSemanticsView = document.getElementById('fitSemanticsView');
  const pillCanvasesCount = document.getElementById('pillCanvasesCount');
  const pillCaptureCount = document.getElementById('pillCaptureCount');
  const pillFitCount = document.getElementById('pillFitCount');

  // Fit Semantics Elements
  const fitStatusLabel = document.getElementById('fitStatusLabel');
  const fitElementCount = document.getElementById('fitElementCount');
  const fitBlockCount = document.getElementById('fitBlockCount');
  const fitCharCount = document.getElementById('fitCharCount');
  const btnSmartPaste = document.getElementById('btnSmartPaste');
  const smartPasteLabel = document.getElementById('smartPasteLabel');
  const smartPasteConfirm = document.getElementById('smartPasteConfirm');
  const smartPasteConfirmText = document.getElementById('smartPasteConfirmText');
  const btnConfirmSmartPaste = document.getElementById('btnConfirmSmartPaste');
  const btnCancelSmartPaste = document.getElementById('btnCancelSmartPaste');
  const btnCopyFitText = document.getElementById('btnCopyFitText');
  const copyFitTextLabel = document.getElementById('copyFitTextLabel');
  const btnDownloadFitTxt = document.getElementById('btnDownloadFitTxt');
  const downloadFitTxtLabel = document.getElementById('downloadFitTxtLabel');
  const btnSelectAllFit = document.getElementById('btnSelectAllFit');
  const selectAllFitLabel = document.getElementById('selectAllFitLabel');
  const btnRefreshFit = document.getElementById('btnRefreshFit');
  const btnClearFit = document.getElementById('btnClearFit');
  const btnSaveFitHistory = document.getElementById('btnSaveFitHistory');
  const saveFitHistoryLabel = document.getElementById('saveFitHistoryLabel');
  const btnOpenHistory = document.getElementById('btnOpenHistory');
  const historyCountBadge = document.getElementById('historyCountBadge');
  const fitHistoryStatus = document.getElementById('fitHistoryStatus');

  // P3 History View Elements
  const historyView = document.getElementById('historyView');
  const btnHistoryBack = document.getElementById('btnHistoryBack');
  const historyTotalSummary = document.getElementById('historyTotalSummary');
  const btnClearAllHistory = document.getElementById('btnClearAllHistory');
  const historyClearConfirm = document.getElementById('historyClearConfirm');
  const btnConfirmClearHistory = document.getElementById('btnConfirmClearHistory');
  const btnCancelClearHistory = document.getElementById('btnCancelClearHistory');
  const historyFeedback = document.getElementById('historyFeedback');
  const historyPreviewPanel = document.getElementById('historyPreviewPanel');
  const historyPreviewMeta = document.getElementById('historyPreviewMeta');
  const historyPreviewText = document.getElementById('historyPreviewText');
  const btnPreviewCopyHistory = document.getElementById('btnPreviewCopyHistory');
  const btnPreviewDownloadHistory = document.getElementById('btnPreviewDownloadHistory');
  const btnCloseHistoryPreview = document.getElementById('btnCloseHistoryPreview');
  const historyList = document.getElementById('historyList');
  const emptyHistoryState = document.getElementById('emptyHistoryState');
  const noHistoryMatchesState = document.getElementById('noHistoryMatchesState');
  const btnExportHistoryBackup = document.getElementById('btnExportHistoryBackup');
  const btnImportHistoryBackup = document.getElementById('btnImportHistoryBackup');
  const historyImportFileInput = document.getElementById('historyImportFileInput');
  const historyImportConfirm = document.getElementById('historyImportConfirm');
  const historyImportConfirmText = document.getElementById('historyImportConfirmText');
  const btnConfirmImportHistory = document.getElementById('btnConfirmImportHistory');
  const btnCancelImportHistory = document.getElementById('btnCancelImportHistory');
  const historySearchInput = document.getElementById('historySearchInput');
  const btnHistorySearchClear = document.getElementById('btnHistorySearchClear');
  const historyDateFilter = document.getElementById('historyDateFilter');
  const historyFilterCount = document.getElementById('historyFilterCount');
  const historyPreviewNote = document.getElementById('historyPreviewNote');
  const fitWordCount = document.getElementById('fitWordCount');
  const fitCharWithSpaces = document.getElementById('fitCharWithSpaces');
  const fitCharNoSpaces = document.getElementById('fitCharNoSpaces');
  const fitSearchInput = document.getElementById('fitSearchInput');
  const fitSearchCount = document.getElementById('fitSearchCount');
  const btnFitSearchPrev = document.getElementById('btnFitSearchPrev');
  const btnFitSearchNext = document.getElementById('btnFitSearchNext');
  const btnFitSearchClear = document.getElementById('btnFitSearchClear');
  const fitListSummary = document.getElementById('fitListSummary');
  const fitDocumentContainer = document.getElementById('fitDocumentContainer');
  const fitDocumentText = document.getElementById('fitDocumentText');
  const emptyFitState = document.getElementById('emptyFitState');

  let lastFitSemanticsData = null;
  let searchMatchElements = [];
  let activeMatchIndex = -1;

  // P1 Elements: Overview Counts
  const totalCountEl = document.getElementById('totalCount');
  const visibleCountEl = document.getElementById('visibleCount');
  const hiddenCountEl = document.getElementById('hiddenCount');
  const editorCountEl = document.getElementById('editorCount');
  const listSummaryEl = document.getElementById('listSummary');
  const canvasList = document.getElementById('canvasList');
  const emptyState = document.getElementById('emptyState');
  const btnScan = document.getElementById('btnScan');
  const btnRefresh = document.getElementById('btnRefresh');
  const btnScanAgain = document.getElementById('btnScanAgain');

  // P2 Elements: Text Capture Overview
  const captureTotalCountEl = document.getElementById('captureTotalCount');
  const captureCanvasesCountEl = document.getElementById('captureCanvasesCount');
  const captureStatusDot = document.getElementById('captureStatusDot');
  const captureStatusText = document.getElementById('captureStatusText');
  const captureLastMethodEl = document.getElementById('captureLastMethod');
  const captureListSummary = document.getElementById('captureListSummary');
  const captureList = document.getElementById('captureList');
  const emptyCaptureState = document.getElementById('emptyCaptureState');

  // P2 Elements: Interception Health Diagnostics
  const badgeInterceptor = document.getElementById('badgeInterceptor');
  const badgeBridge = document.getElementById('badgeBridge');
  const healthTotalCalls = document.getElementById('healthTotalCalls');
  const healthLastTime = document.getElementById('healthLastTime');
  const healthErrorBanner = document.getElementById('healthErrorBanner');
  const healthErrorMsg = document.getElementById('healthErrorMsg');
  const btnPingHealth = document.getElementById('btnPingHealth');

  // P2 Elements: Capture Controls
  const btnTogglePause = document.getElementById('btnTogglePause');
  const pauseIcon = document.getElementById('pauseIcon');
  const pauseLabel = document.getElementById('pauseLabel');
  const btnClearCapture = document.getElementById('btnClearCapture');
  const btnRefreshCapture = document.getElementById('btnRefreshCapture');

  let currentTab = null;
  let isScanning = false;
  let isCaptureActive = true;
  let currentActiveView = 'canvases';

  /**
   * Set status indicator state: 'ready', 'scanning', 'error'
   */
  function setStatus(state, message) {
    statusIndicator.className = `status-indicator ${state}`;
    statusLabel.textContent = message || (state === 'ready' ? 'Ready' : state === 'scanning' ? 'Scanning...' : 'Error');
  }

  /**
   * Update the timestamp display
   */
  function updateTimestamp() {
    const now = new Date();
    lastScanTime.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  /**
   * Show unsupported page banner and disable scanning controls
   */
  function showUnsupportedPage(title, message) {
    setStatus('error', 'Restricted');
    unsupportedBanner.classList.remove('hidden');
    bannerTitle.textContent = title || 'Restricted Page';
    bannerMessage.textContent = message || 'CanvasText cannot inspect this page due to browser security restrictions.';
    btnScan.disabled = true;
    btnRefresh.disabled = true;
    btnScanAgain.disabled = true;
    btnTogglePause.disabled = true;
    btnClearCapture.disabled = true;
    btnRefreshCapture.disabled = true;
    if (btnPingHealth) btnPingHealth.disabled = true;
    if (btnSmartPaste) btnSmartPaste.disabled = true;
    if (btnCopyFitText) btnCopyFitText.disabled = true;
    if (btnDownloadFitTxt) btnDownloadFitTxt.disabled = true;
    if (btnSelectAllFit) btnSelectAllFit.disabled = true;
    if (btnSaveFitHistory) btnSaveFitHistory.disabled = true;
    if (btnRefreshFit) btnRefreshFit.disabled = true;
    if (btnClearFit) btnClearFit.disabled = true;
    if (fitSearchInput) fitSearchInput.disabled = true;
    btnScan.style.opacity = '0.5';
    btnRefresh.style.opacity = '0.5';
    emptyState.classList.add('hidden');
    emptyCaptureState.classList.add('hidden');
    if (emptyFitState) emptyFitState.classList.add('hidden');
    canvasList.innerHTML = '';
    captureList.innerHTML = '';
    if (fitDocumentText) fitDocumentText.innerHTML = '';
    totalCountEl.textContent = '0';
    visibleCountEl.textContent = '0';
    hiddenCountEl.textContent = '0';
    editorCountEl.textContent = '0';
    listSummaryEl.textContent = '0 items';
    captureTotalCountEl.textContent = '0';
    captureCanvasesCountEl.textContent = '0';
    pillCanvasesCount.textContent = '0';
    pillCaptureCount.textContent = '0';
    if (pillFitCount) pillFitCount.textContent = '0';
    if (fitStatusLabel) fitStatusLabel.textContent = 'None';
    if (fitElementCount) fitElementCount.textContent = '0';
    if (fitBlockCount) fitBlockCount.textContent = '0';
    if (fitCharCount) fitCharCount.textContent = '0';
    if (fitWordCount) fitWordCount.textContent = '0';
    if (fitCharWithSpaces) fitCharWithSpaces.textContent = '0';
    if (fitCharNoSpaces) fitCharNoSpaces.textContent = '0';
    if (fitListSummary) fitListSummary.textContent = '0 characters';
  }

  /**
   * Check if a URL is restricted
   */
  function isRestrictedUrl(url) {
    if (!url) return false;
    return (
      url.startsWith('chrome://') ||
      url.startsWith('chrome-extension://') ||
      url.startsWith('edge://') ||
      url.startsWith('about:') ||
      url.startsWith('view-source:') ||
      url.includes('chrome.google.com/webstore') ||
      url.includes('chromewebstore.google.com')
    );
  }

  /**
   * Send a message to the active tab's content script, ensuring injection first if needed
   */
  async function sendMessageToTab(tabId, message) {
    return new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, message, (response) => {
        if (!chrome.runtime.lastError && response) {
          resolve({ success: true, response });
          return;
        }

        // Content script might not be injected yet; ask background to ensure injection
        chrome.runtime.sendMessage(
          { action: 'ENSURE_CONTENT_SCRIPT', tabId, tabUrl: currentTab ? currentTab.url : '' },
          (ensureResp) => {
            if (chrome.runtime.lastError || !ensureResp || !ensureResp.success) {
              resolve({
                success: false,
                error: (ensureResp && ensureResp.error) || 'Failed to communicate with webpage.'
              });
              return;
            }

            // Retry message after injection
            setTimeout(() => {
              chrome.tabs.sendMessage(tabId, message, (retryResp) => {
                if (chrome.runtime.lastError || !retryResp) {
                  resolve({
                    success: false,
                    error: 'Could not establish connection to webpage.'
                  });
                } else {
                  resolve({ success: true, response: retryResp });
                }
              });
            }, 100);
          }
        );
      });
    });
  }

  // =========================================================================
  // View Switcher (Canvases vs Text Capture vs Fit Semantics)
  // =========================================================================

  function switchView(viewName, options = {}) {
    currentActiveView = viewName;

    btnViewCanvases.classList.toggle('active', viewName === 'canvases');
    btnViewCapture.classList.toggle('active', viewName === 'capture');
    btnViewFitSemantics.classList.toggle('active', viewName === 'fit' || viewName === 'history');

    canvasesView.classList.toggle('hidden', viewName !== 'canvases');
    captureView.classList.toggle('hidden', viewName !== 'capture');
    fitSemanticsView.classList.toggle('hidden', viewName !== 'fit');
    if (historyView) historyView.classList.toggle('hidden', viewName !== 'history');

    if (viewName === 'capture') {
      fetchCaptureData();
    } else if (viewName === 'fit' && !options.skipFetch) {
      fetchFitSemanticsData();
    } else if (viewName === 'history') {
      loadAndRenderHistory();
    }
  }

  btnViewCanvases.addEventListener('click', () => switchView('canvases'));
  btnViewCapture.addEventListener('click', () => switchView('capture'));
  btnViewFitSemantics.addEventListener('click', () => switchView('fit'));

  // =========================================================================
  // P1: Render Detected Canvases
  // =========================================================================

  function renderCanvases(canvases) {
    updateTimestamp();

    if (!Array.isArray(canvases) || canvases.length === 0) {
      totalCountEl.textContent = '0';
      visibleCountEl.textContent = '0';
      hiddenCountEl.textContent = '0';
      editorCountEl.textContent = '0';
      listSummaryEl.textContent = '0 items';
      pillCanvasesCount.textContent = '0';
      canvasList.innerHTML = '';
      emptyState.classList.remove('hidden');
      return;
    }

    emptyState.classList.add('hidden');

    const total = canvases.length;
    const visible = canvases.filter((c) => c.visibility && c.visibility.isVisible).length;
    const hidden = total - visible;
    const editors = canvases.filter((c) => c.isLikelyEditor).length;

    totalCountEl.textContent = total;
    visibleCountEl.textContent = visible;
    hiddenCountEl.textContent = hidden;
    editorCountEl.textContent = editors;
    listSummaryEl.textContent = `${total} canvas${total === 1 ? '' : 'es'}`;
    pillCanvasesCount.textContent = total;

    // Clear existing cards
    canvasList.innerHTML = '';

    // Render cards
    canvases.forEach((canvas) => {
      const card = document.createElement('div');
      card.className = 'canvas-card';

      // Header: IDs and Badges
      const cardTop = document.createElement('div');
      cardTop.className = 'card-top';

      const idWrapper = document.createElement('div');
      idWrapper.className = 'card-id-wrapper';

      const idBadge = document.createElement('span');
      idBadge.className = 'canvas-id-badge';
      idBadge.textContent = canvas.id;
      idWrapper.appendChild(idBadge);

      if (canvas.domId) {
        const domIdTag = document.createElement('span');
        domIdTag.className = 'dom-id-tag';
        domIdTag.textContent = `#${canvas.domId}`;
        domIdTag.title = `DOM ID: ${canvas.domId}`;
        idWrapper.appendChild(domIdTag);
      }

      cardTop.appendChild(idWrapper);

      // Badge group
      const badgeGroup = document.createElement('div');
      badgeGroup.className = 'badge-group';

      if (canvas.isLikelyEditor) {
        const editorBadge = document.createElement('span');
        editorBadge.className = 'badge badge-editor';
        editorBadge.textContent = '⚡ Likely Editor';
        editorBadge.title = `Confidence: ${canvas.editorConfidence.toUpperCase()}\n${canvas.editorReasons.join('; ')}`;
        badgeGroup.appendChild(editorBadge);
      }

      if (canvas.isIframe) {
        const iframeBadge = document.createElement('span');
        iframeBadge.className = 'badge badge-iframe';
        iframeBadge.textContent = 'Iframe';
        iframeBadge.title = 'Canvas is located inside an iframe';
        badgeGroup.appendChild(iframeBadge);
      }

      const visBadge = document.createElement('span');
      const isVis = canvas.visibility && canvas.visibility.isVisible;
      visBadge.className = `badge ${isVis ? 'badge-visible' : 'badge-hidden'}`;
      visBadge.textContent = isVis ? 'Visible' : 'Hidden';
      if (canvas.visibility && canvas.visibility.reason) {
        visBadge.title = canvas.visibility.reason;
      }
      badgeGroup.appendChild(visBadge);

      cardTop.appendChild(badgeGroup);
      card.appendChild(cardTop);

      // Specifications Grid
      const specsGrid = document.createElement('div');
      specsGrid.className = 'specs-grid';

      // Internal Dimensions
      const internalSpec = document.createElement('div');
      internalSpec.className = 'spec-item';
      internalSpec.innerHTML = `
        <span class="spec-name">Internal Res</span>
        <span class="spec-val">${canvas.internalWidth} × ${canvas.internalHeight} px</span>
      `;
      specsGrid.appendChild(internalSpec);

      // CSS Display Dimensions
      const displaySpec = document.createElement('div');
      displaySpec.className = 'spec-item';
      displaySpec.innerHTML = `
        <span class="spec-name">Display Size</span>
        <span class="spec-val">${canvas.displayWidth} × ${canvas.displayHeight} px</span>
      `;
      specsGrid.appendChild(displaySpec);

      // Position
      const posSpec = document.createElement('div');
      posSpec.className = 'spec-item';
      const posX = canvas.position ? canvas.position.left : 0;
      const posY = canvas.position ? canvas.position.top : 0;
      posSpec.innerHTML = `
        <span class="spec-name">Position (X, Y)</span>
        <span class="spec-val">${posX}, ${posY}</span>
      `;
      specsGrid.appendChild(posSpec);

      // Parent Element
      const parentSpec = document.createElement('div');
      parentSpec.className = 'spec-item';
      let parentDesc = 'None';
      if (canvas.parentElement) {
        parentDesc = `<${canvas.parentElement.tagName}${canvas.parentElement.id ? '#' + canvas.parentElement.id : ''}>`;
      }
      parentSpec.innerHTML = `
        <span class="spec-name">Parent Element</span>
        <span class="spec-val" title="${parentDesc}">${parentDesc}</span>
      `;
      specsGrid.appendChild(parentSpec);

      card.appendChild(specsGrid);

      // Content status indicator
      const contentStatus = document.createElement('div');
      contentStatus.className = 'card-content-status';
      const hasContent = Boolean(canvas.hasContent);
      contentStatus.innerHTML = `
        <span class="content-dot ${hasContent ? '' : 'empty'}"></span>
        <span>${canvas.contentDetails || (hasContent ? 'Rendered content detected' : 'No content drawn')}</span>
      `;
      card.appendChild(contentStatus);

      // Highlight Action Button
      const cardActions = document.createElement('div');
      cardActions.className = 'card-actions';

      const btnHighlight = document.createElement('button');
      btnHighlight.type = 'button';
      btnHighlight.className = 'btn-highlight';
      btnHighlight.innerHTML = `
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="22" y1="12" x2="18" y2="12"></line>
          <line x1="6" y1="12" x2="2" y2="12"></line>
          <line x1="12" y1="6" x2="12" y2="2"></line>
          <line x1="12" y1="22" x2="12" y2="18"></line>
        </svg>
        Highlight Canvas
      `;

      btnHighlight.addEventListener('click', async () => {
        if (!currentTab) return;
        btnHighlight.textContent = 'Highlighting...';
        const res = await sendMessageToTab(currentTab.id, {
          action: 'HIGHLIGHT_CANVAS',
          canvasId: canvas.id
        });

        if (res.success && res.response && res.response.success) {
          btnHighlight.className = 'btn-highlight highlighted';
          btnHighlight.textContent = '✓ Highlighted';
          setTimeout(() => {
            btnHighlight.className = 'btn-highlight';
            btnHighlight.innerHTML = `
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="22" y1="12" x2="18" y2="12"></line>
                <line x1="6" y1="12" x2="2" y2="12"></line>
                <line x1="12" y1="6" x2="12" y2="2"></line>
                <line x1="12" y1="22" x2="12" y2="18"></line>
              </svg>
              Highlight Canvas
            `;
          }, 2000);
        } else {
          btnHighlight.textContent = 'Failed to highlight';
          setTimeout(() => {
            btnHighlight.className = 'btn-highlight';
            btnHighlight.textContent = 'Highlight Canvas';
          }, 1500);
        }
      });

      cardActions.appendChild(btnHighlight);
      card.appendChild(cardActions);

      canvasList.appendChild(card);
    });
  }

  // =========================================================================
  // P2: Render Captured Text Calls & Health Status
  // =========================================================================

  function renderCapturedText(data) {
    if (!data) return;

    isCaptureActive = data.enabled !== false;
    captureStatusText.textContent = isCaptureActive ? 'Active' : 'Paused';
    captureStatusDot.className = `status-dot-sm ${isCaptureActive ? '' : 'paused'}`;
    pauseIcon.textContent = isCaptureActive ? '⏸️' : '▶️';
    pauseLabel.textContent = isCaptureActive ? 'Pause' : 'Resume';

    const total = data.total || 0;
    const canvasesCount = data.canvasesCount || 0;
    const records = data.records || [];

    captureTotalCountEl.textContent = total;
    captureCanvasesCountEl.textContent = canvasesCount;
    pillCaptureCount.textContent = total;
    captureListSummary.textContent = `${total} record${total === 1 ? '' : 's'}`;

    if (records.length > 0) {
      const last = records[records.length - 1];
      captureLastMethodEl.textContent = last.method;
    } else {
      captureLastMethodEl.textContent = '--';
    }

    // Health Diagnostic Updates
    if (data.health) {
      const h = data.health;
      if (badgeInterceptor) {
        if (h.interceptorInjected) {
          badgeInterceptor.textContent = 'Yes';
          badgeInterceptor.className = 'health-badge badge-health-yes';
        } else {
          badgeInterceptor.textContent = 'No';
          badgeInterceptor.className = 'health-badge badge-health-no';
        }
      }

      if (badgeBridge) {
        if (h.bridgeConnected) {
          badgeBridge.textContent = 'Connected';
          badgeBridge.className = 'health-badge badge-health-yes';
        } else {
          badgeBridge.textContent = 'Disconnected';
          badgeBridge.className = 'health-badge badge-health-no';
        }
      }

      if (healthTotalCalls) {
        healthTotalCalls.textContent = h.totalCalls || total || 0;
      }

      if (healthLastTime) {
        if (h.lastCaptureTimestamp) {
          healthLastTime.textContent = new Date(h.lastCaptureTimestamp).toLocaleTimeString();
        } else {
          healthLastTime.textContent = 'None';
        }
      }

      if (healthErrorBanner && healthErrorMsg) {
        if (h.lastError) {
          healthErrorMsg.textContent = h.lastError;
          healthErrorBanner.classList.remove('hidden');
        } else {
          healthErrorBanner.classList.add('hidden');
        }
      }
    }

    if (records.length === 0) {
      captureList.innerHTML = '';
      emptyCaptureState.classList.remove('hidden');
      return;
    }

    emptyCaptureState.classList.add('hidden');
    captureList.innerHTML = '';

    // Render in reverse chronological order (newest first)
    const reversed = [...records].reverse();

    reversed.forEach((rec) => {
      const card = document.createElement('div');
      card.className = 'capture-card';

      // Card Top Header
      const cardTop = document.createElement('div');
      cardTop.className = 'capture-card-top';

      const methodBadge = document.createElement('span');
      methodBadge.className = `method-badge ${rec.method === 'fillText' ? 'method-fill' : 'method-stroke'}`;
      methodBadge.textContent = rec.method;
      cardTop.appendChild(methodBadge);

      const canvasBadge = document.createElement('span');
      canvasBadge.className = 'capture-canvas-badge';
      canvasBadge.textContent = rec.canvasId || 'canvas';
      cardTop.appendChild(canvasBadge);

      card.appendChild(cardTop);

      // Text Content (Safe textContent assignment - zero HTML injection!)
      const textBlock = document.createElement('div');
      textBlock.className = 'capture-text-content';
      textBlock.textContent = rec.text;
      card.appendChild(textBlock);

      // Metadata Row
      const metaRow = document.createElement('div');
      metaRow.className = 'capture-meta-row';

      // Coordinates
      const coordsItem = document.createElement('div');
      coordsItem.className = 'meta-item';
      coordsItem.innerHTML = `<span class="meta-label">pos:</span><span class="meta-value">(${rec.x}, ${rec.y})</span>`;
      metaRow.appendChild(coordsItem);

      // Font
      const fontItem = document.createElement('div');
      fontItem.className = 'meta-item';
      fontItem.title = rec.font || 'default font';
      fontItem.innerHTML = `<span class="meta-label">font:</span><span class="meta-value">${rec.fontSize} ${rec.fontFamily}</span>`;
      metaRow.appendChild(fontItem);

      // MaxWidth if specified
      if (rec.maxWidth !== null && rec.maxWidth !== undefined) {
        const mwItem = document.createElement('div');
        mwItem.className = 'meta-item';
        mwItem.innerHTML = `<span class="meta-label">maxW:</span><span class="meta-value">${rec.maxWidth}px</span>`;
        metaRow.appendChild(mwItem);
      }

      // Time
      const timeItem = document.createElement('div');
      timeItem.className = 'meta-item';
      const timeStr = rec.timestamp ? new Date(rec.timestamp).toLocaleTimeString() : '';
      timeItem.innerHTML = `<span class="meta-label">time:</span><span class="meta-value">${timeStr}</span>`;
      metaRow.appendChild(timeItem);

      card.appendChild(metaRow);
      captureList.appendChild(card);
    });
  }

  /**
   * Fetch captured text data from active tab
   */
  async function fetchCaptureData() {
    if (!currentTab) return;
    if (isRestrictedUrl(currentTab.url)) return;

    const res = await sendMessageToTab(currentTab.id, { action: 'GET_CAPTURE_DATA' });
    if (res.success && res.response && res.response.success) {
      renderCapturedText(res.response);
    }
  }

  // P2 Button Listeners
  btnTogglePause.addEventListener('click', async () => {
    if (!currentTab) return;
    const action = isCaptureActive ? 'PAUSE_CAPTURE' : 'RESUME_CAPTURE';
    const res = await sendMessageToTab(currentTab.id, { action });
    if (res.success && res.response && res.response.success) {
      isCaptureActive = res.response.enabled;
      captureStatusText.textContent = isCaptureActive ? 'Active' : 'Paused';
      captureStatusDot.className = `status-dot-sm ${isCaptureActive ? '' : 'paused'}`;
      pauseIcon.textContent = isCaptureActive ? '⏸️' : '▶️';
      pauseLabel.textContent = isCaptureActive ? 'Pause' : 'Resume';
    }
  });

  btnClearCapture.addEventListener('click', async () => {
    if (!currentTab) return;
    const res = await sendMessageToTab(currentTab.id, { action: 'CLEAR_CAPTURE_DATA' });
    if (res.success && res.response && res.response.success) {
      renderCapturedText({
        enabled: isCaptureActive,
        total: 0,
        canvasesCount: 0,
        records: [],
        health: {
          interceptorInjected: true,
          bridgeConnected: true,
          totalCalls: 0,
          lastCaptureTimestamp: 0,
          lastError: null
        }
      });
    }
  });

  btnRefreshCapture.addEventListener('click', () => fetchCaptureData());

  if (btnPingHealth) {
    btnPingHealth.addEventListener('click', async () => {
      btnPingHealth.textContent = 'Checking...';
      await fetchCaptureData();
      setTimeout(() => {
        btnPingHealth.textContent = 'Ping Status';
      }, 500);
    });
  }

  // =========================================================================
  // Fit Semantics Extractor: Fetch & Render
  // =========================================================================

  async function fetchFitSemanticsData(isManualScan = false) {
    if (!currentTab) return;
    if (isManualScan) {
      setStatus('scanning', 'Scanning Fit Semantics...');
    }

    const action = isManualScan ? 'SCAN_FIT_SEMANTICS' : 'GET_FIT_SEMANTICS_DATA';
    const result = await sendMessageToTab(currentTab.id, { action });

    if (isManualScan) {
      setStatus('ready', 'Active');
    }

    if (result.success && result.response) {
      renderFitSemantics(result.response);
    } else {
      renderFitSemantics(null);
    }
  }

  /**
   * Compute word and character statistics for extracted text without mutating it.
   */
  function computeTextStats(text) {
    const raw = typeof text === 'string' ? text : '';
    const trimmed = raw.trim();
    return {
      words: trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length,
      charsWithSpaces: raw.length,
      charsNoSpaces: raw.replace(/\s/g, '').length
    };
  }

  /**
   * Update search match counter and Prev/Next/Clear button states.
   */
  function updateSearchControls(query) {
    const hasQuery = typeof query === 'string' && query.length > 0;
    const total = searchMatchElements.length;

    if (btnFitSearchClear) btnFitSearchClear.disabled = !hasQuery;
    if (btnFitSearchPrev) btnFitSearchPrev.disabled = !hasQuery || total === 0;
    if (btnFitSearchNext) btnFitSearchNext.disabled = !hasQuery || total === 0;

    if (!fitSearchCount) return;
    if (!hasQuery) {
      fitSearchCount.textContent = '';
      fitSearchCount.classList.remove('no-matches');
    } else if (total === 0) {
      fitSearchCount.textContent = '0 matches';
      fitSearchCount.classList.add('no-matches');
    } else {
      fitSearchCount.textContent = `${activeMatchIndex + 1} / ${total}`;
      fitSearchCount.classList.remove('no-matches');
    }
  }

  /**
   * Highlight and scroll to the active search match.
   */
  function setActiveMatch(index) {
    if (searchMatchElements.length === 0) {
      activeMatchIndex = -1;
      return;
    }
    searchMatchElements.forEach((el) => el.classList.remove('active'));
    const total = searchMatchElements.length;
    activeMatchIndex = ((index % total) + total) % total;
    const activeEl = searchMatchElements[activeMatchIndex];
    activeEl.classList.add('active');
    if (typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  /**
   * Render extracted Fit Semantics paragraphs with optional case-insensitive search highlights.
   * Never mutates lastFitSemanticsData.fullText.
   */
  function renderFitDocumentContent(data, rawQuery) {
    if (!fitDocumentText) return;
    fitDocumentText.innerHTML = '';
    searchMatchElements = [];
    activeMatchIndex = -1;

    if (!data || !data.blocks || data.blocks.length === 0) {
      updateSearchControls('');
      return;
    }

    const query = typeof rawQuery === 'string' ? rawQuery : '';
    const lowerQuery = query.toLowerCase();

    data.blocks.forEach((block, bIdx) => {
      const blockWrap = document.createElement('div');
      blockWrap.className = 'fit-entry-block';

      if (data.blocks.length > 1) {
        const titleEl = document.createElement('div');
        titleEl.className = 'fit-entry-title';
        titleEl.textContent = `Entry ${bIdx + 1} (${block.paragraphs.length} paragraphs)`;
        blockWrap.appendChild(titleEl);
      }

      block.paragraphs.forEach((paraText) => {
        const p = document.createElement('p');
        p.className = 'fit-para';

        if (!query) {
          p.textContent = paraText;
        } else {
          const lowerPara = paraText.toLowerCase();
          let cursor = 0;
          let matchIdx = lowerPara.indexOf(lowerQuery, cursor);

          while (matchIdx !== -1) {
            if (matchIdx > cursor) {
              p.appendChild(document.createTextNode(paraText.slice(cursor, matchIdx)));
            }
            const mark = document.createElement('mark');
            mark.className = 'fit-search-match';
            mark.textContent = paraText.slice(matchIdx, matchIdx + query.length);
            p.appendChild(mark);
            searchMatchElements.push(mark);

            cursor = matchIdx + query.length;
            matchIdx = lowerPara.indexOf(lowerQuery, cursor);
          }

          if (cursor < paraText.length) {
            p.appendChild(document.createTextNode(paraText.slice(cursor)));
          }
        }

        blockWrap.appendChild(p);
      });

      fitDocumentText.appendChild(blockWrap);
    });

    if (query && searchMatchElements.length > 0) {
      setActiveMatch(0);
    }
    updateSearchControls(query);
  }

  function renderFitSemantics(data) {
    lastFitSemanticsData = data;
    if (!data || !data.detected || !data.blocks || data.blocks.length === 0) {
      if (fitStatusLabel) {
        fitStatusLabel.textContent = 'None';
        fitStatusLabel.className = 'overview-status-text';
      }
      if (fitElementCount) fitElementCount.textContent = '0';
      if (fitBlockCount) fitBlockCount.textContent = '0';
      if (fitCharCount) fitCharCount.textContent = '0';
      if (fitWordCount) fitWordCount.textContent = '0';
      if (fitCharWithSpaces) fitCharWithSpaces.textContent = '0';
      if (fitCharNoSpaces) fitCharNoSpaces.textContent = '0';
      if (pillFitCount) pillFitCount.textContent = '0';
      if (fitListSummary) fitListSummary.textContent = '0 characters';
      if (fitSearchInput) {
        fitSearchInput.value = '';
        fitSearchInput.disabled = true;
      }
      renderFitDocumentContent(null, '');
      if (emptyFitState) emptyFitState.classList.remove('hidden');
      if (smartPasteConfirm) smartPasteConfirm.classList.add('hidden');
      if (btnSmartPaste) btnSmartPaste.disabled = true;
    if (btnCopyFitText) btnCopyFitText.disabled = true;
      if (btnDownloadFitTxt) btnDownloadFitTxt.disabled = true;
      if (btnSelectAllFit) btnSelectAllFit.disabled = true;
      if (btnSaveFitHistory) btnSaveFitHistory.disabled = true;
      return;
    }

    const stats = computeTextStats(data.fullText || '');

    if (fitStatusLabel) {
      fitStatusLabel.textContent = 'Detected';
      fitStatusLabel.className = 'overview-status-text detected';
    }
    if (fitElementCount) fitElementCount.textContent = String(data.elementCount || data.blocks.length);
    if (fitBlockCount) fitBlockCount.textContent = String(data.blockCount || data.blocks.length);
    if (fitCharCount) fitCharCount.textContent = String(stats.charsWithSpaces);
    if (fitWordCount) fitWordCount.textContent = String(stats.words);
    if (fitCharWithSpaces) fitCharWithSpaces.textContent = String(stats.charsWithSpaces);
    if (fitCharNoSpaces) fitCharNoSpaces.textContent = String(stats.charsNoSpaces);
    if (pillFitCount) pillFitCount.textContent = String(data.blocks.length);

    if (fitListSummary) {
      fitListSummary.textContent = `${stats.charsWithSpaces} characters • ${stats.words} words`;
    }

    if (emptyFitState) emptyFitState.classList.add('hidden');
    const hasExportableText = Boolean(data.fullText && data.fullText.length > 0);
    if (btnSmartPaste) btnSmartPaste.disabled = !hasExportableText;
    if (btnCopyFitText) btnCopyFitText.disabled = !hasExportableText;
    if (btnDownloadFitTxt) btnDownloadFitTxt.disabled = !hasExportableText;
    if (btnSelectAllFit) btnSelectAllFit.disabled = !hasExportableText;
    if (btnSaveFitHistory) btnSaveFitHistory.disabled = !hasExportableText;
    if (fitSearchInput) fitSearchInput.disabled = false;

    const currentQuery = fitSearchInput ? fitSearchInput.value : '';
    renderFitDocumentContent(data, currentQuery);
  }

  // Fit Semantics Event Listeners

  // =========================================================================
  // P5: WorkScribe Smart Paste (Safe Editor Detection, Focus & Clipboard Copy)
  // =========================================================================

  let pendingSmartPasteText = null;

  async function executeSmartPasteCopyAndFocus(textToCopy) {
    if (!currentTab || typeof textToCopy !== 'string' || textToCopy.length === 0) return;

    try {
      await navigator.clipboard.writeText(textToCopy);
    } catch (clipErr) {
      showInlineStatus(fitHistoryStatus, 'fit', 'error', 'Paste unavailable – clipboard access failed.');
      return;
    }

    const focusRes = await sendMessageToTab(currentTab.id, { action: 'FOCUS_WORKSCRIBE_EDITOR' });
    const focusResp = focusRes && focusRes.response;

    if (!focusRes.success || !focusResp || !focusResp.success) {
      const errMsg = (focusResp && focusResp.error) || focusRes.error || 'Paste unavailable – editor rejected the operation.';
      showInlineStatus(fitHistoryStatus, 'fit', 'error', errMsg);
      return;
    }

    if (smartPasteLabel) {
      smartPasteLabel.textContent = 'Copied ✓';
      setTimeout(() => {
        if (smartPasteLabel) smartPasteLabel.textContent = 'Paste into WorkScribe';
      }, 2500);
    }
    showInlineStatus(
      fitHistoryStatus,
      'fit',
      'warning',
      'Text copied to clipboard & editor focused. Direct paste (Ctrl+V) is unsupported or blocked by WorkScribe; paste into an external app or use Download TXT.',
      7000
    );
  }

  if (btnSmartPaste) {
    btnSmartPaste.addEventListener('click', async () => {
      if (!currentTab || !lastFitSemanticsData || typeof lastFitSemanticsData.fullText !== 'string' || lastFitSemanticsData.fullText.length === 0) {
        showInlineStatus(fitHistoryStatus, 'fit', 'error', 'No extracted text available.');
        return;
      }

      if (smartPasteConfirm) smartPasteConfirm.classList.add('hidden');
      pendingSmartPasteText = null;

      const checkRes = await sendMessageToTab(currentTab.id, { action: 'CHECK_WORKSCRIBE_EDITOR' });
      const info = checkRes && checkRes.response;

      if (!checkRes.success || !info) {
        showInlineStatus(fitHistoryStatus, 'fit', 'error', (checkRes && checkRes.error) || 'Editor not detected.');
        return;
      }

      if (!info.detected) {
        showInlineStatus(fitHistoryStatus, 'fit', 'error', 'Editor not detected.');
        return;
      }

      if (!info.visible || !info.editable) {
        showInlineStatus(fitHistoryStatus, 'fit', 'error', 'Paste unavailable – editor rejected the operation.');
        return;
      }

      if (info.hasExistingContent) {
        pendingSmartPasteText = lastFitSemanticsData.fullText;
        if (smartPasteConfirmText) {
          smartPasteConfirmText.textContent = `Left-side editor already has content (${info.existingLength} chars). Focus editor & copy extracted text?`;
        }
        if (smartPasteConfirm) smartPasteConfirm.classList.remove('hidden');
        return;
      }

      await executeSmartPasteCopyAndFocus(lastFitSemanticsData.fullText);
    });
  }

  if (btnCancelSmartPaste) {
    btnCancelSmartPaste.addEventListener('click', () => {
      pendingSmartPasteText = null;
      if (smartPasteConfirm) smartPasteConfirm.classList.add('hidden');
    });
  }

  if (btnConfirmSmartPaste) {
    btnConfirmSmartPaste.addEventListener('click', async () => {
      const text = pendingSmartPasteText;
      pendingSmartPasteText = null;
      if (smartPasteConfirm) smartPasteConfirm.classList.add('hidden');
      if (text) {
        await executeSmartPasteCopyAndFocus(text);
      }
    });
  }

  if (btnCopyFitText) {
    btnCopyFitText.addEventListener('click', async () => {
      if (!lastFitSemanticsData || !lastFitSemanticsData.fullText) return;
      try {
        await navigator.clipboard.writeText(lastFitSemanticsData.fullText);
        if (copyFitTextLabel) copyFitTextLabel.textContent = 'Copied!';
        setTimeout(() => {
          if (copyFitTextLabel) copyFitTextLabel.textContent = 'Copy All Text';
        }, 1500);
      } catch (err) {
        console.warn('[CanvasText] Copy failed:', err);
      }
    });
  }

  /**
   * Generate timestamped export filename: CanvasText_Extracted_YYYY-MM-DD_HHmmss.txt
   */
  function buildExportFilename(now = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const timePart = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    return `CanvasText_Extracted_${datePart}_${timePart}.txt`;
  }

  /**
   * Reusable Blob download helper for TXT and JSON backup exports.
   */
  function exportBlobDownload(blob, filename) {
    let objectUrl = null;
    let tempLink = null;
    try {
      objectUrl = URL.createObjectURL(blob);
      tempLink = document.createElement('a');
      tempLink.href = objectUrl;
      tempLink.download = filename;
      tempLink.style.display = 'none';
      document.body.appendChild(tempLink);
      tempLink.click();
      return { success: true };
    } catch (err) {
      return { success: false, error: err && err.message ? err.message : 'Download failed.' };
    } finally {
      if (tempLink && tempLink.parentNode) {
        tempLink.parentNode.removeChild(tempLink);
      }
      if (objectUrl) {
        const urlToRevoke = objectUrl;
        setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1000);
      }
    }
  }

  /**
   * Reusable UTF-8 TXT export helper for both P2 active export and P3/P4 history export.
   */
  function exportTextAsTxt(text, filename) {
    if (typeof text !== 'string' || text.length === 0) {
      return { success: false, error: 'No text available to download.' };
    }
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    return exportBlobDownload(blob, filename || buildExportFilename());
  }

  if (btnDownloadFitTxt) {
    btnDownloadFitTxt.addEventListener('click', () => {
      if (!lastFitSemanticsData || typeof lastFitSemanticsData.fullText !== 'string' || lastFitSemanticsData.fullText.length === 0) {
        return;
      }
      const dlRes = exportTextAsTxt(lastFitSemanticsData.fullText, buildExportFilename());
      if (dlRes.success) {
        if (downloadFitTxtLabel) downloadFitTxtLabel.textContent = 'Download started';
        setTimeout(() => {
          if (downloadFitTxtLabel) downloadFitTxtLabel.textContent = 'Download TXT';
        }, 1800);
      } else {
        console.warn('[CanvasText] Download TXT failed:', dlRes.error);
        if (downloadFitTxtLabel) downloadFitTxtLabel.textContent = 'Download failed';
        setTimeout(() => {
          if (downloadFitTxtLabel) downloadFitTxtLabel.textContent = 'Download TXT';
        }, 2000);
      }
    });
  }

  // =========================================================================
  // P3: Extraction History (Explicit Local Save, View, Copy, Download, Delete)
  // =========================================================================

  const HISTORY_STORAGE_KEY = 'canvastext_extraction_history_v1';
  const HISTORY_MAX_SESSIONS = 20;
  const HISTORY_MAX_CHARS = 250000;
  const HISTORY_MAX_TOTAL_BYTES = 7 * 1024 * 1024; // ~7 MB safe total quota budget
  const HISTORY_MAX_NAME_CHARS = 100;
  const HISTORY_MAX_NOTE_CHARS = 1000;
  const HISTORY_BACKUP_VERSION = 1;

  function measureSerializedBytes(records) {
    const serialized = JSON.stringify({ [HISTORY_STORAGE_KEY]: records });
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(serialized).length;
    }
    return new Blob([serialized]).size;
  }
  let allHistoryRecords = [];
  let activePreviewRecord = null;
  let pendingImportState = null;
  let fitStatusTimer = null;
  let historyFeedbackTimer = null;

  function showInlineStatus(el, timerRefName, type, msg, autoHideMs = 4000) {
    if (!el) return;
    el.className = `history-status-msg ${type}`;
    el.textContent = msg;
    el.classList.remove('hidden');

    if (timerRefName === 'fit' && fitStatusTimer) clearTimeout(fitStatusTimer);
    if (timerRefName === 'history' && historyFeedbackTimer) clearTimeout(historyFeedbackTimer);

    if (autoHideMs > 0) {
      const t = setTimeout(() => {
        el.classList.add('hidden');
      }, autoHideMs);
      if (timerRefName === 'fit') fitStatusTimer = t;
      else historyFeedbackTimer = t;
    }
  }

  function sanitizeHistoryRecords(rawList) {
    if (!Array.isArray(rawList)) return [];
    const valid = [];
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      if (typeof item.id !== 'string' || !item.id) continue;
      if (typeof item.text !== 'string' || item.text.length === 0) continue;
      const savedAt = typeof item.savedAt === 'string' && !Number.isNaN(Date.parse(item.savedAt))
        ? item.savedAt
        : new Date().toISOString();
      const stats = computeTextStats(item.text);
      const cleanName = typeof item.name === 'string' ? item.name.trim().slice(0, HISTORY_MAX_NAME_CHARS) : '';
      const cleanNote = typeof item.note === 'string' ? item.note.slice(0, HISTORY_MAX_NOTE_CHARS) : '';
      valid.push({
        id: item.id,
        name: cleanName,
        note: cleanNote,
        savedAt,
        text: item.text,
        wordCount: typeof item.wordCount === 'number' ? item.wordCount : stats.words,
        charCount: typeof item.charCount === 'number' ? item.charCount : stats.charsWithSpaces
      });
    }
    valid.sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
    return valid;
  }

  function readHistoryFromStorage() {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
        return resolve({ success: false, error: 'Local storage API is unavailable.', records: [] });
      }
      try {
        chrome.storage.local.get([HISTORY_STORAGE_KEY], (res) => {
          if (chrome.runtime && chrome.runtime.lastError) {
            return resolve({
              success: false,
              error: chrome.runtime.lastError.message || 'Failed to read history storage.',
              records: []
            });
          }
          const records = sanitizeHistoryRecords(res ? res[HISTORY_STORAGE_KEY] : []);
          resolve({ success: true, records });
        });
      } catch (err) {
        resolve({ success: false, error: (err && err.message) || 'Storage read error.', records: [] });
      }
    });
  }

  function writeHistoryToStorage(records) {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
        return resolve({ success: false, error: 'Local storage API is unavailable.' });
      }
      try {
        chrome.storage.local.set({ [HISTORY_STORAGE_KEY]: records }, () => {
          if (chrome.runtime && chrome.runtime.lastError) {
            return resolve({
              success: false,
              error: chrome.runtime.lastError.message || 'Failed to write history storage.'
            });
          }
          resolve({ success: true });
        });
      } catch (err) {
        resolve({ success: false, error: (err && err.message) || 'Storage write error.' });
      }
    });
  }

  function updateHistoryBadge(count) {
    if (historyCountBadge) {
      historyCountBadge.textContent = String(count);
      historyCountBadge.classList.toggle('hidden', count <= 0);
    }
    if (historyTotalSummary) {
      historyTotalSummary.textContent = `${count} / ${HISTORY_MAX_SESSIONS} saved`;
    }
  }

  async function refreshHistoryBadge() {
    const res = await readHistoryFromStorage();
    if (res.success) {
      updateHistoryBadge(res.records.length);
    }
  }

  function formatHistoryDate(isoStr) {
    try {
      return new Date(isoStr).toLocaleString([], {
        year: 'numeric', month: 'short', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      });
    } catch (_) {
      return isoStr;
    }
  }

  function getDefaultSessionName(rec) {
    return `Extraction – ${formatHistoryDate(rec.savedAt)}`;
  }

  function closeHistoryPreview() {
    activePreviewRecord = null;
    if (historyPreviewPanel) historyPreviewPanel.classList.add('hidden');
    if (historyPreviewText) historyPreviewText.textContent = '';
    if (historyPreviewNote) {
      historyPreviewNote.textContent = '';
      historyPreviewNote.classList.add('hidden');
    }
  }

  function openHistoryPreview(record) {
    if (!record || !historyPreviewPanel || !historyPreviewText) return;
    activePreviewRecord = record;
    const displayTitle = record.name || getDefaultSessionName(record);
    if (historyPreviewMeta) {
      historyPreviewMeta.textContent = `${displayTitle} • ${record.wordCount} words • ${record.charCount} chars`;
    }
    if (historyPreviewNote) {
      if (record.note && record.note.trim().length > 0) {
        historyPreviewNote.textContent = `Note: ${record.note}`;
        historyPreviewNote.classList.remove('hidden');
      } else {
        historyPreviewNote.textContent = '';
        historyPreviewNote.classList.add('hidden');
      }
    }
    historyPreviewText.textContent = record.text;
    historyPreviewPanel.classList.remove('hidden');
  }

  function filterHistoryRecords(records, rawQuery, dateRange) {
    const query = typeof rawQuery === 'string' ? rawQuery.trim().toLowerCase() : '';
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const msPerDay = 24 * 60 * 60 * 1000;

    return records.filter((rec) => {
      const savedMs = Date.parse(rec.savedAt);
      if (dateRange === 'today') {
        if (Number.isNaN(savedMs) || savedMs < startOfToday) return false;
      } else if (dateRange === '7d') {
        if (Number.isNaN(savedMs) || (now.getTime() - savedMs) > 7 * msPerDay) return false;
      } else if (dateRange === '30d') {
        if (Number.isNaN(savedMs) || (now.getTime() - savedMs) > 30 * msPerDay) return false;
      }

      if (!query) return true;
      const nameStr = (rec.name || getDefaultSessionName(rec)).toLowerCase();
      const noteStr = (rec.note || '').toLowerCase();
      const textStr = (rec.text || '').toLowerCase();
      return nameStr.includes(query) || noteStr.includes(query) || textStr.includes(query);
    });
  }

  function renderHistoryList(records) {
    allHistoryRecords = Array.isArray(records) ? records : [];
    updateHistoryBadge(allHistoryRecords.length);
    if (btnClearAllHistory) btnClearAllHistory.disabled = allHistoryRecords.length === 0;
    if (btnExportHistoryBackup) btnExportHistoryBackup.disabled = allHistoryRecords.length === 0;
    if (historyClearConfirm) historyClearConfirm.classList.add('hidden');

    const query = historySearchInput ? historySearchInput.value : '';
    const dateRange = historyDateFilter ? historyDateFilter.value : 'all';
    if (btnHistorySearchClear) btnHistorySearchClear.disabled = !(query && query.length > 0);

    if (!historyList || !emptyHistoryState) return;
    historyList.innerHTML = '';

    if (allHistoryRecords.length === 0) {
      closeHistoryPreview();
      if (noHistoryMatchesState) noHistoryMatchesState.classList.add('hidden');
      if (historyFilterCount) historyFilterCount.textContent = '0 shown';
      emptyHistoryState.classList.remove('hidden');
      return;
    }

    emptyHistoryState.classList.add('hidden');
    const filtered = filterHistoryRecords(allHistoryRecords, query, dateRange);
    if (historyFilterCount) {
      historyFilterCount.textContent = `${filtered.length} of ${allHistoryRecords.length} shown`;
    }

    if (filtered.length === 0) {
      if (noHistoryMatchesState) noHistoryMatchesState.classList.remove('hidden');
      return;
    }

    if (noHistoryMatchesState) noHistoryMatchesState.classList.add('hidden');

    filtered.forEach((rec) => {
      const card = document.createElement('div');
      card.className = 'history-card';

      // Title row (custom or default name + note indicator)
      const titleRow = document.createElement('div');
      titleRow.className = 'history-card-title-row';

      const titleEl = document.createElement('span');
      titleEl.className = 'history-card-title';
      titleEl.textContent = rec.name || getDefaultSessionName(rec);
      titleRow.appendChild(titleEl);

      if (rec.note && rec.note.trim().length > 0) {
        const noteBadge = document.createElement('span');
        noteBadge.className = 'history-note-badge';
        noteBadge.textContent = 'Note';
        titleRow.appendChild(noteBadge);
      }
      card.appendChild(titleRow);

      const top = document.createElement('div');
      top.className = 'history-card-top';

      const dateEl = document.createElement('span');
      dateEl.className = 'history-card-date';
      dateEl.textContent = formatHistoryDate(rec.savedAt);
      top.appendChild(dateEl);

      const statsEl = document.createElement('span');
      statsEl.className = 'history-card-stats';
      statsEl.textContent = `${rec.wordCount} words • ${rec.charCount} chars`;
      top.appendChild(statsEl);

      card.appendChild(top);

      if (rec.note && rec.note.trim().length > 0) {
        const noteEl = document.createElement('div');
        noteEl.className = 'history-card-note';
        const trimmedNote = rec.note.trim();
        noteEl.textContent = trimmedNote.length > 100 ? trimmedNote.slice(0, 100) + '...' : trimmedNote;
        card.appendChild(noteEl);
      }

      const previewEl = document.createElement('div');
      previewEl.className = 'history-card-preview';
      const normalizedPreview = rec.text.replace(/\s+/g, ' ').trim();
      previewEl.textContent = normalizedPreview.length > 140
        ? normalizedPreview.slice(0, 140) + '...'
        : normalizedPreview;
      card.appendChild(previewEl);

      // Slot for inline Rename or Note editor
      const inlineSlot = document.createElement('div');
      inlineSlot.className = 'hidden';
      card.appendChild(inlineSlot);

      const actions = document.createElement('div');
      actions.className = 'history-card-actions';

      const btnView = document.createElement('button');
      btnView.type = 'button';
      btnView.className = 'btn btn-secondary btn-xs';
      btnView.textContent = 'View';
      btnView.addEventListener('click', () => openHistoryPreview(rec));

      const btnCopy = document.createElement('button');
      btnCopy.type = 'button';
      btnCopy.className = 'btn btn-secondary btn-xs';
      btnCopy.textContent = 'Copy';
      btnCopy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(rec.text);
          showInlineStatus(historyFeedback, 'history', 'success', 'Copied saved session to clipboard.');
        } catch (err) {
          showInlineStatus(historyFeedback, 'history', 'error', 'Failed to copy saved text.');
        }
      });

      const btnDownload = document.createElement('button');
      btnDownload.type = 'button';
      btnDownload.className = 'btn btn-secondary btn-xs';
      btnDownload.textContent = 'Download';
      btnDownload.addEventListener('click', () => {
        const dlRes = exportTextAsTxt(rec.text, buildExportFilename(new Date(rec.savedAt)));
        if (dlRes.success) {
          showInlineStatus(historyFeedback, 'history', 'success', 'Download started.');
        } else {
          showInlineStatus(historyFeedback, 'history', 'error', dlRes.error || 'Download failed.');
        }
      });

      const btnRename = document.createElement('button');
      btnRename.type = 'button';
      btnRename.className = 'btn btn-secondary btn-xs';
      btnRename.textContent = 'Rename';
      btnRename.addEventListener('click', () => {
        inlineSlot.innerHTML = '';
        inlineSlot.className = 'history-inline-editor';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'history-inline-input';
        input.value = rec.name || getDefaultSessionName(rec);
        input.placeholder = 'Enter session name...';

        const footer = document.createElement('div');
        footer.className = 'history-inline-footer';

        const limitEl = document.createElement('span');
        limitEl.className = 'history-char-limit';
        limitEl.textContent = `${input.value.length} / ${HISTORY_MAX_NAME_CHARS}`;
        input.addEventListener('input', () => {
          limitEl.textContent = `${input.value.length} / ${HISTORY_MAX_NAME_CHARS}`;
        });

        const btnGroup = document.createElement('div');
        btnGroup.className = 'history-confirm-actions';

        const btnSaveName = document.createElement('button');
        btnSaveName.type = 'button';
        btnSaveName.className = 'btn btn-primary btn-xs';
        btnSaveName.textContent = 'Save';
        btnSaveName.addEventListener('click', async () => {
          const trimmedName = input.value.trim();
          if (trimmedName.length === 0) {
            showInlineStatus(historyFeedback, 'history', 'error', 'Session name cannot be empty.');
            return;
          }
          if (trimmedName.length > HISTORY_MAX_NAME_CHARS) {
            showInlineStatus(historyFeedback, 'history', 'error', `Session name must be ${HISTORY_MAX_NAME_CHARS} characters or fewer.`);
            return;
          }
          const readRes = await readHistoryFromStorage();
          if (!readRes.success) {
            showInlineStatus(historyFeedback, 'history', 'error', readRes.error);
            return;
          }
          const updatedList = readRes.records.map((r) => (r.id === rec.id ? { ...r, name: trimmedName } : r));
          if (measureSerializedBytes(updatedList) > HISTORY_MAX_TOTAL_BYTES) {
            showInlineStatus(historyFeedback, 'history', 'warning', 'History storage budget exceeded (7.0 MB max).');
            return;
          }
          const writeRes = await writeHistoryToStorage(updatedList);
          if (!writeRes.success) {
            showInlineStatus(historyFeedback, 'history', 'error', writeRes.error);
            return;
          }
          if (activePreviewRecord && activePreviewRecord.id === rec.id) {
            openHistoryPreview({ ...rec, name: trimmedName });
          }
          renderHistoryList(updatedList);
          showInlineStatus(historyFeedback, 'history', 'success', 'Session renamed.');
        });

        const btnCancelName = document.createElement('button');
        btnCancelName.type = 'button';
        btnCancelName.className = 'btn btn-secondary btn-xs';
        btnCancelName.textContent = 'Cancel';
        btnCancelName.addEventListener('click', () => {
          inlineSlot.className = 'hidden';
          inlineSlot.innerHTML = '';
        });

        btnGroup.appendChild(btnSaveName);
        btnGroup.appendChild(btnCancelName);
        footer.appendChild(limitEl);
        footer.appendChild(btnGroup);
        inlineSlot.appendChild(input);
        inlineSlot.appendChild(footer);
        input.focus();
      });

      const btnNote = document.createElement('button');
      btnNote.type = 'button';
      btnNote.className = 'btn btn-secondary btn-xs';
      btnNote.textContent = (rec.note && rec.note.trim().length > 0) ? 'Edit Note' : 'Add Note';
      btnNote.addEventListener('click', () => {
        inlineSlot.innerHTML = '';
        inlineSlot.className = 'history-inline-editor';

        const textarea = document.createElement('textarea');
        textarea.className = 'history-note-textarea';
        textarea.value = rec.note || '';
        textarea.placeholder = 'Write a short note for this session...';

        const footer = document.createElement('div');
        footer.className = 'history-inline-footer';

        const limitEl = document.createElement('span');
        limitEl.className = 'history-char-limit';
        limitEl.textContent = `${textarea.value.length} / ${HISTORY_MAX_NOTE_CHARS}`;
        textarea.addEventListener('input', () => {
          limitEl.textContent = `${textarea.value.length} / ${HISTORY_MAX_NOTE_CHARS}`;
        });

        const btnGroup = document.createElement('div');
        btnGroup.className = 'history-confirm-actions';

        const saveNoteValue = async (nextNote, statusMessage) => {
          if (nextNote.length > HISTORY_MAX_NOTE_CHARS) {
            showInlineStatus(historyFeedback, 'history', 'error', `Note must be ${HISTORY_MAX_NOTE_CHARS.toLocaleString()} characters or fewer.`);
            return;
          }
          const readRes = await readHistoryFromStorage();
          if (!readRes.success) {
            showInlineStatus(historyFeedback, 'history', 'error', readRes.error);
            return;
          }
          const updatedList = readRes.records.map((r) => (r.id === rec.id ? { ...r, note: nextNote } : r));
          if (measureSerializedBytes(updatedList) > HISTORY_MAX_TOTAL_BYTES) {
            showInlineStatus(historyFeedback, 'history', 'warning', 'History storage budget exceeded (7.0 MB max).');
            return;
          }
          const writeRes = await writeHistoryToStorage(updatedList);
          if (!writeRes.success) {
            showInlineStatus(historyFeedback, 'history', 'error', writeRes.error);
            return;
          }
          if (activePreviewRecord && activePreviewRecord.id === rec.id) {
            openHistoryPreview({ ...rec, note: nextNote });
          }
          renderHistoryList(updatedList);
          showInlineStatus(historyFeedback, 'history', 'success', statusMessage);
        };

        const btnSaveNote = document.createElement('button');
        btnSaveNote.type = 'button';
        btnSaveNote.className = 'btn btn-primary btn-xs';
        btnSaveNote.textContent = 'Save Note';
        btnSaveNote.addEventListener('click', () => {
          const val = textarea.value.trim();
          saveNoteValue(val, val ? 'Note saved.' : 'Note removed.');
        });

        btnGroup.appendChild(btnSaveNote);

        if (rec.note && rec.note.trim().length > 0) {
          const btnRemoveNote = document.createElement('button');
          btnRemoveNote.type = 'button';
          btnRemoveNote.className = 'btn btn-secondary btn-xs btn-danger-outline';
          btnRemoveNote.textContent = 'Remove Note';
          btnRemoveNote.addEventListener('click', () => saveNoteValue('', 'Note removed.'));
          btnGroup.appendChild(btnRemoveNote);
        }

        const btnCancelNote = document.createElement('button');
        btnCancelNote.type = 'button';
        btnCancelNote.className = 'btn btn-secondary btn-xs';
        btnCancelNote.textContent = 'Cancel';
        btnCancelNote.addEventListener('click', () => {
          inlineSlot.className = 'hidden';
          inlineSlot.innerHTML = '';
        });

        btnGroup.appendChild(btnCancelNote);
        footer.appendChild(limitEl);
        footer.appendChild(btnGroup);
        inlineSlot.appendChild(textarea);
        inlineSlot.appendChild(footer);
        textarea.focus();
      });

      const btnDelete = document.createElement('button');
      btnDelete.type = 'button';
      btnDelete.className = 'btn btn-secondary btn-xs btn-danger-outline';
      btnDelete.textContent = 'Delete';
      btnDelete.addEventListener('click', async () => {
        const readRes = await readHistoryFromStorage();
        if (!readRes.success) {
          showInlineStatus(historyFeedback, 'history', 'error', readRes.error);
          return;
        }
        const remaining = readRes.records.filter((r) => r.id !== rec.id);
        const writeRes = await writeHistoryToStorage(remaining);
        if (!writeRes.success) {
          showInlineStatus(historyFeedback, 'history', 'error', writeRes.error);
          return;
        }
        if (activePreviewRecord && activePreviewRecord.id === rec.id) {
          closeHistoryPreview();
        }
        renderHistoryList(remaining);
        showInlineStatus(historyFeedback, 'history', 'success', 'Deleted saved session.');
      });

      actions.appendChild(btnView);
      actions.appendChild(btnCopy);
      actions.appendChild(btnDownload);
      actions.appendChild(btnRename);
      actions.appendChild(btnNote);
      actions.appendChild(btnDelete);
      card.appendChild(actions);

      historyList.appendChild(card);
    });
  }

  async function loadAndRenderHistory() {
    closeHistoryPreview();
    const res = await readHistoryFromStorage();
    if (!res.success) {
      renderHistoryList([]);
      showInlineStatus(historyFeedback, 'history', 'error', res.error);
      return;
    }
    renderHistoryList(res.records);
  }

  if (btnSaveFitHistory) {
    btnSaveFitHistory.addEventListener('click', async () => {
      if (!lastFitSemanticsData || typeof lastFitSemanticsData.fullText !== 'string' || lastFitSemanticsData.fullText.length === 0) {
        showInlineStatus(fitHistoryStatus, 'fit', 'error', 'No extracted text available to save.');
        return;
      }

      const text = lastFitSemanticsData.fullText;
      if (text.length > HISTORY_MAX_CHARS) {
        showInlineStatus(
          fitHistoryStatus,
          'fit',
          'error',
          `Text exceeds ${HISTORY_MAX_CHARS.toLocaleString()} character limit (${text.length.toLocaleString()} chars) and cannot be saved without truncation.`
        );
        return;
      }

      const readRes = await readHistoryFromStorage();
      if (!readRes.success) {
        showInlineStatus(fitHistoryStatus, 'fit', 'error', readRes.error);
        return;
      }

      const existing = readRes.records;
      if (existing.length > 0 && existing[0].text === text) {
        showInlineStatus(fitHistoryStatus, 'fit', 'warning', 'Already saved in history.');
        return;
      }

      if (existing.length >= HISTORY_MAX_SESSIONS) {
        showInlineStatus(
          fitHistoryStatus,
          'fit',
          'warning',
          `History limit reached (${HISTORY_MAX_SESSIONS}/${HISTORY_MAX_SESSIONS}). Delete an older session in History before saving another.`
        );
        return;
      }

      const now = new Date();
      const stats = computeTextStats(text);
      const newRecord = {
        id: `ct-hist-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
        name: '',
        note: '',
        savedAt: now.toISOString(),
        text,
        wordCount: stats.words,
        charCount: stats.charsWithSpaces
      };

      const updated = [newRecord, ...existing];
      const projectedBytes = measureSerializedBytes(updated);
      if (projectedBytes > HISTORY_MAX_TOTAL_BYTES) {
        const projectedMb = (projectedBytes / (1024 * 1024)).toFixed(2);
        const budgetMb = (HISTORY_MAX_TOTAL_BYTES / (1024 * 1024)).toFixed(1);
        showInlineStatus(
          fitHistoryStatus,
          'fit',
          'warning',
          `History storage budget exceeded (${projectedMb} MB / ${budgetMb} MB max). Delete an older session in History before saving another.`
        );
        return;
      }

      const writeRes = await writeHistoryToStorage(updated);
      if (!writeRes.success) {
        showInlineStatus(fitHistoryStatus, 'fit', 'error', writeRes.error);
        return;
      }

      updateHistoryBadge(updated.length);
      if (saveFitHistoryLabel) {
        saveFitHistoryLabel.textContent = 'Saved!';
        setTimeout(() => {
          if (saveFitHistoryLabel) saveFitHistoryLabel.textContent = 'Save to History';
        }, 1500);
      }
      showInlineStatus(fitHistoryStatus, 'fit', 'success', `Saved to history (${updated.length}/${HISTORY_MAX_SESSIONS}).`);
    });
  }

  if (btnOpenHistory) {
    btnOpenHistory.addEventListener('click', () => switchView('history'));
  }

  if (btnHistoryBack) {
    btnHistoryBack.addEventListener('click', () => switchView('fit', { skipFetch: true }));
  }

  if (btnCloseHistoryPreview) {
    btnCloseHistoryPreview.addEventListener('click', closeHistoryPreview);
  }

  if (btnPreviewCopyHistory) {
    btnPreviewCopyHistory.addEventListener('click', async () => {
      if (!activePreviewRecord) return;
      try {
        await navigator.clipboard.writeText(activePreviewRecord.text);
        showInlineStatus(historyFeedback, 'history', 'success', 'Copied saved session to clipboard.');
      } catch (err) {
        showInlineStatus(historyFeedback, 'history', 'error', 'Failed to copy saved text.');
      }
    });
  }

  if (btnPreviewDownloadHistory) {
    btnPreviewDownloadHistory.addEventListener('click', () => {
      if (!activePreviewRecord) return;
      const dlRes = exportTextAsTxt(
        activePreviewRecord.text,
        buildExportFilename(new Date(activePreviewRecord.savedAt))
      );
      if (dlRes.success) {
        showInlineStatus(historyFeedback, 'history', 'success', 'Download started.');
      } else {
        showInlineStatus(historyFeedback, 'history', 'error', dlRes.error || 'Download failed.');
      }
    });
  }

  if (btnClearAllHistory) {
    btnClearAllHistory.addEventListener('click', () => {
      if (historyClearConfirm) historyClearConfirm.classList.remove('hidden');
    });
  }

  if (btnCancelClearHistory) {
    btnCancelClearHistory.addEventListener('click', () => {
      if (historyClearConfirm) historyClearConfirm.classList.add('hidden');
    });
  }

  if (btnConfirmClearHistory) {
    btnConfirmClearHistory.addEventListener('click', async () => {
      const writeRes = await writeHistoryToStorage([]);
      if (!writeRes.success) {
        showInlineStatus(historyFeedback, 'history', 'error', writeRes.error);
        return;
      }
      if (historyClearConfirm) historyClearConfirm.classList.add('hidden');
      closeHistoryPreview();
      renderHistoryList([]);
      showInlineStatus(historyFeedback, 'history', 'success', 'All history cleared.');
    });
  }

  // P4: History Search & Date Filtering
  if (historySearchInput) {
    historySearchInput.addEventListener('input', () => {
      renderHistoryList(allHistoryRecords);
    });
  }

  if (btnHistorySearchClear) {
    btnHistorySearchClear.addEventListener('click', () => {
      if (!historySearchInput) return;
      historySearchInput.value = '';
      renderHistoryList(allHistoryRecords);
      historySearchInput.focus();
    });
  }

  if (historyDateFilter) {
    historyDateFilter.addEventListener('change', () => {
      renderHistoryList(allHistoryRecords);
    });
  }

  // P4: Export Complete History as JSON Backup
  function buildHistoryBackupFilename(now = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    return `CanvasText_History_Backup_${datePart}.json`;
  }

  if (btnExportHistoryBackup) {
    btnExportHistoryBackup.addEventListener('click', async () => {
      const readRes = await readHistoryFromStorage();
      if (!readRes.success) {
        showInlineStatus(historyFeedback, 'history', 'error', readRes.error);
        return;
      }
      if (readRes.records.length === 0) {
        showInlineStatus(historyFeedback, 'history', 'warning', 'No saved history to export.');
        return;
      }

      const payload = {
        app: 'CanvasText',
        backupVersion: HISTORY_BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        sessionCount: readRes.records.length,
        sessions: readRes.records.map((r) => ({
          id: r.id,
          name: r.name || '',
          note: r.note || '',
          savedAt: r.savedAt,
          text: r.text,
          wordCount: r.wordCount,
          charCount: r.charCount
        }))
      };

      const jsonStr = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const dlRes = exportBlobDownload(blob, buildHistoryBackupFilename());
      if (dlRes.success) {
        showInlineStatus(historyFeedback, 'history', 'success', `Exported ${readRes.records.length} session(s) to JSON backup.`);
      } else {
        showInlineStatus(historyFeedback, 'history', 'error', dlRes.error || 'Backup export failed.');
      }
    });
  }

  // P4: Import History Backup (Validate, Deduplicate, Check Limits, Confirm)
  function validateAndPrepareImport(rawJsonText, existingRecords) {
    let parsed;
    try {
      parsed = JSON.parse(rawJsonText);
    } catch (_) {
      return { success: false, error: 'Invalid backup file: malformed JSON.' };
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { success: false, error: 'Invalid backup file format.' };
    }

    if (parsed.backupVersion !== HISTORY_BACKUP_VERSION) {
      return {
        success: false,
        error: `Unsupported backup version (${String(parsed.backupVersion)}). Expected version ${HISTORY_BACKUP_VERSION}.`
      };
    }

    if (!Array.isArray(parsed.sessions)) {
      return { success: false, error: 'Invalid backup file: missing sessions array.' };
    }

    const existingIds = new Set(existingRecords.map((r) => r.id));
    const seenImportIds = new Set();
    const toImport = [];
    let skippedDuplicates = 0;

    for (let i = 0; i < parsed.sessions.length; i++) {
      const item = parsed.sessions[i];
      if (!item || typeof item !== 'object') {
        return { success: false, error: `Invalid session record at index ${i}.` };
      }
      if (typeof item.id !== 'string' || item.id.trim().length === 0) {
        return { success: false, error: `Invalid or missing session ID at index ${i}.` };
      }
      if (typeof item.text !== 'string' || item.text.length === 0) {
        return { success: false, error: `Invalid or empty text at index ${i}.` };
      }
      if (item.text.length > HISTORY_MAX_CHARS) {
        return {
          success: false,
          error: `Session "${item.id}" exceeds ${HISTORY_MAX_CHARS.toLocaleString()} character limit (${item.text.length.toLocaleString()} chars). Import aborted without changes.`
        };
      }
      if (typeof item.savedAt !== 'string' || Number.isNaN(Date.parse(item.savedAt))) {
        return { success: false, error: `Invalid savedAt timestamp at index ${i}.` };
      }
      if (item.name !== undefined && typeof item.name !== 'string') {
        return { success: false, error: `Invalid session name at index ${i}.` };
      }
      if (item.note !== undefined && typeof item.note !== 'string') {
        return { success: false, error: `Invalid session note at index ${i}.` };
      }

      const cleanName = typeof item.name === 'string' ? item.name.trim() : '';
      if (cleanName.length > HISTORY_MAX_NAME_CHARS) {
        return { success: false, error: `Session name at index ${i} exceeds ${HISTORY_MAX_NAME_CHARS} characters.` };
      }
      const cleanNote = typeof item.note === 'string' ? item.note : '';
      if (cleanNote.length > HISTORY_MAX_NOTE_CHARS) {
        return { success: false, error: `Session note at index ${i} exceeds ${HISTORY_MAX_NOTE_CHARS} characters.` };
      }

      if (existingIds.has(item.id) || seenImportIds.has(item.id)) {
        skippedDuplicates++;
        continue;
      }
      seenImportIds.add(item.id);

      const stats = computeTextStats(item.text);
      toImport.push({
        id: item.id,
        name: cleanName,
        note: cleanNote,
        savedAt: item.savedAt,
        text: item.text,
        wordCount: typeof item.wordCount === 'number' ? item.wordCount : stats.words,
        charCount: typeof item.charCount === 'number' ? item.charCount : stats.charsWithSpaces
      });
    }

    if (toImport.length === 0) {
      return {
        success: false,
        error: skippedDuplicates > 0
          ? `All ${skippedDuplicates} session(s) in this backup already exist in history.`
          : 'Backup contains no sessions to import.'
      };
    }

    if (existingRecords.length + toImport.length > HISTORY_MAX_SESSIONS) {
      return {
        success: false,
        error: `Import would exceed the ${HISTORY_MAX_SESSIONS}-session limit (${existingRecords.length} existing + ${toImport.length} new). Delete older sessions first.`
      };
    }

    const merged = [...toImport, ...existingRecords].sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
    const projectedBytes = measureSerializedBytes(merged);
    if (projectedBytes > HISTORY_MAX_TOTAL_BYTES) {
      const projectedMb = (projectedBytes / (1024 * 1024)).toFixed(2);
      const budgetMb = (HISTORY_MAX_TOTAL_BYTES / (1024 * 1024)).toFixed(1);
      return {
        success: false,
        error: `Import would exceed the ${budgetMb} MB storage budget (${projectedMb} MB). Delete older sessions first.`
      };
    }

    return {
      success: true,
      merged,
      importCount: toImport.length,
      skippedDuplicates
    };
  }

  if (btnImportHistoryBackup && historyImportFileInput) {
    btnImportHistoryBackup.addEventListener('click', () => {
      historyImportFileInput.value = '';
      historyImportFileInput.click();
    });

    historyImportFileInput.addEventListener('change', async () => {
      const file = historyImportFileInput.files && historyImportFileInput.files[0];
      if (!file) return;

      let rawText = '';
      try {
        rawText = await file.text();
      } catch (err) {
        showInlineStatus(historyFeedback, 'history', 'error', 'Failed to read selected backup file.');
        return;
      }

      const readRes = await readHistoryFromStorage();
      if (!readRes.success) {
        showInlineStatus(historyFeedback, 'history', 'error', readRes.error);
        return;
      }

      const prep = validateAndPrepareImport(rawText, readRes.records);
      if (!prep.success) {
        pendingImportState = null;
        if (historyImportConfirm) historyImportConfirm.classList.add('hidden');
        showInlineStatus(historyFeedback, 'history', 'error', prep.error, 6000);
        return;
      }

      pendingImportState = prep;
      if (historyImportConfirmText) {
        const skipNote = prep.skippedDuplicates > 0 ? ` (${prep.skippedDuplicates} duplicate ID skipped)` : '';
        historyImportConfirmText.textContent = `Import ${prep.importCount} new session(s)${skipNote}?`;
      }
      if (historyImportConfirm) historyImportConfirm.classList.remove('hidden');
    });
  }

  if (btnCancelImportHistory) {
    btnCancelImportHistory.addEventListener('click', () => {
      pendingImportState = null;
      if (historyImportConfirm) historyImportConfirm.classList.add('hidden');
    });
  }

  if (btnConfirmImportHistory) {
    btnConfirmImportHistory.addEventListener('click', async () => {
      if (!pendingImportState || !Array.isArray(pendingImportState.merged)) return;
      const toSave = pendingImportState;
      const writeRes = await writeHistoryToStorage(toSave.merged);
      if (!writeRes.success) {
        showInlineStatus(historyFeedback, 'history', 'error', writeRes.error);
        return;
      }
      pendingImportState = null;
      if (historyImportConfirm) historyImportConfirm.classList.add('hidden');
      renderHistoryList(toSave.merged);
      showInlineStatus(historyFeedback, 'history', 'success', `Imported ${toSave.importCount} session(s).`);
    });
  }

  if (btnSelectAllFit) {
    btnSelectAllFit.addEventListener('click', () => {
      if (!fitDocumentText || !lastFitSemanticsData || !lastFitSemanticsData.fullText) return;
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(fitDocumentText);
      selection.removeAllRanges();
      selection.addRange(range);
      if (selectAllFitLabel) {
        selectAllFitLabel.textContent = 'Selected';
        setTimeout(() => {
          if (selectAllFitLabel) selectAllFitLabel.textContent = 'Select All';
        }, 1200);
      }
    });
  }

  if (fitSearchInput) {
    fitSearchInput.addEventListener('input', () => {
      if (!lastFitSemanticsData) return;
      renderFitDocumentContent(lastFitSemanticsData, fitSearchInput.value);
    });

    fitSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && searchMatchElements.length > 0) {
        e.preventDefault();
        setActiveMatch(activeMatchIndex + (e.shiftKey ? -1 : 1));
        updateSearchControls(fitSearchInput.value);
      } else if (e.key === 'Escape' && fitSearchInput.value.length > 0) {
        fitSearchInput.value = '';
        renderFitDocumentContent(lastFitSemanticsData, '');
      }
    });
  }

  if (btnFitSearchPrev) {
    btnFitSearchPrev.addEventListener('click', () => {
      if (searchMatchElements.length === 0) return;
      setActiveMatch(activeMatchIndex - 1);
      updateSearchControls(fitSearchInput ? fitSearchInput.value : '');
    });
  }

  if (btnFitSearchNext) {
    btnFitSearchNext.addEventListener('click', () => {
      if (searchMatchElements.length === 0) return;
      setActiveMatch(activeMatchIndex + 1);
      updateSearchControls(fitSearchInput ? fitSearchInput.value : '');
    });
  }

  if (btnFitSearchClear) {
    btnFitSearchClear.addEventListener('click', () => {
      if (!fitSearchInput) return;
      fitSearchInput.value = '';
      renderFitDocumentContent(lastFitSemanticsData, '');
      fitSearchInput.focus();
    });
  }

  if (btnRefreshFit) {
    btnRefreshFit.addEventListener('click', () => fetchFitSemanticsData(true));
  }

  if (btnClearFit) {
    btnClearFit.addEventListener('click', async () => {
      if (!currentTab) return;
      await sendMessageToTab(currentTab.id, { action: 'CLEAR_FIT_SEMANTICS_DATA' });
      renderFitSemantics(null);
    });
  }

  // =========================================================================
  // P1: Request Canvas Detection Data
  // =========================================================================

  async function performScan(isManualScan = false) {
    if (!currentTab || isScanning) return;

    if (isRestrictedUrl(currentTab.url)) {
      showUnsupportedPage('Restricted Webpage', 'Browser extensions cannot inspect internal or protected pages.');
      return;
    }

    isScanning = true;
    setStatus('scanning', isManualScan ? 'Scanning DOM...' : 'Fetching Data...');

    const action = isManualScan ? 'SCAN_PAGE' : 'GET_CANVAS_DATA';
    const result = await sendMessageToTab(currentTab.id, { action });

    isScanning = false;

    if (result.success && result.response && result.response.success) {
      setStatus('ready', 'Active');
      renderCanvases(result.response.canvases);
    } else {
      setStatus('error', 'Error');
      console.warn('[CanvasText Popup]', result.error);
      renderCanvases([]);
    }

    // Also update capture stats
    fetchCaptureData();
  }

  /**
   * Initialize popup controller
   */
  async function initialize() {
    setStatus('scanning', 'Connecting...');

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) {
        showUnsupportedPage('No Active Tab', 'Could not locate an active browser tab.');
        return;
      }

      currentTab = tab;

      // Display URL host or path
      try {
        const parsed = new URL(tab.url);
        tabHost.textContent = parsed.hostname || parsed.protocol;
        tabHost.title = tab.url;
      } catch (_) {
        tabHost.textContent = tab.url || 'Webpage';
      }

      if (isRestrictedUrl(tab.url)) {
        showUnsupportedPage(
          'Restricted Webpage',
          'CanvasText cannot run on chrome://, edge://, or Chrome Web Store pages due to browser security restrictions.'
        );
        return;
      }

      await performScan(false);
      await fetchCaptureData();
      await fetchFitSemanticsData(false);
      await refreshHistoryBadge();
    } catch (err) {
      console.error('[CanvasText] Popup init error:', err);
      showUnsupportedPage('Initialization Error', err.message || 'Failed to initialize popup.');
    }
  }

  // P1 Event Listeners
  btnScan.addEventListener('click', () => performScan(true));
  btnRefresh.addEventListener('click', () => performScan(false));
  btnScanAgain.addEventListener('click', () => performScan(true));

  // Run initialization
  initialize();
});
