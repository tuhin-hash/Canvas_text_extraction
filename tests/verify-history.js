/**
 * CanvasText – P3 Extraction History Verification Suite
 * tests/verify-history.js
 *
 * Tests all 14 P3 Extraction History requirements in headless Chrome CDP:
 * 1. Extracting text does not automatically save it.
 * 2. Clicking Save to History saves the exact extracted text (and blocks duplicate click).
 * 3. Saved history persists after reopening the popup.
 * 4. History records appear newest first.
 * 5. Viewing a saved record displays the exact complete text.
 * 6. Viewing history does not modify the active extraction.
 * 7. Copying a historical record copies its complete text.
 * 8. Downloading a historical record preserves paragraphs, Unicode, and emojis.
 * 9. Deleting one record leaves other records intact.
 * 10. Clear All History removes all records only after confirmation.
 * 11. Empty history displays the correct empty state.
 * 12. The 20-session limit works correctly.
 * 13. Oversized text (> 250,000 chars) is rejected without truncation.
 * 14. Storage errors are handled gracefully.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PORT = 9590;
const CDP_PORT = 9591;

const server = http.createServer((req, res) => {
  const rel = req.url.split('?')[0].replace(/^\//, '');
  const filePath = path.join(PROJECT_ROOT, rel);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    const ct = ext === '.html' ? 'text/html' :
               ext === '.js' ? 'application/javascript' :
               ext === '.css' ? 'text/css' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': ct });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

function assert(cond, msg) {
  if (!cond) throw new Error('Assertion failed: ' + msg);
}

async function main() {
  console.log('===============================================================');
  console.log('   CanvasText – P3 Extraction History Test Suite               ');
  console.log('===============================================================\n');

  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

  const chromePaths = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ];
  const chromePath = chromePaths.find((p) => fs.existsSync(p));
  if (!chromePath) throw new Error('Chrome binary not found');

  const chromeProc = spawn(chromePath, [
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${path.join(process.env.TEMP || 'C:\\Temp', 'ct_p3_hist_' + Date.now())}`,
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    'about:blank'
  ]);

  let pageWs = null;
  for (let i = 0; i < 20; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
      const page = targets.find((t) => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) {
        pageWs = page.webSocketDebuggerUrl;
        break;
      }
    } catch (_) {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  if (!pageWs) throw new Error('Failed to connect to Chrome CDP');

  const ws = new WebSocket(pageWs);
  await new Promise((r) => (ws.onopen = r));

  let id = 1;
  const pending = new Map();
  const runtimeErrors = [];
  ws.onmessage = (evt) => {
    const msg = JSON.parse(evt.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(msg.error);
      else resolve(msg.result);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      runtimeErrors.push(msg.params.exceptionDetails.text);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const msgId = id++;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });

  await send('Page.enable');
  await send('Runtime.enable');

  // Shared persistent storage across popup reloads (stored in Node and bridged via Runtime)
  let hostStorage = {};
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__persistentMem = window.name ? JSON.parse(window.name) : {};
      window.__saveMem = () => { window.name = JSON.stringify(window.__persistentMem); };
      window.__forceStorageError = null;
      window.__downloads = [];
      window.__blobMap = new Map();

      const origCreateObjectURL = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        const u = origCreateObjectURL(blob);
        window.__blobMap.set(u, blob);
        return u;
      };
      const origCreateElement = document.createElement.bind(document);
      document.createElement = function(tag) {
        const el = origCreateElement(tag);
        if (String(tag).toLowerCase() === 'a') {
          el.click = function() {
            window.__downloads.push({ href: el.href, download: el.download });
          };
        }
        return el;
      };

      window.__mockSamples = {
        docA: {
          success: true, detected: true, elementCount: 1, blockCount: 1,
          blocks: [{ paragraphs: ['Doc A 🚀✨ Café €100', 'Paragraph two!'] }],
          fullText: 'Doc A 🚀✨ Café €100\\n\\nParagraph two!',
          totalChars: 35
        },
        docB: {
          success: true, detected: true, elementCount: 1, blockCount: 1,
          blocks: [{ paragraphs: ['Doc B — newer extraction'] }],
          fullText: 'Doc B — newer extraction',
          totalChars: 24
        },
        oversized: {
          success: true, detected: true, elementCount: 1, blockCount: 1,
          blocks: [{ paragraphs: ['X'.repeat(250005)] }],
          fullText: 'X'.repeat(250005),
          totalChars: 250005
        }
      };
      window.__activeKey = window.__persistentMem.__activeKey || 'docA';

      window.chrome = {
        tabs: {
          query: async () => [{ id: 1, url: 'https://example.com' }],
          sendMessage: (tabId, msg, cb) => {
            if (msg.action === 'GET_CANVAS_DATA') cb({ success: true, canvases: [] });
            else if (msg.action === 'GET_CAPTURE_DATA') cb({ success: true, enabled: true, total: 0, canvasesCount: 0, records: [], health: {} });
            else if (msg.action === 'GET_FIT_SEMANTICS_DATA' || msg.action === 'SCAN_FIT_SEMANTICS') cb(window.__mockSamples[window.__activeKey]);
            else if (msg.action === 'CLEAR_FIT_SEMANTICS_DATA') cb({ success: true, cleared: true });
            else cb({ success: true });
          }
        },
        runtime: {
          lastError: null,
          sendMessage: (m, cb) => { if (cb) cb({ success: true }); return Promise.resolve({ success: true }); }
        },
        storage: {
          local: {
            get: (keys, cb) => {
              if (window.__forceStorageError) {
                window.chrome.runtime.lastError = { message: window.__forceStorageError };
                cb({});
                window.chrome.runtime.lastError = null;
                return;
              }
              const out = {};
              const arr = Array.isArray(keys) ? keys : [keys];
              for (const k of arr) out[k] = window.__persistentMem[k];
              cb(out);
            },
            set: (obj, cb) => {
              if (window.__forceStorageError) {
                window.chrome.runtime.lastError = { message: window.__forceStorageError };
                cb();
                window.chrome.runtime.lastError = null;
                return;
              }
              Object.assign(window.__persistentMem, obj);
              window.__saveMem();
              cb();
            }
          }
        }
      };
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (t) => { window.__copiedText = t; } }
      });
    `
  });

  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/popup/popup.html` });
  await new Promise((r) => setTimeout(r, 700));

  // PART 1: Tests 1, 2, 4 (initial), 13, 14
  const part1 = await send('Runtime.evaluate', {
    expression: `(async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      document.getElementById('btnViewFitSemantics').click();
      await wait(120);

      // Test 1: Extracting text does NOT automatically save it
      const autoSavedCount = (window.__persistentMem.canvastext_extraction_history_v1 || []).length;

      // Test 2: Explicit Save to History saves exact extracted text (and no URL!)
      document.getElementById('btnSaveFitHistory').click();
      await wait(80);
      const afterSave1 = window.__persistentMem.canvastext_extraction_history_v1 || [];
      const status1 = document.getElementById('fitHistoryStatus').textContent;

      // Duplicate accidental click check
      document.getElementById('btnSaveFitHistory').click();
      await wait(80);
      const afterDupClick = window.__persistentMem.canvastext_extraction_history_v1 || [];
      const dupStatus = document.getElementById('fitHistoryStatus').textContent;

      // Refresh to Doc B and save (tests newest-first ordering)
      window.__activeKey = 'docB';
      document.getElementById('btnRefreshFit').click();
      await wait(100);
      document.getElementById('btnSaveFitHistory').click();
      await wait(80);
      const afterSave2 = window.__persistentMem.canvastext_extraction_history_v1 || [];

      // Test 13: Oversized text (> 250,000 chars) rejected without truncation
      window.__activeKey = 'oversized';
      document.getElementById('btnRefreshFit').click();
      await wait(100);
      document.getElementById('btnSaveFitHistory').click();
      await wait(80);
      const afterOversized = window.__persistentMem.canvastext_extraction_history_v1 || [];
      const oversizedMsg = document.getElementById('fitHistoryStatus').textContent;

      // Test 14: Storage error handled gracefully
      window.__activeKey = 'docA';
      document.getElementById('btnRefreshFit').click();
      await wait(100);
      window.__forceStorageError = 'Quota exceeded simulated error';
      document.getElementById('btnSaveFitHistory').click();
      await wait(80);
      const storageErrMsg = document.getElementById('fitHistoryStatus').textContent;
      window.__forceStorageError = null;

      window.__persistentMem.__activeKey = 'docB';
      window.__saveMem();

      return {
        autoSavedCount,
        afterSave1Len: afterSave1.length,
        savedExactText: afterSave1[0]?.text === window.__mockSamples.docA.fullText,
        hasUrlField: afterSave1[0] ? ('url' in afterSave1[0] || 'pageUrl' in afterSave1[0]) : true,
        status1,
        afterDupLen: afterDupClick.length,
        dupStatus,
        afterSave2Len: afterSave2.length,
        newestFirstIsDocB: afterSave2[0]?.text === window.__mockSamples.docB.fullText,
        afterOversizedLen: afterOversized.length,
        oversizedMsg,
        storageErrMsg
      };
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const r1 = part1.result.value;
  assert(r1.autoSavedCount === 0, 'Test 1: Extraction must not auto-save');
  assert(r1.afterSave1Len === 1 && r1.savedExactText && !r1.hasUrlField, 'Test 2: Save exact text without URL');
  assert(r1.afterDupLen === 1 && r1.dupStatus.includes('Already saved'), 'Test 2b: Duplicate click prevented');
  assert(r1.afterSave2Len === 2 && r1.newestFirstIsDocB, 'Test 4: Newest first order');
  assert(r1.afterOversizedLen === 2 && r1.oversizedMsg.includes('250,000'), 'Test 13: Oversized rejected without truncation');
  assert(r1.storageErrMsg.includes('Quota exceeded'), 'Test 14: Storage error handled gracefully');
  console.log('Tests 1, 2, 4, 13, 14: PASS ✓');

  // PART 2: Reopen popup (reload) -> Tests 3, 5, 6, 7, 8, 9, 10, 11
  await send('Page.reload');
  await new Promise((r) => setTimeout(r, 700));

  const part2 = await send('Runtime.evaluate', {
    expression: `(async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      document.getElementById('btnViewFitSemantics').click();
      await wait(100);
      const activeTextBefore = document.getElementById('fitDocumentText').textContent;

      // Test 3: History badge persisted across popup reopen
      const badgeAfterReload = document.getElementById('historyCountBadge').textContent;

      // Open History view
      document.getElementById('btnOpenHistory').click();
      await wait(100);
      const cards = document.querySelectorAll('#historyList .history-card');
      const cardCount = cards.length;
      const firstCardPreview = cards[0]?.querySelector('.history-card-preview')?.textContent || '';

      // Test 5: View second record (Doc A with emojis/Unicode)
      const secondViewBtn = cards[1].querySelectorAll('button')[0];
      secondViewBtn.click();
      await wait(60);
      const previewVisible = !document.getElementById('historyPreviewPanel').classList.contains('hidden');
      const previewFullText = document.getElementById('historyPreviewText').textContent;

      // Test 7: Copy from history record (Doc A)
      const secondCopyBtn = cards[1].querySelectorAll('button')[1];
      secondCopyBtn.click();
      await wait(60);
      const copiedHistText = window.__copiedText;

      // Test 8: Download from history record (Doc A with emojis/Unicode/paragraphs)
      const secondDownloadBtn = cards[1].querySelectorAll('button')[2];
      secondDownloadBtn.click();
      await wait(60);
      const dl = window.__downloads[0];
      const dlText = await window.__blobMap.get(dl.href).text();

      // Test 6: Back to Fit Semantics -> active extraction unchanged
      document.getElementById('btnHistoryBack').click();
      await wait(60);
      const activeTextAfter = document.getElementById('fitDocumentText').textContent;

      // Test 9: Delete one record (delete Doc B, leaving Doc A)
      document.getElementById('btnOpenHistory').click();
      await wait(80);
      const cardsNow = document.querySelectorAll('#historyList .history-card');
      Array.from(cardsNow[0].querySelectorAll('button')).find(b => b.textContent === 'Delete').click(); // Delete first (Doc B)
      await wait(80);
      const remainingCards = document.querySelectorAll('#historyList .history-card').length;
      const remainingPreview = document.querySelector('#historyList .history-card-preview')?.textContent || '';

      // Test 10: Clear All History requires confirmation
      document.getElementById('btnClearAllHistory').click();
      await wait(50);
      const confirmBarVisible = !document.getElementById('historyClearConfirm').classList.contains('hidden');
      document.getElementById('btnCancelClearHistory').click();
      await wait(50);
      const countAfterCancel = document.querySelectorAll('#historyList .history-card').length;

      document.getElementById('btnClearAllHistory').click();
      await wait(50);
      document.getElementById('btnConfirmClearHistory').click();
      await wait(80);
      const countAfterConfirm = document.querySelectorAll('#historyList .history-card').length;
      const emptyStateVisible = !document.getElementById('emptyHistoryState').classList.contains('hidden');

      return {
        badgeAfterReload,
        cardCount,
        firstCardIsDocB: firstCardPreview.includes('Doc B'),
        previewVisible,
        previewExactMatch: previewFullText === window.__mockSamples.docA.fullText,
        copiedExactMatch: copiedHistText === window.__mockSamples.docA.fullText,
        dlExactMatch: dlText === window.__mockSamples.docA.fullText,
        activeUnchanged: activeTextBefore === activeTextAfter && activeTextAfter.includes('Doc B'),
        remainingCards,
        remainingIsDocA: remainingPreview.includes('Doc A'),
        confirmBarVisible,
        countAfterCancel,
        countAfterConfirm,
        emptyStateVisible
      };
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const r2 = part2.result.value;
  assert(r2.badgeAfterReload === '2' && r2.cardCount === 2, 'Test 3: History persisted after reopen');
  assert(r2.firstCardIsDocB, 'Test 4b: Newest first on reopen');
  assert(r2.previewVisible && r2.previewExactMatch, 'Test 5: View shows exact complete text');
  assert(r2.activeUnchanged, 'Test 6: Viewing history did not alter active extraction');
  assert(r2.copiedExactMatch, 'Test 7: Copy historical record copied complete text');
  assert(r2.dlExactMatch, 'Test 8: Download historical record preserved paragraphs, Unicode, emojis');
  assert(r2.remainingCards === 1 && r2.remainingIsDocA, 'Test 9: Deleting one record left others intact');
  assert(r2.confirmBarVisible && r2.countAfterCancel === 1 && r2.countAfterConfirm === 0, 'Test 10: Clear All required confirmation');
  assert(r2.emptyStateVisible, 'Test 11: Empty history state displayed');
  console.log('Tests 3, 5, 6, 7, 8, 9, 10, 11: PASS ✓');

  // PART 3: Test 12 — 20-session limit
  const part3 = await send('Runtime.evaluate', {
    expression: `(async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      const seed = [];
      for (let i = 0; i < 20; i++) {
        seed.push({
          id: 'seed-' + i,
          savedAt: new Date(Date.now() - i * 1000).toISOString(),
          text: 'Seeded session ' + i,
          wordCount: 3,
          charCount: 16
        });
      }
      window.__persistentMem.canvastext_extraction_history_v1 = seed;
      window.__saveMem();

      document.getElementById('btnHistoryBack').click();
      await wait(60);
      document.getElementById('btnSaveFitHistory').click();
      await wait(80);
      const countAfter21 = window.__persistentMem.canvastext_extraction_history_v1.length;
      const limitMsg = document.getElementById('fitHistoryStatus').textContent;
      return { countAfter21, limitMsg };
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const r3 = part3.result.value;
  assert(r3.countAfter21 === 20 && r3.limitMsg.includes('20/20'), 'Test 12: 20-session limit enforced without silent deletion');
  console.log('Test 12 (20-session limit): PASS ✓');

  // PART 4: Test 15 — 7 MB Total Serialized Storage Budget with Large Unicode & Emoji-Heavy Text
  const part4 = await send('Runtime.evaluate', {
    expression: `(async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      // 15 sessions (< 20 limit) each with 120,000 emojis (240,000 UTF-16 chars < 250,000 limit, ~480,000 UTF-8 bytes each => ~7.2 MB)
      // First seed 14 sessions (~6.72 MB), then attempt to save a 15th (~480 KB) which pushes total > 7 MB!
      const emojiChunk = '🚀'.repeat(120000); // 240,000 JS string length, 480,000 UTF-8 bytes
      const seedEmoji = [];
      for (let i = 0; i < 14; i++) {
        seedEmoji.push({
          id: 'emoji-seed-' + i,
          savedAt: new Date(Date.now() - (i + 1) * 1000).toISOString(),
          text: String(i) + emojiChunk.slice(0, 239990),
          wordCount: 1,
          charCount: 239991
        });
      }
      window.__persistentMem.canvastext_extraction_history_v1 = seedEmoji;
      window.__saveMem();

      window.__mockSamples.largeEmoji = {
        success: true, detected: true, elementCount: 1, blockCount: 1,
        blocks: [{ paragraphs: ['NEW_EMOJI_DOC_' + '✨'.repeat(240000)] }],
        fullText: 'NEW_EMOJI_DOC_' + '✨'.repeat(240000),
        totalChars: 240014
      };
      window.__activeKey = 'largeEmoji';
      document.getElementById('btnRefreshFit').click();
      await wait(120);

      document.getElementById('btnSaveFitHistory').click();
      await wait(120);

      const countAfterBudgetReject = window.__persistentMem.canvastext_extraction_history_v1.length;
      const budgetMsg = document.getElementById('fitHistoryStatus').textContent;
      return { countAfterBudgetReject, budgetMsg };
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const r4 = part4.result.value;
  assert(
    r4.countAfterBudgetReject === 14 && r4.budgetMsg.includes('budget exceeded') && r4.budgetMsg.includes('7.0 MB'),
    'Test 15: 7 MB serialized budget enforced for large Unicode/emoji text without truncation or deletion'
  );
  console.log('Test 15 (7 MB Unicode/emoji storage budget): PASS ✓');

  assert(runtimeErrors.length === 0, 'Unexpected runtime errors: ' + JSON.stringify(runtimeErrors));
  console.log('Runtime Console Errors: 0 ✓');

  chromeProc.kill();
  server.close();

  console.log('\n===============================================================');
  console.log('   P3 EXTRACTION HISTORY: ALL 15 TESTS PASSED SUCCESSFULLY!    ');
  console.log('===============================================================');
}

main().catch((err) => {
  console.error('P3 Test Suite Failed:', err);
  process.exit(1);
});
