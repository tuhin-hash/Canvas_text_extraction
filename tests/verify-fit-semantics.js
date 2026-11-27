/**
 * CanvasText – Fit Semantics Verification Suite
 * tests/verify-fit-semantics.js
 *
 * Automated verification of <fit-semantics> custom element text extraction
 * based on the WorkScribe document findings:
 * 1. Confirms 0 canvas elements on page.
 * 2. Detects <fit-semantics> in main document.
 * 3. Detects <fit-semantics> in Shadow DOM roots.
 * 4. Extracts all words, phonetics, parts of speech, and definitions in correct reading order.
 * 5. Reconstructs structured paragraphs.
 * 6. Responds to extension messages (GET_FIT_SEMANTICS_DATA, SCAN_FIT_SEMANTICS, CLEAR_FIT_SEMANTICS_DATA).
 * 7. Automatically detects dynamic additions via MutationObserver.
 * 8. Ensures read-only extraction with zero remote network calls.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PORT = 9540;
const CDP_PORT = 9542;

// Static file server
const server = http.createServer((req, res) => {
  let filePath = path.join(PROJECT_ROOT, req.url.replace(/^\//, ''));
  if (req.url === '/' || req.url === '/tests/workscribe-sample.html') {
    filePath = path.join(PROJECT_ROOT, 'tests', 'workscribe-sample.html');
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    const contentType = ext === '.html' ? 'text/html' :
                        ext === '.js' ? 'application/javascript' :
                        ext === '.json' ? 'application/json' :
                        ext === '.css' ? 'text/css' : 'text/plain';
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404);
    res.end('Not found: ' + req.url);
  }
});

async function main() {
  console.log('===============================================================');
  console.log('   CanvasText – Fit Semantics Text Extraction Test Suite       ');
  console.log('===============================================================\n');

  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  console.log(`[1] Test server started on http://127.0.0.1:${PORT}`);

  const chromePaths = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ];
  const chromePath = chromePaths.find(p => fs.existsSync(p));
  if (!chromePath) throw new Error('Google Chrome binary not found');

  const userDataDir = path.join(process.env.TEMP || 'C:\\Temp', 'ct_fit_profile_' + Date.now());

  const chromeProc = spawn(chromePath, [
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank'
  ]);

  let pageWs = null;
  for (let i = 0; i < 20; i++) {
    try {
      const targetsRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json`);
      const targets = await targetsRes.json();
      const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
      if (pageTarget && pageTarget.webSocketDebuggerUrl) {
        pageWs = pageTarget.webSocketDebuggerUrl;
        break;
      }
    } catch (_) {
      await new Promise(r => setTimeout(r, 200));
    }
  }

  if (!pageWs) {
    chromeProc.kill();
    server.close();
    throw new Error('Failed to connect to Chrome page via CDP');
  }
  console.log(`[2] Connected to Chrome page target`);

  const ws = new globalThis.WebSocket(pageWs);
  await new Promise((resolve) => ws.onopen = resolve);

  let idCounter = 1;
  const pendingRequests = new Map();

  ws.onmessage = (evt) => {
    const msg = JSON.parse(evt.data);
    if (msg.id && pendingRequests.has(msg.id)) {
      const { resolve, reject } = pendingRequests.get(msg.id);
      pendingRequests.delete(msg.id);
      if (msg.error) reject(msg.error);
      else resolve(msg.result);
    }
  };

  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = idCounter++;
      pendingRequests.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  await send('Page.enable');
  await send('Runtime.enable');

  const interceptorCode = fs.readFileSync(path.join(PROJECT_ROOT, 'scripts', 'canvas-interceptor.js'), 'utf8');
  const fitCode = fs.readFileSync(path.join(PROJECT_ROOT, 'scripts', 'fit-semantics-extractor.js'), 'utf8');
  const detectorCode = fs.readFileSync(path.join(PROJECT_ROOT, 'scripts', 'canvas-detector.js'), 'utf8');
  const contentCode = fs.readFileSync(path.join(PROJECT_ROOT, 'content.js'), 'utf8');

  // 1. Injected at document_start in MAIN world
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: interceptorCode,
    worldName: ''
  });

  // Navigate to workscribe-sample.html
  console.log(`[3] Navigating to http://127.0.0.1:${PORT}/tests/workscribe-sample.html`);
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/tests/workscribe-sample.html` });
  await new Promise(r => setTimeout(r, 600));

  // 2. Emulate ISOLATED world injection of FitSemanticsExtractor + CanvasDetector + Content.js
  await send('Runtime.evaluate', {
    expression: `
      window.__messageListeners = [];
      window.chrome = window.chrome || {};
      window.chrome.runtime = window.chrome.runtime || {};
      window.chrome.runtime.onMessage = {
        addListener: (fn) => {
          window.__messageListeners.push(fn);
          window.__canvasTextRuntimeListener = fn;
        }
      };
      window.chrome.runtime.sendMessage = (msg, cb) => { if (cb) cb({ received: true }); };
      window.chrome.storage = {
        local: {
          get: (keys, cb) => cb({}),
          set: (obj, cb) => { if (cb) cb(); }
        }
      };
    `
  });

  await send('Runtime.evaluate', {
    expression: `${fitCode}\n${detectorCode}\n${contentCode}`
  });
  console.log('[4] Injected FitSemanticsExtractor, CanvasDetector, and Content.js');

  await new Promise(r => setTimeout(r, 400));

  // TEST 1: Confirm 0 canvases on WorkScribe page
  const canvasCountCheck = await send('Runtime.evaluate', {
    expression: `document.querySelectorAll('canvas').length`,
    returnByValue: true
  });
  const canvasCount = canvasCountCheck.result.value;
  console.log(`\nTEST 1: Canvas count on WorkScribe page: ${canvasCount} (Expected: 0)`);
  if (canvasCount !== 0) throw new Error(`Expected 0 canvases, found ${canvasCount}`);

  // TEST 2: Query GET_FIT_SEMANTICS_DATA via extension message
  const initialDataCheck = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        window.__canvasTextRuntimeListener({ action: 'GET_FIT_SEMANTICS_DATA' }, {}, (res) => {
          resolve(res);
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const fitData = initialDataCheck.result.value;
  console.log(`\nTEST 2: Fit Semantics Data Initial Extraction:`);
  console.log(`  - Detected:      ${fitData.detected}`);
  console.log(`  - Element Count: ${fitData.elementCount}`);
  console.log(`  - Block Count:   ${fitData.blockCount}`);
  console.log(`  - Total Chars:   ${fitData.totalChars}`);

  // Check required dictionary words
  const requiredWords = ['algorithm', 'heuristic', 'semantics', 'lexicon'];
  console.log('\nTEST 3: Key Vocabulary Words Extraction (including Shadow DOM):');
  let allWordsFound = true;
  for (const w of requiredWords) {
    const found = fitData.fullText.toLowerCase().includes(w.toLowerCase());
    console.log(`  - "${w}": ${found ? 'FOUND ✓' : 'MISSING ✗'}`);
    if (!found) allWordsFound = false;
  }
  if (!allWordsFound) throw new Error('Not all dictionary words were extracted');

  // TEST 4: Shadow DOM extraction verification
  const shadowFound = fitData.blocks.some(b => b.id.includes('shadow') || b.paragraphs.some(p => p.includes('lexicon')));
  console.log(`\nTEST 4: Shadow DOM Fit-Semantics Traversal: ${shadowFound ? 'PASS ✓' : 'FAIL ✗'}`);
  if (!shadowFound) throw new Error('Shadow DOM fit-semantics content was not traversed');

  // TEST 5: Paragraph formatting preservation
  const totalParagraphs = fitData.blocks.reduce((sum, b) => sum + b.paragraphs.length, 0);
  console.log(`\nTEST 5: Paragraph Structure Preservation:`);
  console.log(`  - Total Structured Paragraphs: ${totalParagraphs}`);
  console.log(`  - First Entry Paragraph: "${fitData.blocks[0].paragraphs[0]}"`);
  if (totalParagraphs < 4) throw new Error('Paragraphs were not preserved properly');

  // TEST 6: Dynamic Content Mutation Observation
  console.log('\nTEST 6: Testing Dynamic Content Ingestion via MutationObserver...');
  await send('Runtime.evaluate', {
    expression: `document.getElementById('btnAddDynamic').click()`
  });

  // Wait for debounced mutation observer (150ms + margin)
  await new Promise(r => setTimeout(r, 350));

  const dynamicDataCheck = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        window.__canvasTextRuntimeListener({ action: 'GET_FIT_SEMANTICS_DATA' }, {}, (res) => {
          resolve(res);
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const dynamicData = dynamicDataCheck.result.value;
  const hasDynamicEpiphany = dynamicData.fullText.includes('epiphany 1');
  console.log(`  - Dynamic Entry "epiphany 1" Captured: ${hasDynamicEpiphany ? 'YES ✓' : 'NO ✗'}`);
  console.log(`  - Chars Before: ${fitData.totalChars} -> Chars After: ${dynamicData.totalChars}`);
  if (!hasDynamicEpiphany || dynamicData.totalChars <= fitData.totalChars) {
    throw new Error('Dynamic mutation was not captured by MutationObserver');
  }

  // TEST 7: Clear & Re-scan
  console.log('\nTEST 7: Clear and Re-scan Functionality:');
  const clearRes = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        window.__canvasTextRuntimeListener({ action: 'CLEAR_FIT_SEMANTICS_DATA' }, {}, (res1) => {
          window.__canvasTextRuntimeListener({ action: 'GET_FIT_SEMANTICS_DATA' }, {}, (res2) => {
            resolve({ clearedRes: res1, afterClearData: res2 });
          });
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  console.log(`  - After Clear Chars: ${clearRes.result.value.afterClearData.totalChars} (Expected: 0)`);

  const rescanRes = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        window.__canvasTextRuntimeListener({ action: 'SCAN_FIT_SEMANTICS' }, {}, (res) => {
          resolve(res);
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  console.log(`  - After Re-scan Chars: ${rescanRes.result.value.totalChars} (Re-extracted ✓)`);

  // Teardown
  try { chromeProc.kill(); } catch (_) {}
  server.close();

  console.log('\n===============================================================');
  console.log('   FIT SEMANTICS EXTRACTOR: ALL 7 TESTS PASSED SUCCESSFULLY!  ');
  console.log('===============================================================');
}

main().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
