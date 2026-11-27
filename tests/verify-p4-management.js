/**
 * CanvasText – P4 Smart Extraction Management Verification Suite
 * tests/verify-p4-management.js
 *
 * Tests all 18 P4 Smart Extraction Management requirements in headless Chrome CDP:
 * 1. Rename a session and verify persistence.
 * 2. Reject empty and excessively long names.
 * 3. Add, edit, and remove notes.
 * 4. Search by session name.
 * 5. Search by note.
 * 6. Search by extracted text.
 * 7. Combine search and date filters.
 * 8. Verify all date-filter options (all, today, 7d, 30d).
 * 9. Export complete history to JSON.
 * 10. Verify exported Unicode and paragraph preservation.
 * 11. Import a valid backup.
 * 12. Reject malformed JSON.
 * 13. Reject unsupported backup versions.
 * 14. Skip duplicate session IDs.
 * 15. Reject imports exceeding the 20-session limit.
 * 16. Reject imports exceeding the 7 MB storage budget.
 * 17. Verify that failed imports do not partially modify existing history.
 * 18. Confirm existing P3 sessions (without name/note) remain compatible.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PORT = 9594;
const CDP_PORT = 9595;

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
  console.log('   CanvasText – P4 Smart Extraction Management Test Suite      ');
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
    `--user-data-dir=${path.join(process.env.TEMP || 'C:\\Temp', 'ct_p4_mgmt_' + Date.now())}`,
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

  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__persistentMem = window.name ? JSON.parse(window.name) : {};
      window.__saveMem = () => { window.name = JSON.stringify(window.__persistentMem); };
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

      // Seed legacy P3 sessions (no name/note fields) spanning Today, 4 days ago, 15 days ago, 45 days ago
      if (!window.__persistentMem.canvastext_extraction_history_v1) {
        const now = Date.now();
        const day = 24 * 60 * 60 * 1000;
        window.__persistentMem.canvastext_extraction_history_v1 = [
          {
            id: 'p3-today',
            savedAt: new Date(now - 60 * 1000).toISOString(),
            text: 'Alpha Unicode 🚀✨\\n\\nParagraph two.',
            wordCount: 4,
            charCount: 33
          },
          {
            id: 'p3-4days',
            savedAt: new Date(now - 4 * day).toISOString(),
            text: 'Beta four days ago content.',
            wordCount: 5,
            charCount: 27
          },
          {
            id: 'p3-15days',
            savedAt: new Date(now - 15 * day).toISOString(),
            text: 'Gamma fifteen days ago content.',
            wordCount: 5,
            charCount: 31
          },
          {
            id: 'p3-45days',
            savedAt: new Date(now - 45 * day).toISOString(),
            text: 'Delta forty-five days ago content.',
            wordCount: 5,
            charCount: 34
          }
        ];
        window.__saveMem();
      }

      window.chrome = {
        tabs: {
          query: async () => [{ id: 1, url: 'https://example.com' }],
          sendMessage: (tabId, msg, cb) => {
            if (msg.action === 'GET_CANVAS_DATA') cb({ success: true, canvases: [] });
            else if (msg.action === 'GET_CAPTURE_DATA') cb({ success: true, enabled: true, total: 0, canvasesCount: 0, records: [], health: {} });
            else if (msg.action === 'GET_FIT_SEMANTICS_DATA' || msg.action === 'SCAN_FIT_SEMANTICS') cb({ success: true, detected: false, elementCount: 0, blockCount: 0, blocks: [], fullText: '', totalChars: 0 });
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
              const out = {};
              const arr = Array.isArray(keys) ? keys : [keys];
              for (const k of arr) out[k] = window.__persistentMem[k];
              cb(out);
            },
            set: (obj, cb) => {
              Object.assign(window.__persistentMem, obj);
              window.__saveMem();
              cb();
            }
          }
        }
      };

      window.__simulateImportFile = (jsonStr) => {
        const input = document.getElementById('historyImportFileInput');
        const fakeFile = { text: async () => jsonStr };
        Object.defineProperty(input, 'files', { configurable: true, get: () => [fakeFile] });
        input.dispatchEvent(new Event('change', { bubbles: true }));
      };
    `
  });

  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/popup/popup.html` });
  await new Promise((r) => setTimeout(r, 700));

  // PART 1: Tests 1, 2, 3, 18 (P3 compatibility, Rename + validation, Notes add/edit/remove)
  const part1 = await send('Runtime.evaluate', {
    expression: `(async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      document.getElementById('btnViewFitSemantics').click();
      await wait(80);
      document.getElementById('btnOpenHistory').click();
      await wait(100);

      // Test 18: P3 legacy sessions rendered with default names
      const cards = document.querySelectorAll('#historyList .history-card');
      const initialCount = cards.length;
      const defaultTitle = cards[0].querySelector('.history-card-title').textContent;

      // Test 2: Reject empty name and excessively long name (> 100 chars)
      cards[0].querySelectorAll('.history-card-actions button')[3].click(); // Rename
      await wait(50);
      let nameInput = cards[0].querySelector('.history-inline-input');
      nameInput.value = '   ';
      cards[0].querySelector('.history-inline-editor .btn-primary').click(); // Save
      await wait(50);
      const emptyNameErr = document.getElementById('historyFeedback').textContent;

      nameInput.value = 'A'.repeat(105);
      cards[0].querySelector('.history-inline-editor .btn-primary').click();
      await wait(50);
      const longNameErr = document.getElementById('historyFeedback').textContent;

      // Test 1: Valid Rename
      nameInput.value = 'Research Paper Alpha';
      cards[0].querySelector('.history-inline-editor .btn-primary').click();
      await wait(80);

      // Test 3: Add Note, Reject > 1000 chars, Edit Note, Remove Note
      let updatedCards = document.querySelectorAll('#historyList .history-card');
      const renamedTitle = updatedCards[0].querySelector('.history-card-title').textContent;

      // Add Note on card 1 (p3-4days)
      updatedCards[1].querySelectorAll('.history-card-actions button')[4].click(); // Add Note
      await wait(50);
      let noteArea = updatedCards[1].querySelector('.history-note-textarea');
      noteArea.value = 'N'.repeat(1005);
      updatedCards[1].querySelector('.history-inline-editor .btn-primary').click();
      await wait(50);
      const longNoteErr = document.getElementById('historyFeedback').textContent;

      noteArea.value = 'Important follow-up note 🚀';
      updatedCards[1].querySelector('.history-inline-editor .btn-primary').click();
      await wait(80);

      updatedCards = document.querySelectorAll('#historyList .history-card');
      const hasNoteBadge = Boolean(updatedCards[1].querySelector('.history-note-badge'));
      const notePreviewText = updatedCards[1].querySelector('.history-card-note')?.textContent || '';

      // Edit Note -> Remove Note on card 2 (p3-15days: add then remove)
      updatedCards[2].querySelectorAll('.history-card-actions button')[4].click();
      await wait(50);
      updatedCards[2].querySelector('.history-note-textarea').value = 'Temp note';
      updatedCards[2].querySelector('.history-inline-editor .btn-primary').click();
      await wait(80);
      updatedCards = document.querySelectorAll('#historyList .history-card');
      updatedCards[2].querySelectorAll('.history-card-actions button')[4].click(); // Edit Note
      await wait(50);
      updatedCards[2].querySelector('.history-inline-editor .btn-danger-outline').click(); // Remove Note
      await wait(80);
      updatedCards = document.querySelectorAll('#historyList .history-card');
      const removedNoteBadgeExists = Boolean(updatedCards[2].querySelector('.history-note-badge'));

      return {
        initialCount,
        defaultTitleValid: defaultTitle.startsWith('Extraction –'),
        emptyNameErr,
        longNameErr,
        renamedTitle,
        longNoteErr,
        hasNoteBadge,
        notePreviewText,
        removedNoteBadgeExists
      };
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const r1 = part1.result.value;
  assert(r1.initialCount === 4 && r1.defaultTitleValid, 'Test 18: P3 sessions compatible with default names');
  assert(r1.emptyNameErr.includes('cannot be empty'), 'Test 2a: Empty name rejected');
  assert(r1.longNameErr.includes('100 characters'), 'Test 2b: Long name rejected');
  assert(r1.renamedTitle === 'Research Paper Alpha', 'Test 1a: Session renamed');
  assert(r1.longNoteErr.includes('1,000 characters'), 'Test 3a: Oversized note rejected');
  assert(r1.hasNoteBadge && r1.notePreviewText.includes('Important follow-up note 🚀'), 'Test 3b: Note added & badge shown');
  assert(!r1.removedNoteBadgeExists, 'Test 3c: Note removed cleanly');
  console.log('Tests 1 (rename), 2 (validation), 3 (notes), 18 (P3 compat): PASS ✓');

  // Reload popup to verify persistence of Rename and Note (Test 1b) + run Tests 4, 5, 6, 7, 8, 9, 10
  await send('Page.reload');
  await new Promise((r) => setTimeout(r, 700));

  const part2 = await send('Runtime.evaluate', {
    expression: `(async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      document.getElementById('btnViewFitSemantics').click();
      await wait(80);
      document.getElementById('btnOpenHistory').click();
      await wait(100);

      const persistedTitle = document.querySelectorAll('#historyList .history-card')[0].querySelector('.history-card-title').textContent;
      const searchInput = document.getElementById('historySearchInput');
      const dateSelect = document.getElementById('historyDateFilter');

      // Test 4: Search by session name ("research paper")
      searchInput.value = 'research paper';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(40);
      const searchByNameCount = document.querySelectorAll('#historyList .history-card').length;

      // Test 5: Search by note ("follow-up")
      searchInput.value = 'follow-up';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(40);
      const searchByNoteCount = document.querySelectorAll('#historyList .history-card').length;

      // Test 6: Search by extracted text ("forty-five")
      searchInput.value = 'forty-five';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(40);
      const searchByTextCount = document.querySelectorAll('#historyList .history-card').length;

      // Clear search
      document.getElementById('btnHistorySearchClear').click();
      await wait(40);

      // Test 8: All date-filter options
      dateSelect.value = 'today';
      dateSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(30);
      const todayCount = document.querySelectorAll('#historyList .history-card').length;

      dateSelect.value = '7d';
      dateSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(30);
      const d7Count = document.querySelectorAll('#historyList .history-card').length;

      dateSelect.value = '30d';
      dateSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(30);
      const d30Count = document.querySelectorAll('#historyList .history-card').length;

      dateSelect.value = 'all';
      dateSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(30);
      const allCount = document.querySelectorAll('#historyList .history-card').length;

      // Test 7: Combine search + date filter ("content" + Last 7 days -> only p3-4days matches, not p3-15days/p3-45days)
      dateSelect.value = '7d';
      dateSelect.dispatchEvent(new Event('change', { bubbles: true }));
      searchInput.value = 'content';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(40);
      const combinedCount = document.querySelectorAll('#historyList .history-card').length;
      const filterCountLabel = document.getElementById('historyFilterCount').textContent;

      // Reset filters
      dateSelect.value = 'all';
      dateSelect.dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('btnHistorySearchClear').click();
      await wait(40);

      // Test 9 & 10: Export complete history to JSON & verify Unicode/paragraphs
      document.getElementById('btnExportHistoryBackup').click();
      await wait(80);
      const dl = window.__downloads[0];
      const exportedJson = await window.__blobMap.get(dl.href).text();
      const exportedObj = JSON.parse(exportedJson);

      return {
        persistedTitle,
        searchByNameCount,
        searchByNoteCount,
        searchByTextCount,
        todayCount,
        d7Count,
        d30Count,
        allCount,
        combinedCount,
        filterCountLabel,
        exportFilename: dl.download,
        exportFilenameValid: /^CanvasText_History_Backup_\\d{4}-\\d{2}-\\d{2}\\.json$/.test(dl.download),
        exportVersion: exportedObj.backupVersion,
        exportCount: exportedObj.sessions.length,
        exportHasUnicodeAndParas: exportedObj.sessions[0].text === 'Alpha Unicode 🚀✨\\n\\nParagraph two.',
        exportHasNameAndNote: exportedObj.sessions[0].name === 'Research Paper Alpha' && exportedObj.sessions[1].note === 'Important follow-up note 🚀',
        exportedJson
      };
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const r2 = part2.result.value;
  assert(r2.persistedTitle === 'Research Paper Alpha', 'Test 1b: Rename persisted after reload');
  assert(r2.searchByNameCount === 1, 'Test 4: Search by session name');
  assert(r2.searchByNoteCount === 1, 'Test 5: Search by note');
  assert(r2.searchByTextCount === 1, 'Test 6: Search by extracted text');
  assert(r2.todayCount === 1 && r2.d7Count === 2 && r2.d30Count === 3 && r2.allCount === 4, 'Test 8: Date filters accurate');
  assert(r2.combinedCount === 1 && r2.filterCountLabel === '1 of 4 shown', 'Test 7: Combined search + date filter');
  assert(r2.exportFilenameValid && r2.exportVersion === 1 && r2.exportCount === 4, 'Test 9: Export JSON valid');
  assert(r2.exportHasUnicodeAndParas && r2.exportHasNameAndNote, 'Test 10: Export preserved Unicode, emojis, paragraphs, names, notes');
  console.log('Tests 1b (persist), 4-8 (search & date filters), 9-10 (JSON export): PASS ✓');

  // PART 3: Tests 11, 12, 13, 14, 15, 16, 17 (Import validation, dedupe, limits, no partial import)
  const part3 = await send('Runtime.evaluate', {
    expression: `(async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      const beforeCount = window.__persistentMem.canvastext_extraction_history_v1.length;

      // Test 12: Reject malformed JSON
      window.__simulateImportFile('{ bad json !!!');
      await wait(60);
      const malformedErr = document.getElementById('historyFeedback').textContent;
      const countAfterMalformed = window.__persistentMem.canvastext_extraction_history_v1.length;

      // Test 13: Reject unsupported backup version
      window.__simulateImportFile(JSON.stringify({ backupVersion: 99, sessions: [] }));
      await wait(60);
      const versionErr = document.getElementById('historyFeedback').textContent;

      // Test 15 & 17: Reject import exceeding 20-session limit (existing 4 + 17 new = 21) -> zero partial modification!
      const seventeenNew = [];
      for (let i = 0; i < 17; i++) {
        seventeenNew.push({ id: 'imp-limit-' + i, savedAt: new Date().toISOString(), text: 'New ' + i });
      }
      window.__simulateImportFile(JSON.stringify({ backupVersion: 1, sessions: seventeenNew }));
      await wait(60);
      const limitErr = document.getElementById('historyFeedback').textContent;
      const countAfterLimit = window.__persistentMem.canvastext_extraction_history_v1.length;

      // Test 16 & 17: Reject import exceeding 7 MB budget (16 sessions * 480 KB emoji each > 7.34 MB, while 4 + 16 = 20 <= 20-session limit) -> zero partial modification!
      const emojiText = '🚀'.repeat(120000); // 240,000 chars (< 250k), ~480 KB UTF-8
      const sixteenLarge = [];
      for (let i = 0; i < 16; i++) {
        sixteenLarge.push({ id: 'imp-big-' + i, savedAt: new Date().toISOString(), text: i + emojiText.slice(0, 239990) });
      }
      window.__simulateImportFile(JSON.stringify({ backupVersion: 1, sessions: sixteenLarge }));
      await wait(80);
      const budgetErr = document.getElementById('historyFeedback').textContent;
      const countAfterBudget = window.__persistentMem.canvastext_extraction_history_v1.length;

      // Test 11 & 14: Valid import with 1 duplicate ID ('p3-today') + 1 new session ('imp-valid-1')
      const validBackup = {
        backupVersion: 1,
        sessions: [
          { id: 'p3-today', name: 'SHOULD BE SKIPPED', savedAt: new Date().toISOString(), text: 'Duplicate overwrite attempt' },
          { id: 'imp-valid-1', name: 'Imported Session ✨', note: 'Imported note', savedAt: new Date().toISOString(), text: 'Imported Unicode 🚀\\n\\nLine 2' }
        ]
      };
      window.__simulateImportFile(JSON.stringify(validBackup));
      await wait(60);
      const confirmVisible = !document.getElementById('historyImportConfirm').classList.contains('hidden');
      const confirmText = document.getElementById('historyImportConfirmText').textContent;
      document.getElementById('btnConfirmImportHistory').click();
      await wait(80);

      const finalMem = window.__persistentMem.canvastext_extraction_history_v1;
      const importedRec = finalMem.find(r => r.id === 'imp-valid-1');
      const existingRec = finalMem.find(r => r.id === 'p3-today');

      return {
        beforeCount,
        malformedErr,
        countAfterMalformed,
        versionErr,
        limitErr,
        countAfterLimit,
        budgetErr,
        countAfterBudget,
        confirmVisible,
        confirmText,
        finalCount: finalMem.length,
        importedOk: Boolean(importedRec && importedRec.name === 'Imported Session ✨' && importedRec.note === 'Imported note'),
        duplicateSkipped: Boolean(existingRec && existingRec.name === 'Research Paper Alpha')
      };
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const r3 = part3.result.value;
  assert(r3.malformedErr.includes('malformed JSON') && r3.countAfterMalformed === r3.beforeCount, 'Test 12/17: Malformed JSON rejected without modifying history');
  assert(r3.versionErr.includes('Unsupported backup version'), 'Test 13: Unsupported version rejected');
  assert(r3.limitErr.includes('20-session limit') && r3.countAfterLimit === r3.beforeCount, 'Test 15/17: 20-session limit rejected without partial import');
  assert(r3.budgetErr.includes('7.0 MB storage budget') && r3.countAfterBudget === r3.beforeCount, 'Test 16/17: 7 MB budget rejected without partial import');
  assert(r3.confirmVisible && r3.confirmText.includes('1 new session') && r3.confirmText.includes('1 duplicate ID skipped'), 'Test 11/14a: Import confirmation preview accurate');
  assert(r3.finalCount === 5 && r3.importedOk && r3.duplicateSkipped, 'Test 11/14b: Valid record imported and duplicate ID skipped');
  console.log('Tests 11-17 (Import validation, dedupe, limits, no partial import): PASS ✓');

  assert(runtimeErrors.length === 0, 'Unexpected runtime errors: ' + JSON.stringify(runtimeErrors));
  console.log('Runtime Console Errors: 0 ✓');

  chromeProc.kill();
  server.close();

  console.log('\n===============================================================');
  console.log('   P4 SMART EXTRACTION MANAGEMENT: ALL 18 TESTS PASSED!        ');
  console.log('===============================================================');
}

main().catch((err) => {
  console.error('P4 Test Suite Failed:', err);
  process.exit(1);
});
