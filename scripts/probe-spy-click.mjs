// 间谍实验：注入 harness 前挂事件捕获监听，复现学历填入，输出事件落点序列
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
      if (txt.includes('[sa-dd]') || txt.includes('[sa-spy]')) consoleLines.push(txt);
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

// 间谍：捕获 pointerdown/click 落点 + isTrusted
await page.send('Runtime.evaluate', { expression: `
  (() => {
    if (window.__spyOn) return 'already';
    window.__spyOn = true;
    const log = (ev) => {
      const el = ev.target;
      if (!(el instanceof Element)) return;
      const cls = String(el.className || '').slice(0, 50);
      if (!/select|option|list/i.test(cls)) return;
      console.log('[sa-spy] ' + ev.type + ' trusted=' + ev.isTrusted + ' on ' + el.tagName + '.' + cls);
    };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((ty) =>
      document.addEventListener(ty, log, true));
  })()
` });

const code = fs.readFileSync('test/apply-harness.js', 'utf8');
await page.send('Runtime.evaluate', { expression: code }, 30000);
await new Promise((r) => setTimeout(r, 300));
page.consoleLines.length = 0;

const r = await page.send('Runtime.evaluate', {
  expression: `(async () => {
    const asm = window.__applyAPI.assignmentForLabel('学历', '本科');
    if (!asm) return 'no field';
    return JSON.stringify(await window.__applyAPI.applyOneAssignmentAsync(asm));
  })()`,
  returnByValue: true,
  awaitPromise: true,
}, 90000);
console.log('apply:', r.__timeout ? 'TIMEOUT' : (r.result?.result?.value ?? 'EXC'));
console.log('=== logs ===');
console.log(page.consoleLines.slice(0, 60).join('\n'));
clearInterval(keeper);
page.ws.close(); browser.ws.close();
process.exit(0);
