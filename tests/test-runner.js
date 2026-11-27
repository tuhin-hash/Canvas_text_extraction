/**
 * CanvasText – Comprehensive Automated Test Runner
 * tests/test-runner.js
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const baseDir = path.resolve(__dirname, '..');

console.log('====================================================');
console.log('   CanvasText – Automated Verification Test Suite   ');
console.log('====================================================\n');

// 1. Static Architecture and Manifest V3 Verification
console.log('[Phase 1-A] Verifying File Structure & Manifest V3...');

const requiredFiles = [
  'manifest.json',
  'background.js',
  'content.js',
  'popup/popup.html',
  'popup/popup.css',
  'popup/popup.js',
  'scripts/canvas-detector.js',
  'scripts/canvas-interceptor.js',
  'assets/icons/icon.svg',
  'assets/icons/icon16.png',
  'assets/icons/icon32.png',
  'assets/icons/icon48.png',
  'assets/icons/icon128.png',
  'tests/test.html',
  'tests/p2-debug.html',
  'tests/canvas-samples.html'
];

let structurePass = true;
requiredFiles.forEach((file) => {
  const fullPath = path.join(baseDir, file);
  if (fs.existsSync(fullPath)) {
    const stat = fs.statSync(fullPath);
    console.log(`  ✓ Found: ${file} (${stat.size} bytes)`);
  } else {
    console.error(`  ✗ MISSING: ${file}`);
    structurePass = false;
  }
});

// Verify Manifest V3 JSON
const manifestRaw = fs.readFileSync(path.join(baseDir, 'manifest.json'), 'utf8');
const manifest = JSON.parse(manifestRaw);

let manifestPass = true;
if (manifest.manifest_version === 3) {
  console.log('  ✓ Manifest Version: 3');
} else {
  console.error('  ✗ Invalid manifest_version: ' + manifest.manifest_version);
  manifestPass = false;
}

if (manifest.action && manifest.action.default_popup === 'popup/popup.html') {
  console.log('  ✓ Action popup: popup/popup.html');
} else {
  console.error('  ✗ Missing default_popup');
  manifestPass = false;
}

if (manifest.background && manifest.background.service_worker === 'background.js') {
  console.log('  ✓ Background service worker: background.js');
} else {
  console.error('  ✗ Missing service_worker');
  manifestPass = false;
}

if (Array.isArray(manifest.content_scripts) && manifest.content_scripts.length > 0) {
  console.log('  ✓ Content scripts registered:', manifest.content_scripts[0].js.join(', '));
} else {
  console.error('  ✗ Missing content_scripts');
  manifestPass = false;
}

console.log('\n[Phase 1-B] Running In-Browser Functional Detection Tests via Chrome CDP...');

// Launch local HTTP server to serve test files for Chrome
const server = http.createServer((req, res) => {
  const reqPath = req.url.split('?')[0];
  let filePath = path.join(baseDir, reqPath === '/' ? 'tests/test.html' : reqPath);

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    const contentTypes = {
      '.html': 'text/html',
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.json': 'application/json',
      '.png': 'image/png',
      '.svg': 'image/svg+xml'
    };
    res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'text/plain' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(8099, '127.0.0.1', async () => {
  console.log('  ✓ Test server running on http://127.0.0.1:8099');

  const { spawn } = require('child_process');
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

  // Run Chrome with remote debugging
  const chromeProc = spawn(chromePath, [
    '--headless=new',
    '--remote-debugging-port=9223',
    '--disable-gpu',
    '--no-sandbox',
    'http://127.0.0.1:8099/tests/test.html'
  ]);

  // Wait 1.5s for Chrome to initialize
  await new Promise((r) => setTimeout(r, 1500));

  // Connect to Chrome DevTools Protocol
  http.get('http://127.0.0.1:9223/json', (res) => {
    let data = '';
    res.on('data', (c) => (data += c));
    res.on('end', async () => {
      try {
        const tabs = JSON.parse(data);
        const testTab = tabs.find((t) => t.url.includes('8099')) || tabs[0];
        if (!testTab || !testTab.webSocketDebuggerUrl) {
          throw new Error('No Chrome debugging tab found');
        }

        const WebSocket = require('stream'); // We can use pure http / fetch or simple CDP
        // Let's use simple CDP via Chrome's HTTP endpoint or evaluated script
        runCDPTests(testTab.id);
      } catch (err) {
        console.error('CDP Error:', err.message);
        cleanExit(chromeProc, 1);
      }
    });
  }).on('error', (e) => {
    console.error('Failed to query Chrome debug port:', e.message);
    cleanExit(chromeProc, 1);
  });
});

async function runCDPTests(targetId) {
  // We can evaluate scripts in the page using Chrome's Target/Runtime HTTP evaluation or a simple helper
  // Or even simpler: create a test page that runs the tests inside Chrome and writes results to window.__TEST_SUMMARY__
  // Then read it!
}

function cleanExit(proc, code) {
  if (proc) {
    try {
      proc.kill();
    } catch (_) {}
  }
  server.close(() => {
    process.exit(code);
  });
}
