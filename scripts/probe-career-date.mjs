// 活页复现职业日期填入：harness 直调 applyOneAssignmentAsync
const fs = await import('node:fs');
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const mkConn = async (url) => {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const consoleLines = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled') {
      const txt = (m.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
      if (txt.includes('[sa-dd]')) consoleLines.push(txt);
    }
  };
  const send = (method, params, timeoutMs = 15000) => new Promise((res) => {
    const i = ++id; pending.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
    setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
  });
  return { ws, send, consoleLines };
};
const page = await mkConn(t.webSocketDebuggerUrl);
await page.send('Runtime.enable');
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const browser = await mkConn(ver.webSocketDebuggerUrl);
await browser.send('Target.activateTarget', { targetId: t.id });
const keeper = setInterval(() => { browser.send('Target.activateTarget', { targetId: t.id }); }, 8000);

const code = fs.readFileSync('test/apply-harness.js', 'utf8');
await page.send('Runtime.evaluate', { expression: code }, 30000);
const before = page.consoleLines.length;
const r = await page.send('Runtime.evaluate', {
  expression: `(async () => {
    const asm = {
      selector: '#formily-item-career_list > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(3) > div:nth-of-type(2) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > label:nth-of-type(1) > div:nth-of-type(1) > input.ud__native-input:nth-of-type(1)',
      value: '2026-04',
      labelText: '起止时间',
      i18nLabel: '起止时间',
      targetRole: 'date_start',
      compoundSegment: 'date_start',
      interactionMode: null,
      subAssignments: null,
    };
    try {
      const ok = await window.__applyAPI.applyOneAssignmentAsync(asm);
      return 'result=' + ok;
    } catch (e) {
      return 'THROW: ' + (e && e.message);
    }
  })()`,
  returnByValue: true,
  awaitPromise: true,
}, 60000);
console.log('apply:', r.__timeout ? 'TIMEOUT' : (r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails || r).slice(0, 300)));
console.log('=== new sa-dd logs ===');
console.log(page.consoleLines.slice(before).join('\n') || '(none)');
clearInterval(keeper);
page.ws.close(); browser.ws.close();
process.exit(0);
