// 检查字节标签页渲染/登录状态
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
console.log('tab:', t.url.slice(0, 90));
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (params, timeoutMs = 20000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const r = await send({ expression: `(() => {
  const txt = document.body ? document.body.innerText.slice(0, 400) : '';
  return JSON.stringify({
    inputs: document.querySelectorAll('input').length,
    widgets: document.querySelectorAll('.throne-biz-date-range-picker-wrapper').length,
    vis: document.visibilityState,
    len: document.body ? document.body.innerHTML.length : 0,
    head: txt.slice(0, 120)
  });
})()`, returnByValue: true });
console.log('state:', r.__timeout ? 'TIMEOUT' : r.result?.result?.value);
ws.close(); process.exit(0);
