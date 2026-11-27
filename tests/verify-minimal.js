/**
 * CanvasText – Minimal Verification Suite (P1 + P2)
 * tests/verify-minimal.js
 *
 * Automated verification of the minimal diagnostic page (tests/minimal-test.html)
 * testing the complete pipeline end-to-end:
 * 1. Web Page DOM & Canvases (Static, Dynamic, Offscreen)
 * 2. MAIN World Interceptor (CanvasRenderingContext2D + OffscreenCanvas)
 * 3. CustomEvent Bridge (__CANVASTEXT_CAPTURE_BATCH__, __CANVASTEXT_PING__, __CANVASTEXT_PONG__)
 * 4. Content Script Ingestion & Buffer
 * 5. Storage / Sync
 * 6. Popup Data Retrieval (GET_CANVAS_DATA, GET_CAPTURE_DATA)
 *
 * Verifies all 3 target strings:
 * - CANVASTEXT_TEST_FILL_TEXT_123
 * - CANVASTEXT_TEST_STROKE_TEXT_456
 * - CANVASTEXT_DYNAMIC_TEXT_789
 * And OffscreenCanvas text.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PORT = 9535;
const CDP_PORT = 9536;

const server = http.createServer((req, res) => {
  let filePath = path.join(PROJECT_ROOT, req.url.replace(/^\//, ''));
  if (req.url === '/' || req.url === '/tests/minimal-test.html') {
    filePath = path.join(PROJECT_ROOT, 'tests', 'minimal-test.html');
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

async function run() {
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  console.log(`[1] Test server running on http://127.0.0.1:${PORT}`);

  const chromePaths = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ];
  const chromePath = chromePaths.find(p => fs.existsSync(p));
  if (!chromePath) throw new Error('Chrome not found');

  const userDataDir = path.join(process.env.TEMP || 'C:\\Temp', 'ct_minimal_profile_' + Date.now());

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
    throw new Error('Failed to connect to Chrome page target');
  }
  console.log(`[2] Connected to Chrome page via CDP`);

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
  const detectorCode = fs.readFileSync(path.join(PROJECT_ROOT, 'scripts', 'canvas-detector.js'), 'utf8');
  const contentCode = fs.readFileSync(path.join(PROJECT_ROOT, 'content.js'), 'utf8');

  // 1. MAIN world interceptor at document_start
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: interceptorCode,
    worldName: ''
  });

  // Navigate
  console.log(`[3] Navigating to http://127.0.0.1:${PORT}/tests/minimal-test.html`);
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/tests/minimal-test.html` });
  await new Promise(r => setTimeout(r, 800));

  // 2. ISOLATED world content script injection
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
    expression: `${detectorCode}\n${contentCode}`
  });
  console.log('[4] Injected detector & content.js into page');
  await new Promise(r => setTimeout(r, 600));

  // 3. Verify Minimal Test Page Diagnostic Panel Statuses
  const stagesEvaluation = await send('Runtime.evaluate', {
    expression: `(() => {
      const stages = ['Detector', 'Interceptor', 'Bridge', 'Content', 'Storage', 'Popup'];
      const result = {};
      for (const s of stages) {
        const badge = document.getElementById('stat' + s);
        const metric = document.getElementById('metric' + s);
        result[s] = {
          status: badge ? badge.textContent : 'NOT_FOUND',
          metric: metric ? metric.textContent : ''
        };
      }
      const overall = document.getElementById('overallStatus');
      result.overall = overall ? overall.textContent : '';
      return result;
    })()`,
    returnByValue: true
  });

  console.log('\n--- DIAGNOSTIC PANEL STATUS ---');
  console.log(JSON.stringify(stagesEvaluation.result.value, null, 2));

  // 4. Verify Content Script Response to Popup Actions
  const popupSim = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        const listener = window.__canvasTextRuntimeListener;
        if (!listener) {
          resolve({ error: 'No runtime listener registered' });
          return;
        }

        let canvasDataRes = null;
        let captureDataRes = null;

        listener({ action: 'GET_CANVAS_DATA' }, {}, (res1) => {
          canvasDataRes = res1;
          listener({ action: 'GET_CAPTURE_DATA' }, {}, (res2) => {
            captureDataRes = res2;
            resolve({
              canvasDataRes,
              captureDataRes
            });
          });
        });
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  console.log('\n--- DOM & DETECTOR STATUS ---');
  console.log(JSON.stringify(popupSim.result.value, null, 2));

  // 5. Query content script via custom ping / health / capture evaluation
  const captureEvaluation = await send('Runtime.evaluate', {
    expression: `(() => {
      return new Promise((resolve) => {
        let records = [];
        const handler = (e) => {
          if (e.detail && e.detail.batch) {
            records.push(...e.detail.batch);
          }
        };
        window.addEventListener('__CANVASTEXT_CAPTURE_BATCH__', handler);

        document.dispatchEvent(new CustomEvent('__CANVASTEXT_PING__', { detail: { requestId: 'test-123' } }));

        setTimeout(() => {
          window.removeEventListener('__CANVASTEXT_CAPTURE_BATCH__', handler);
          resolve({
            capturedRecordsCount: records.length,
            recordsSample: records.map(r => ({ method: r.method, text: r.text, canvasId: r.canvasId, font: r.font }))
          });
        }, 300);
      });
    })()`,
    awaitPromise: true,
    returnByValue: true
  });

  console.log('\n--- CAPTURED TEXT RECORDS ---');
  const capData = captureEvaluation.result.value;
  console.log(`Total records captured: ${capData.capturedRecordsCount}`);
  for (const r of capData.recordsSample) {
    console.log(`  [${r.method}] "${r.text}" on ${r.canvasId} (${r.font})`);
  }

  // Check required target strings
  const targetStrings = [
    'CANVASTEXT_TEST_FILL_TEXT_123',
    'CANVASTEXT_TEST_STROKE_TEXT_456',
    'CANVASTEXT_DYNAMIC_TEXT_789'
  ];

  console.log('\n--- TARGET STRINGS VERIFICATION ---');
  let allTargetsFound = true;
  for (const target of targetStrings) {
    const found = capData.recordsSample.some(r => r.text && r.text.includes(target));
    console.log(`  String "${target}": ${found ? 'FOUND ✓' : 'MISSING ✗'}`);
    if (!found) allTargetsFound = false;
  }

  // Check OffscreenCanvas
  const offscreenFound = capData.recordsSample.some(r => r.text && r.text.includes('CANVASTEXT_OFFSCREEN_TEST'));
  console.log(`  OffscreenCanvas text: ${offscreenFound ? 'FOUND ✓' : 'MISSING ✗'}`);

  try {
    chromeProc.kill();
  } catch (_) {}
  server.close();

  const stages = stagesEvaluation.result.value;
  const allStagesPass = ['Detector', 'Interceptor', 'Bridge', 'Content', 'Storage', 'Popup']
    .every(s => stages[s] && stages[s].status === 'PASS');

  console.log('\n===============================================================');
  console.log(`Diagnostic Stages: ${allStagesPass ? 'ALL 6 PASS ✓' : 'SOME FAILED ✗'}`);
  console.log(`Target Strings:    ${allTargetsFound ? 'ALL TARGET STRINGS CAPTURED ✓' : 'MISSING TARGETS ✗'}`);
  console.log(`Offscreen Canvas:  ${offscreenFound ? 'CAPTURED ✓' : 'MISSING ✗'}`);
  console.log('===============================================================');

  if (!allStagesPass || !allTargetsFound) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
