const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const PORT = 9520;
const CDP_PORT = 9451;
const baseDir = path.resolve('D:/canvas_extraction');

const server = http.createServer((req, res) => {
  const parsedUrl = req.url.split('?')[0];
  const filePath = path.join(baseDir, parsedUrl);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': ext === '.html' ? 'text/html' : 'application/javascript' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404);
    res.end();
  }
});

server.listen(PORT, '127.0.0.1', async () => {
  const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new',
    '--remote-debugging-port=' + CDP_PORT,
    'about:blank'
  ]);

  await new Promise(r => setTimeout(r, 1200));
  const targets = await (await fetch('http://127.0.0.1:' + CDP_PORT + '/json')).json();
  const page = targets.find(t => t.type === 'page');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);

  let id = 0;
  function send(m, p={}) {
    return new Promise(res => {
      const cid = ++id;
      const h = msg => {
        const d = JSON.parse(msg.data);
        if (d.id === cid) { ws.removeEventListener('message', h); res(d.result); }
      };
      ws.addEventListener('message', h);
      ws.send(JSON.stringify({ id: cid, method: m, params: p }));
    });
  }

  await send('Page.enable');
  await send('Runtime.enable');

  // Navigate to test.html
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/tests/test.html' });
  await new Promise(r => setTimeout(r, 800));

  const frameTree = await send('Page.getFrameTree');
  const mainFrameId = frameTree.frameTree.frame.id;

  const isoWorld = await send('Page.createIsolatedWorld', {
    frameId: mainFrameId,
    worldName: 'CanvasTextIsolatedWorld',
    grantUniversalAccess: true
  });
  const isoContextId = isoWorld.executionContextId;
  console.log('Isolated context created:', isoContextId);

  const interceptorCode = fs.readFileSync(path.join(baseDir, 'scripts', 'canvas-interceptor.js'), 'utf8');
  const detectorCode = fs.readFileSync(path.join(baseDir, 'scripts', 'canvas-detector.js'), 'utf8');
  const contentCode = fs.readFileSync(path.join(baseDir, 'content.js'), 'utf8');

  // In MAIN world: inject interceptor
  console.log('Evaluating interceptor in MAIN world...');
  await send('Runtime.evaluate', { expression: interceptorCode });

  // In ISOLATED world: inject detector and content script
  console.log('Evaluating detector & content.js in ISOLATED world...');
  await send('Runtime.evaluate', { contextId: isoContextId, expression: detectorCode });
  await send('Runtime.evaluate', { contextId: isoContextId, expression: contentCode });

  // Now trigger fillText in MAIN world:
  console.log('Calling ctx.fillText in MAIN world...');
  await send('Runtime.evaluate', {
    expression: `
      const c = document.getElementById('normalCanvas');
      const ctx = c.getContext('2d');
      ctx.font = '16px Arial';
      ctx.fillText('Real World Test String', 20, 50);
    `
  });

  await new Promise(r => setTimeout(r, 200));

  // Now check captured records in ISOLATED world:
  const captureCheck = await send('Runtime.evaluate', {
    contextId: isoContextId,
    expression: `
      new Promise(resolve => {
        window.__canvasTextMessageHandler({ action: 'GET_CAPTURE_DATA' }, {}, resolve);
      })
    `,
    returnByValue: true,
    awaitPromise: true
  });

  console.log('Capture data from isolated world:', captureCheck.result.value);

  chrome.kill();
  server.close();
  process.exit(0);
});
