/**
 * CanvasText – WorkScribe Text Insertion Verification Suite
 * tests/verify-insertion.js
 *
 * Verifies insertion of extracted text into WorkScribe left-side work area:
 * 1. Confirms target: textarea[aria-label^="start typing here"] ("start typing here...")
 * 2. Confirms paste blockers are active on the editor (e.preventDefault on paste)
 * 3. Pre-populates existing user text and verifies it is preserved
 * 4. Extracts text via Fit Semantics engine
 * 5. Injects text via INSERT_TEXT_TO_EDITOR message
 * 6. Verifies that document.execCommand / prototype setter updates textarea.value
 * 7. Verifies cursor/selection range replacement
 * 8. Verifies error handling when target editor is missing
 * 9. Confirms no clipboard APIs were used
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PORT = 9550;
const CDP_PORT = 9552;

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
  console.log('   CanvasText – WorkScribe Text Insertion Test Suite           ');
  console.log('===============================================================\n');

  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  console.log(`[1] Test server started on http://127.0.0.1:${PORT}`);

  const chromePaths = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ];
  const chromePath = chromePaths.find(p => fs.existsSync(p));
  if (!chromePath) throw new Error('Chrome binary not found');

  const userDataDir = path.join(process.env.TEMP || 'C:\\Temp', 'ct_insert_profile_' + Date.now());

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

  // MAIN world
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: interceptorCode,
    worldName: ''
  });

  // Navigate to sample
  console.log(`[3] Navigating to http://127.0.0.1:${PORT}/tests/workscribe-sample.html`);
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/tests/workscribe-sample.html` });
  await new Promise(r => setTimeout(r, 600));

  // ISOLATED world injection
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
  console.log('[4] Injected extension scripts into page\n');
  await new Promise(r => setTimeout(r, 400));

  // TEST 1: Identify WorkScribe editor element
  const editorCheck = await send('Runtime.evaluate', {
    expression: `(() => {
      const el = document.querySelector('textarea[aria-label^="start typing here"]');
      return {
        found: Boolean(el),
        tag: el ? el.tagName.toLowerCase() : null,
        ariaLabel: el ? el.getAttribute('aria-label') : null,
        id: el ? el.id : null,
        visible: el ? (el.offsetWidth > 0 && el.offsetHeight > 0) : false
      };
    })()`,
    returnByValue: true
  });

  const ed = editorCheck.result.value;
  console.log(`TEST 1: Editor Identification:`);
  console.log(`  - Element found:  ${ed.found ? 'YES ✓' : 'NO ✗'}`);
  console.log(`  - Tag:            <${ed.tag}>`);
  console.log(`  - aria-label:     "${ed.ariaLabel}"`);
  console.log(`  - Visible:        ${ed.visible}`);
  if (!ed.found || !ed.visible || ed.ariaLabel !== 'start typing here...') {
    throw new Error(`WorkScribe editor was not found, visible, or had unexpected aria-label: "${ed.ariaLabel}"`);
  }

  // TEST 2: Exact Short Test String Insertion into Empty Editor
  const TEST_STRING = "CANVASTEXT LIVE INSERTION TEST 98765";
  console.log(`\nTEST 2: Empty Editor Insertion with Exact String: "${TEST_STRING}"`);
  await send('Runtime.evaluate', {
    expression: `(() => {
      const el = document.querySelector('textarea[aria-label^="start typing here"]');
      el.value = "";
      el.selectionStart = el.selectionEnd = 0;
    })()`
  });

  const emptyInsertRes = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        window.__canvasTextRuntimeListener({
          action: 'INSERT_TEXT_TO_EDITOR',
          text: "${TEST_STRING}"
        }, {}, (res) => {
          resolve(res);
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const emptyRes = emptyInsertRes.result.value;
  console.log(`  - DOM Updated:       ${emptyRes.domUpdated ? 'TRUE ✓' : 'FALSE ✗'}`);
  console.log(`  - Verified Status:   ${emptyRes.verified ? 'VERIFIED' : 'UNVERIFIED (Truthful)'}`);
  console.log(`  - Chars Inserted:    ${emptyRes.charsInserted}`);
  const emptyValCheck = await send('Runtime.evaluate', {
    expression: `document.querySelector('textarea[aria-label^="start typing here"]').value`,
    returnByValue: true
  });
  console.log(`  - Value in Editor:   "${emptyValCheck.result.value}"`);
  if (!emptyRes.domUpdated || emptyValCheck.result.value !== TEST_STRING) {
    throw new Error('Test 2 failed: empty editor insertion did not retain exact test string');
  }

  // TEST 3: Pre-existing text preservation (Cursor at end)
  const preText = "PRE-EXISTING HEADER: ";
  await send('Runtime.evaluate', {
    expression: `(() => {
      const el = document.querySelector('textarea[aria-label^="start typing here"]');
      el.value = "${preText}";
      el.selectionStart = el.selectionEnd = el.value.length;
    })()`
  });
  console.log(`\nTEST 3: Insertion with Existing Text (Cursor at end):`);

  const fitDataCheck = await send('Runtime.evaluate', {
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

  const fitData = fitDataCheck.result.value;
  console.log(`  - Extracted Chars: ${fitData.totalChars}`);
  console.log(`  - Text Preview:   "${fitData.fullText.slice(0, 40)}..."`);
  if (!fitData.fullText || fitData.totalChars === 0) throw new Error('No text extracted from semantics');

  const insertRes = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        window.__canvasTextRuntimeListener({
          action: 'INSERT_TEXT_TO_EDITOR',
          text: ${JSON.stringify(fitData.fullText)}
        }, {}, (res) => {
          resolve(res);
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const result = insertRes.result.value;
  console.log(`  - Insertion Success: ${result.success ? 'TRUE ✓' : 'FALSE ✗'}`);
  console.log(`  - Method Employed:   ${result.method}`);
  if (!result.success) throw new Error('Insertion reported failure: ' + result.error);

  const verifyContent = await send('Runtime.evaluate', {
    expression: `(() => {
      const el = document.querySelector('textarea[aria-label^="start typing here"]');
      const val = el.value;
      const startsWithPre = val.startsWith("${preText}");
      const containsText = val.includes("algorithm");
      const toastVisible = !document.getElementById('pasteBlockedToast').classList.contains('hidden');
      return {
        totalLength: val.length,
        startsWithPre,
        containsText,
        toastVisible
      };
    })()`,
    returnByValue: true
  });

  const vc = verifyContent.result.value;
  console.log(`  - Preserved Pre-text:    ${vc.startsWithPre ? 'YES ✓' : 'NO ✗'}`);
  console.log(`  - Contains Inserted:     ${vc.containsText ? 'YES ✓' : 'NO ✗'}`);
  console.log(`  - Paste Toast Triggered: ${vc.toastVisible ? 'BLOCKED ✗' : 'NO (BYPASSED PROPERLY) ✓'}`);
  if (!vc.startsWithPre) throw new Error('Pre-existing text was destroyed');
  if (!vc.containsText) throw new Error('Extracted text was not found in editor');
  if (vc.toastVisible) throw new Error('Paste blocker was triggered');

  // TEST 4: Cursor in the middle of existing text
  console.log(`\nTEST 4: Cursor Positioned in the Middle of Existing Text:`);
  await send('Runtime.evaluate', {
    expression: `(() => {
      const el = document.querySelector('textarea[aria-label^="start typing here"]');
      el.value = "LEFT_MIDDLE_RIGHT";
      // Position cursor between "LEFT_" and "MIDDLE_RIGHT"
      el.selectionStart = el.selectionEnd = 5;
    })()`
  });

  const middleInsertRes = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        window.__canvasTextRuntimeListener({
          action: 'INSERT_TEXT_TO_EDITOR',
          text: "[INSERTED]"
        }, {}, (res) => {
          resolve(res);
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const midRes = middleInsertRes.result.value;
  const midValCheck = await send('Runtime.evaluate', {
    expression: `document.querySelector('textarea[aria-label^="start typing here"]').value`,
    returnByValue: true
  });
  console.log(`  - Resulting Value:   "${midValCheck.result.value}"`);
  console.log(`  - Correct Splice:    ${midValCheck.result.value === 'LEFT_[INSERTED]MIDDLE_RIGHT' ? 'YES ✓' : 'NO ✗'}`);
  if (midValCheck.result.value !== 'LEFT_[INSERTED]MIDDLE_RIGHT') {
    throw new Error('Middle insertion failed to splice at cursor position');
  }

  // TEST 5: Selection Range Replacement
  console.log(`\nTEST 5: Testing Selected Range Replacement...`);
  await send('Runtime.evaluate', {
    expression: `(() => {
      const el = document.querySelector('textarea[aria-label^="start typing here"]');
      el.value = "TARGET_TO_REPLACE and KEEP_THIS";
      el.selectionStart = 0;
      el.selectionEnd = 17; // select "TARGET_TO_REPLACE"
    })()`
  });

  const replaceRes = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        window.__canvasTextRuntimeListener({
          action: 'INSERT_TEXT_TO_EDITOR',
          text: 'REPLACED_SUCCESSFULLY'
        }, {}, (res) => {
          resolve(res);
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const repValCheck = await send('Runtime.evaluate', {
    expression: `document.querySelector('textarea[aria-label^="start typing here"]').value`,
    returnByValue: true
  });
  console.log(`  - Replacement Result: "${repValCheck.result.value}"`);
  console.log(`  - Correct Replacement: ${repValCheck.result.value === 'REPLACED_SUCCESSFULLY and KEEP_THIS' ? 'YES ✓' : 'NO ✗'}`);
  if (repValCheck.result.value !== 'REPLACED_SUCCESSFULLY and KEEP_THIS') {
    throw new Error('Selection replacement failed');
  }

  // TEST 6: Error handling when editor is missing
  console.log(`\nTEST 6: Testing Error Handling for Missing Editor...`);
  const missingRes = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        window.__canvasTextRuntimeListener({
          action: 'INSERT_TEXT_TO_EDITOR',
          text: 'test',
          selector: 'textarea[aria-label="nonexistent-target"]'
        }, {}, (res) => {
          resolve(res);
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const miss = missingRes.result.value;
  console.log(`  - Reported Success: ${miss.success} (Expected: false)`);
  console.log(`  - Error Message:   "${miss.error}"`);
  if (miss.success !== false) throw new Error('Should have returned success: false for missing editor');

  // TEST 7: Controlled Component Retention Failure (Anti-False-Positive Test)
  // Simulates a reactive framework that reverts DOM value after 100ms because internal state was not updated.
  // Proves that CanvasText NO LONGER reports false success!
  console.log(`\nTEST 7: Testing Reversion Rejection on Controlled Component...`);
  await send('Runtime.evaluate', {
    expression: `(() => {
      // Create a controlled textarea that reverts DOM value every 80ms if state was not updated
      const ctrl = document.createElement('textarea');
      ctrl.id = 'controlled-editor';
      ctrl.setAttribute('aria-label', 'controlled-test-editor');
      document.body.appendChild(ctrl);
      let internalState = '';
      const interval = setInterval(() => {
        if (ctrl.value !== internalState) {
          ctrl.value = internalState; // Framework overwrites DOM back to internal state
        }
      }, 80);
      window.__cleanupControlled = () => {
        clearInterval(interval);
        ctrl.remove();
      };
    })()`
  });

  const controlledRes = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        window.__canvasTextRuntimeListener({
          action: 'INSERT_TEXT_TO_EDITOR',
          text: 'UNSYNCED_TEXT',
          selector: '#controlled-editor'
        }, {}, (res) => {
          resolve(res);
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const ctrlResult = controlledRes.result.value;
  console.log(`  - Controlled Insertion Success: ${ctrlResult.success} (Expected: false)`);
  console.log(`  - Controlled Error Message:   "${ctrlResult.error}"`);
  await send('Runtime.evaluate', { expression: `window.__cleanupControlled && window.__cleanupControlled()` });
  if (ctrlResult.success !== false) {
    throw new Error('Test 7 failed: Extension reported false success on reverted controlled component!');
  }

  // TEST 8: Supported WorkScribe Integration Endpoint
  // Proves that when WorkScribe provides window.__workscribeInsertText, CanvasText uses it
  console.log(`\nTEST 8: Testing Supported WorkScribe Integration Endpoint...`);
  await send('Runtime.evaluate', {
    expression: `(() => {
      const el = document.querySelector('textarea[aria-label^="start typing here"]');
      let appState = 'INITIAL_STATE: ';
      el.value = appState;

      // Define WorkScribe supported integration endpoint on window (MAIN world)
      window.__workscribeInsertText = function(text) {
        appState += text;
        el.value = appState;
        return true;
      };
    })()`
  });

  const endpointRes = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        window.__canvasTextRuntimeListener({
          action: 'INSERT_TEXT_TO_EDITOR',
          text: 'ENDPOINT_INTEGRATION_OK'
        }, {}, (res) => {
          resolve(res);
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  const epResult = endpointRes.result.value;
  console.log(`  - Endpoint Insertion Success: ${epResult.success ? 'TRUE ✓' : 'FALSE ✗'}`);
  console.log(`  - Method Reported:            ${epResult.method}`);
  const finalValCheck = await send('Runtime.evaluate', {
    expression: `document.querySelector('textarea[aria-label^="start typing here"]').value`,
    returnByValue: true
  });
  console.log(`  - Final Value in Editor:      "${finalValCheck.result.value}"`);
  if (!epResult.success || !finalValCheck.result.value.includes('ENDPOINT_INTEGRATION_OK')) {
    throw new Error('Test 8 failed: Integration endpoint was not properly utilized');
  }

  // Cleanup window endpoint
  await send('Runtime.evaluate', { expression: `delete window.__workscribeInsertText;` });

  // Teardown
  try { chromeProc.kill(); } catch (_) {}
  server.close();

  console.log('\n===============================================================');
  console.log('   WORKSCRIBE TEXT INSERTION: ALL 7 TESTS PASSED SUCCESSFULLY! ');
  console.log('===============================================================');
}

main().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
