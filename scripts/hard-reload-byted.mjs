// 硬刷新字节标签页（ignoreCache）+ 置前，轮询到 4 个日期区间控件渲染完成
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 20000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
// 浏览器级置前该标签
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const wsB = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsB.onopen = res; wsB.onerror = rej; });
let idB = 0; const pendingB = new Map();
wsB.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pendingB.has(m.id)) { pendingB.get(m.id)(m); pendingB.delete(m.id); } };
const sendB = (method, params) => new Promise((res) => {
  const i = ++idB; pendingB.set(i, res);
  wsB.send(JSON.stringify({ id: i, method, params }));
});
await sendB('Target.activateTarget', { targetId: t.id });
await send('Page.enable');
await send('Page.reload', { ignoreCache: true });
for (let k = 0; k < 20; k++) {
  await new Promise((r2) => setTimeout(r2, 6000));
  await sendB('Target.activateTarget', { targetId: t.id }).catch(() => {});
  const r = await send('Runtime.evaluate', { expression: `JSON.stringify({inputs: document.querySelectorAll('input').length, widgets: document.querySelectorAll('.throne-biz-date-range-picker-wrapper').length, vis: document.visibilityState, len: document.body ? document.body.innerHTML.length : 0})`, returnByValue: true });
  const v = r.__timeout ? 'TIMEOUT' : r.result?.result?.value;
  console.log('poll', k, ':', v);
  if (v && v.includes('"widgets":4')) break;
}
ws.close(); wsB.close(); process.exit(0);
