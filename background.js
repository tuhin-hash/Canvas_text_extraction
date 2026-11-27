/**
 * CanvasText – Smart Canvas Text Extractor
 * background.js
 *
 * Background Service Worker (Manifest V3):
 * - Manages extension lifecycle
 * - Coordinates content script injection for un-injected or refreshed tabs
 * - Ensures both MAIN world interceptor and ISOLATED world detector are present
 * - Updates dynamic action badges with detected canvas counts
 * - Detects and handles restricted / unsupported URLs gracefully
 */

'use strict';

// Default badge styling
const ACCENT_COLOR = '#FF6B35';

/**
 * Check whether a given URL is supported for content script injection and DOM inspection.
 */
function isSupportedUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const restrictedProtocols = ['chrome:', 'chrome-extension:', 'edge:', 'about:', 'data:', 'view-source:'];
  try {
    const parsed = new URL(url);
    if (restrictedProtocols.includes(parsed.protocol)) {
      return false;
    }
    // Chrome Web Store restriction
    if (
      parsed.hostname === 'chrome.google.com' ||
      parsed.hostname === 'chromewebstore.google.com'
    ) {
      return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Set the extension action badge for a tab.
 */
function updateTabBadge(tabId, count) {
  if (typeof chrome === 'undefined' || !chrome.action) return;

  const text = count && count > 0 ? count.toString() : '';
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: ACCENT_COLOR }).catch(() => {});
}

// Lifecycle: onInstalled
chrome.runtime.onInstalled.addListener((details) => {
  console.log('[CanvasText] Extension installed or updated:', details.reason);
  // Clear any existing badges
  if (chrome.action && chrome.action.setBadgeText) {
    chrome.action.setBadgeText({ text: '' }).catch(() => {});
  }
});

// Tab navigation / update listener
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading') {
    // Reset badge when page starts reloading
    updateTabBadge(tabId, 0);
  }
});

// Tab switch listener
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (!tab || !isSupportedUrl(tab.url)) {
      updateTabBadge(activeInfo.tabId, 0);
    }
  } catch (_) {}
});

// Runtime messages (from content scripts or popup)
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.action) return false;

  switch (message.action) {
    case 'CANVAS_COUNT_UPDATED': {
      if (sender.tab && sender.tab.id) {
        updateTabBadge(sender.tab.id, message.count);
      }
      sendResponse({ received: true });
      break;
    }

    case 'ENSURE_CONTENT_SCRIPT': {
      const tabId = message.tabId;
      let tabUrl = message.tabUrl;

      (async () => {
        if (!tabUrl && tabId) {
          try {
            const tab = await chrome.tabs.get(tabId);
            tabUrl = tab ? tab.url : '';
          } catch (_) {}
        }

        if (tabUrl && !isSupportedUrl(tabUrl)) {
          sendResponse({
            success: false,
            supported: false,
            error: 'Restricted webpage. Extensions cannot run on internal browser pages or the Chrome Web Store.'
          });
          return;
        }

        // Check if content script responds to ping; if not, inject it
        chrome.tabs.sendMessage(tabId, { action: 'PING' }, async (response) => {
          if (!chrome.runtime.lastError && response && response.success) {
            // If isolated content script is loaded but interceptor was not yet injected into MAIN world
            if (response.interceptorInjected === false) {
              try {
                await chrome.scripting.executeScript({
                  target: { tabId, allFrames: false },
                  files: ['scripts/canvas-interceptor.js'],
                  world: 'MAIN'
                });
              } catch (_) {}
            }
            sendResponse({ success: true, alreadyInjected: true, interceptorInjected: response.interceptorInjected });
            return;
          }

          // Script not responding; attempt dynamic injection (MAIN world interceptor + ISOLATED detector)
          try {
            await chrome.scripting.executeScript({
              target: { tabId, allFrames: false },
              files: ['scripts/canvas-interceptor.js'],
              world: 'MAIN'
            }).catch(() => {});

            await chrome.scripting.executeScript({
              target: { tabId, allFrames: false },
              files: ['scripts/fit-semantics-extractor.js', 'scripts/canvas-detector.js', 'content.js'],
              world: 'ISOLATED'
            });
            sendResponse({ success: true, injected: true });
          } catch (injectErr) {
            sendResponse({
              success: false,
              error: injectErr.message || 'Failed to inject content script'
            });
          }
        });
      })();

      return true; // Asynchronous sendResponse
    }

    default:
      sendResponse({ received: false });
      break;
  }

  return true;
});
