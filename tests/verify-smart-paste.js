/**
 * CanvasText – P5 WorkScribe Smart Paste Verification Suite
 * tests/verify-smart-paste.js
 *
 * Tests:
 * 1. Content-script editor detection on workscribe-sample.html (ignores aria-hidden dummy & <fit-semantics>).
 * 2. Missing editor returns "Editor not detected."
 * 3. Read-only / hidden editor returns editable=false / visible=false and rejects paste.
 * 4. Editor focus (document.activeElement === left-side editor).
 * 5. Popup Smart Paste on empty editor: copies complete Unicode/multiline text + focuses editor + shows honest "Text copied – press Ctrl+V in the editor." (NO false "Paste successful").
 * 6. Existing content protection: prompts confirmation; Cancel aborts without copying; Continue copies & focuses.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PORT = 9596;
const CDP_PORT = 9597;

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
  console.log('   CanvasText – P5 WorkScribe Smart Paste Test Suite           ');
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
    `--user-data-dir=${path.join(process.env.TEMP || 'C:\\Temp', 'ct_p5_paste_' + Date.now())}`,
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
      const d = msg.params.exceptionDetails;
      runtimeErrors.push(d.text + ': ' + (d.exception && (d.exception.description || d.exception.value) || ''));
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const msgId = id++;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });

  await send('Page.enable');
  await send('Runtime.enable');

  // PART A: Content Script Editor Detection & Focus on workscribe-sample.html
  const interceptorCode = fs.readFileSync(path.join(PROJECT_ROOT, 'scripts', 'canvas-interceptor.js'), 'utf8');
  const fitCode = fs.readFileSync(path.join(PROJECT_ROOT, 'scripts', 'fit-semantics-extractor.js'), 'utf8');
  const detectorCode = fs.readFileSync(path.join(PROJECT_ROOT, 'scripts', 'canvas-detector.js'), 'utf8');
  const contentCode = fs.readFileSync(path.join(PROJECT_ROOT, 'content.js'), 'utf8');

  await send('Page.addScriptToEvaluateOnNewDocument', { source: interceptorCode });
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/tests/workscribe-sample.html` });
  await new Promise((r) => setTimeout(r, 500));

  await send('Runtime.evaluate', {
    expression: `
      window.chrome = window.chrome || {};
      window.chrome.runtime = window.chrome.runtime || {};
      window.chrome.runtime.onMessage = { addListener: (fn) => { window.__ctListener = fn; } };
      window.chrome.runtime.sendMessage = (m, cb) => { if (cb) cb({ received: true }); return Promise.resolve({}); };
      ${fitCode}\n${detectorCode}\n${contentCode}
    `
  });
  await new Promise((r) => setTimeout(r, 300));

  const partA = await send('Runtime.evaluate', {
    expression: `(async () => {
      const callMsg = (msg) => new Promise(r => window.__ctListener(msg, {}, r));

      // 1. Detect real left-side editor (ignores aria-hidden dummy & <fit-semantics>)
      const check1 = await callMsg({ action: 'CHECK_WORKSCRIBE_EDITOR' });

      // 2. Focus editor and verify document.activeElement
      const focus1 = await callMsg({ action: 'FOCUS_WORKSCRIBE_EDITOR' });
      const activeId = document.activeElement ? document.activeElement.id : null;

      // 3. Read-only editor rejection
      const ed = document.getElementById('workscribe-editor');
      ed.readOnly = true;
      const checkReadOnly = await callMsg({ action: 'CHECK_WORKSCRIBE_EDITOR' });
      const focusReadOnly = await callMsg({ action: 'FOCUS_WORKSCRIBE_EDITOR' });
      ed.readOnly = false;

      // 4. Existing content detection
      ed.value = 'User existing draft';
      const checkExisting = await callMsg({ action: 'CHECK_WORKSCRIBE_EDITOR' });

      // 5. Missing editor detection
      const checkMissing = await callMsg({ action: 'CHECK_WORKSCRIBE_EDITOR', selector: 'textarea[aria-label="nonexistent"]' });

      return { check1, focus1, activeId, checkReadOnly, focusReadOnly, checkExisting, checkMissing };
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const a = partA.result.value;
  assert(a.check1.detected && a.check1.visible && a.check1.editable && a.check1.ariaLabel === 'start typing here...', 'Content: Real left-side editor detected');
  assert(a.focus1.success && a.focus1.focused && a.activeId === 'workscribe-editor', 'Content: Left-side editor focused (not dummy input)');
  assert(a.checkReadOnly.detected && !a.checkReadOnly.editable && !a.focusReadOnly.success, 'Content: Read-only editor rejected');
  assert(a.checkExisting.hasExistingContent && a.checkExisting.existingLength === 19, 'Content: Existing content detected');
  assert(!a.checkMissing.detected && a.checkMissing.error === 'Editor not detected.', 'Content: Missing editor reported accurately');
  console.log('Part A (Content-script editor detection, focus, readOnly, existing, missing): PASS ✓');

  // PART B: Popup Smart Paste Flow (Empty, Existing Confirmation, Unavailable, Missing, Unicode)
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__mockEditorState = { detected: true, visible: true, editable: true, hasExistingContent: false, existingLength: 0, ariaLabel: 'start typing here...' };
      window.__focusCalls = 0;
      window.__copiedText = null;
      window.__unicodeSample = {
        success: true, detected: true, elementCount: 1, blockCount: 1,
        blocks: [{ paragraphs: ['Unicode 🚀✨ Café €100', 'Paragraph two!'] }],
        fullText: 'Unicode 🚀✨ Café €100\\n\\nParagraph two!',
        totalChars: 37
      };
      window.chrome = {
        tabs: {
          query: async () => [{ id: 1, url: 'https://example.com' }],
          sendMessage: (tabId, msg, cb) => {
            if (msg.action === 'GET_CANVAS_DATA') cb({ success: true, canvases: [] });
            else if (msg.action === 'GET_CAPTURE_DATA') cb({ success: true, enabled: true, total: 0, canvasesCount: 0, records: [], health: {} });
            else if (msg.action === 'GET_FIT_SEMANTICS_DATA' || msg.action === 'SCAN_FIT_SEMANTICS') cb(window.__unicodeSample);
            else if (msg.action === 'CHECK_WORKSCRIBE_EDITOR') cb({ ...window.__mockEditorState });
            else if (msg.action === 'FOCUS_WORKSCRIBE_EDITOR') {
              if (!window.__mockEditorState.detected) cb({ success: false, focused: false, error: 'Editor not detected.' });
              else if (!window.__mockEditorState.editable || !window.__mockEditorState.visible) cb({ success: false, focused: false, error: 'Paste unavailable – editor rejected the operation.' });
              else { window.__focusCalls++; cb({ success: true, focused: true }); }
            } else cb({ success: true });
          }
        },
        runtime: { sendMessage: (m, cb) => { if (cb) cb({ success: true }); return Promise.resolve({ success: true }); } },
        storage: { local: { get: (k, cb) => cb({}), set: (o, cb) => cb() } }
      };
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (t) => { window.__copiedText = t; } }
      });
    `
  });

  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/popup/popup.html` });
  await new Promise((r) => setTimeout(r, 700));

  const partB = await send('Runtime.evaluate', {
    expression: `(async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      document.getElementById('btnViewFitSemantics').click();
      await wait(100);

      const btn = document.getElementById('btnSmartPaste');
      const statusEl = document.getElementById('fitHistoryStatus');

      // 1. Empty editor -> copies Unicode/multiline text + focuses + honest Ctrl+V prompt (no false "Paste successful")
      btn.click();
      await wait(80);
      const statusEmptyEditor = statusEl.textContent;
      const copied1 = window.__copiedText;
      const focus1 = window.__focusCalls;

      // 2. Existing content protection: Cancel aborts without copying or focusing
      window.__copiedText = null;
      window.__focusCalls = 0;
      window.__mockEditorState.hasExistingContent = true;
      window.__mockEditorState.existingLength = 42;
      btn.click();
      await wait(60);
      const confirmShown = !document.getElementById('smartPasteConfirm').classList.contains('hidden');
      document.getElementById('btnCancelSmartPaste').click();
      await wait(40);
      const copiedAfterCancel = window.__copiedText;
      const focusAfterCancel = window.__focusCalls;

      // 3. Existing content protection: Confirm proceeds
      btn.click();
      await wait(60);
      document.getElementById('btnConfirmSmartPaste').click();
      await wait(80);
      const copiedAfterConfirm = window.__copiedText;
      const focusAfterConfirm = window.__focusCalls;

      // 4. Read-only / unavailable editor
      window.__mockEditorState = { detected: true, visible: true, editable: false, hasExistingContent: false, existingLength: 0 };
      btn.click();
      await wait(60);
      const statusUnavailable = statusEl.textContent;

      // 5. Missing editor
      window.__mockEditorState = { detected: false, visible: false, editable: false, hasExistingContent: false, existingLength: 0 };
      btn.click();
      await wait(60);
      const statusMissing = statusEl.textContent;

      return {
        statusEmptyEditor,
        copiedMatchesUnicode: copied1 === window.__unicodeSample.fullText,
        focus1,
        confirmShown,
        copiedAfterCancel,
        focusAfterCancel,
        copiedAfterConfirmMatches: copiedAfterConfirm === window.__unicodeSample.fullText,
        focusAfterConfirm,
        statusUnavailable,
        statusMissing
      };
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const b = partB.result.value;
  assert(
    b.statusEmptyEditor.includes('Text copied to clipboard & editor focused') && !b.statusEmptyEditor.includes('Paste successful'),
    'Popup: Honest copy-and-focus status without false success'
  );
  assert(b.copiedMatchesUnicode && b.focus1 === 1, 'Popup: Unicode/multiline text copied and editor focused');
  assert(b.confirmShown && b.copiedAfterCancel === null && b.focusAfterCancel === 0, 'Popup: Existing content protected on Cancel');
  assert(b.copiedAfterConfirmMatches && b.focusAfterConfirm === 1, 'Popup: Copy & focus proceeded on Confirm');
  assert(b.statusUnavailable === 'Paste unavailable – editor rejected the operation.', 'Popup: Unavailable editor rejected');
  assert(b.statusMissing === 'Editor not detected.', 'Popup: Missing editor reported');
  assert(runtimeErrors.length === 0, 'Unexpected runtime errors: ' + JSON.stringify(runtimeErrors));
  console.log('Part B (Popup Smart Paste, confirmation, Unicode copy, honest status, 0 errors): PASS ✓');

  chromeProc.kill();
  server.close();

  console.log('\n===============================================================');
  console.log('   P5 WORKSCRIBE SMART PASTE: ALL TESTS PASSED SUCCESSFULLY!   ');
  console.log('===============================================================');
}

main().catch((err) => {
  console.error('P5 Test Suite Failed:', err);
  process.exit(1);
});
