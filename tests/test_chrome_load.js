const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const testDir = 'C:\\Users\\tuhin\\AppData\\Local\\Temp\\test_ext';
if (!fs.existsSync(testDir)) fs.mkdirSync(testDir, { recursive: true });

fs.writeFileSync(path.join(testDir, 'manifest.json'), JSON.stringify({
  manifest_version: 3,
  name: 'Test Ext',
  version: '1.0',
  content_scripts: [
    {
      matches: ['<all_urls>'],
      js: ['test.js'],
      world: 'MAIN'
    }
  ]
}, null, 2));
fs.writeFileSync(path.join(testDir, 'test.js'), 'console.log("Hello from test.js");');

const profDir = 'C:\\Users\\tuhin\\AppData\\Local\\Temp\\chrome_test_prof_' + Date.now();
const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new',
  '--user-data-dir=' + profDir,
  '--load-extension=' + testDir,
  '--enable-logging=stderr',
  '--v=1',
  'about:blank'
]);

let out = '';
chrome.stderr.on('data', d => out += d);
chrome.stdout.on('data', d => out += d);

setTimeout(() => {
  const lines = out.split('\n').filter(l => l.includes('Extension') || l.includes('extension') || l.includes('manifest') || l.includes('error') || l.includes('Failed'));
  console.log('Filtered logs:');
  console.log(lines.join('\n'));
  chrome.kill();
  process.exit(0);
}, 2500);
