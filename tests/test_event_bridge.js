const { spawn } = require('child_process');

async function testEventBridge() {
  const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new',
    '--remote-debugging-port=9450',
    'about:blank'
  ]);

  await new Promise(r => setTimeout(r, 1200));
  const targets = await (await fetch('http://127.0.0.1:9450/json')).json();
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

  // Create an isolated world (like content script)
  const frameTree = await send('Page.getFrameTree');
  const mainFrameId = frameTree.frameTree.frame.id;

  const isoWorld = await send('Page.createIsolatedWorld', {
    frameId: mainFrameId,
    worldName: 'CanvasTextIsolatedWorld',
    grantUniversalAccess: true
  });
  const isoContextId = isoWorld.executionContextId;
  console.log('Isolated context created:', isoContextId);

  // In isolated world: listen on window AND document
  await send('Runtime.evaluate', {
    contextId: isoContextId,
    expression: `
      window.receivedWindow = [];
      window.receivedDoc = [];
      window.receivedWindowDetail = null;
      window.receivedDocDetail = null;

      window.addEventListener('TEST_WIN_EVENT', (e) => {
        window.receivedWindow.push(true);
        window.receivedWindowDetail = e.detail;
      });

      document.addEventListener('TEST_DOC_EVENT', (e) => {
        window.receivedDoc.push(true);
        window.receivedDocDetail = e.detail;
      });
    `
  });

  // In MAIN world (default context): dispatch on window and document
  console.log('Dispatching from MAIN world...');
  await send('Runtime.evaluate', {
    expression: `
      window.dispatchEvent(new CustomEvent('TEST_WIN_EVENT', { detail: { msg: 'from_window' } }));
      document.dispatchEvent(new CustomEvent('TEST_DOC_EVENT', { detail: { msg: 'from_doc' } }));
    `
  });

  await new Promise(r => setTimeout(r, 200));

  // Check what isolated world received
  const check = await send('Runtime.evaluate', {
    contextId: isoContextId,
    expression: `({
      windowCount: window.receivedWindow.length,
      windowDetail: window.receivedWindowDetail,
      docCount: window.receivedDoc.length,
      docDetail: window.receivedDocDetail
    })`,
    returnByValue: true
  });

  console.log('RESULT OF TEST:', check.result.value);

  chrome.kill();
  process.exit(0);
}

testEventBridge().catch(console.error);
