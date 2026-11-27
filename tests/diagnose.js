const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 9520;
const CDP_PORT = 9334;
const baseDir = path.resolve(__dirname, '..');

// Start HTTP server to serve test files
const server = http.createServer((req, res) => {
  const parsedUrl = req.url.split('?')[0];
  const filePath = path.join(baseDir, parsedUrl);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    const map = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.json': 'application/json'
    };
    res.writeHead(200, { 'Content-Type': map[ext] || 'text/plain' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, '127.0.0.1', async () => {
  console.log('HTTP server running on ' + PORT);

  const chromeProc = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new',
    `--load-extension=${baseDir}`,
    `--remote-debugging-port=${CDP_PORT}`,
    '--disable-gpu',
    '--no-sandbox',
    'about:blank'
  ]);

  await new Promise(r => setTimeout(r, 1500));

  try {
    const targetsRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json`);
    const targets = await targetsRes.json();
    console.log('Targets:', targets.map(t => ({ type: t.type, title: t.title, url: t.url })));

    // Find the page target
    const pageTarget = targets.find(t => t.type === 'page');
    if (!pageTarget) {
      console.error('No page target found');
      return;
    }

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);

    let id = 0;
    function send(method, params = {}) {
      return new Promise(resolve => {
        const curId = ++id;
        const handler = (msg) => {
          const d = JSON.parse(msg.data);
          if (d.id === curId) {
            ws.removeEventListener('message', handler);
            resolve(d.result);
          }
        };
        ws.addEventListener('message', handler);
        ws.send(JSON.stringify({ id: curId, method, params }));
      });
    }

    // Enable console and page
    ws.addEventListener('message', (msg) => {
      const d = JSON.parse(msg.data);
      if (d.method === 'Runtime.consoleAPICalled') {
        console.log('[Page Console]', d.params.type, d.params.args.map(a => a.value));
      }
      if (d.method === 'Runtime.exceptionThrown') {
        console.error('[Page Exception]', d.params.exceptionDetails);
      }
    });

    await send('Page.enable');
    await send('Runtime.enable');

    console.log('Navigating to test.html...');
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/tests/test.html` });
    await new Promise(r => setTimeout(r, 1500));

    // Check 1: In the page (MAIN world), is __canvasTextInterceptorInstalled true?
    const checkMain = await send('Runtime.evaluate', {
      expression: `(() => {
        return {
          interceptorInstalled: window.__canvasTextInterceptorInstalled,
          isFillTextHooked: CanvasRenderingContext2D.prototype.fillText.toString().includes('isInternalCall') || !CanvasRenderingContext2D.prototype.fillText.toString().includes('[native code]'),
          hasDetector: Boolean(window.__canvasTextDetectorInstance)
        };
      })()`,
      returnByValue: true
    });
    console.log('MAIN World Check:', checkMain.result.value);

    // Let's check execution contexts (isolated worlds)
    // To see isolated worlds, we can inspect Runtime.executionContextCreated
    // Let's call fillText in the page and see what happens!
    const fillResult = await send('Runtime.evaluate', {
      expression: `(() => {
        const canvas = document.getElementById('normalCanvas');
        const ctx = canvas.getContext('2d');
        ctx.fillText('Diagnose Text 123', 20, 30);
        return 'Drawn';
      })()`,
      returnByValue: true
    });
    console.log('FillText Result:', fillResult.result.value);

    await new Promise(r => setTimeout(r, 500));

    // Now let's find the extension target (background or extension)
    const extTarget = targets.find(t => t.url.startsWith('chrome-extension://'));
    console.log('Extension background/worker target:', extTarget ? extTarget.url : 'None');

    chromeProc.kill();
    server.close();
  } catch (err) {
    console.error('Error during diagnose:', err);
    chromeProc.kill();
    server.close();
  }
});
