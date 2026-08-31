// 通过 CDP 恢复窗口为 normal 状态并检查 visibility
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const wsB = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsB.onopen = res; wsB.onerror = rej; });
let idB = 0; const pendingB = new Map();
wsB.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pendingB.has(m.id)) { pendingB.get(m.id)(m); pendingB.delete(m.id); } };
const sendB = (method, params) => new Promise((res) => {
  const i = ++idB; pendingB.set(i, res);
  wsB.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pendingB.has(i)) { pendingB.delete(i); res({ __timeout: true }); } }, 10000);
});
const w = await sendB('Browser.getWindowForTarget', { targetId: t.id });
console.log('window:', JSON.stringify(w.result?.bounds));
const wid = w.result?.windowId;
if (wid) {
  await sendB('Browser.setWindowBounds', { windowId: wid, bounds: { windowState: 'normal' } });
  await new Promise((r2) => setTimeout(r2, 800));
  const w2 = await sendB('Browser.getWindowForTarget', { targetId: t.id });
  console.log('after normal:', JSON.stringify(w2.result?.bounds));
}
// 页面侧检查 visibility
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (params) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, 10000);
});
for (let k = 0; k < 6; k++) {
  await new Promise((r2) => setTimeout(r2, 4000));
  const r = await send({ expression: `document.visibilityState + '|' + document.querySelectorAll('input').length + '|' + (document.body ? document.body.innerHTML.length : -1)`, returnByValue: true });
  console.log('poll', k, ':', r.__timeout ? 'TIMEOUT' : r.result?.result?.value);
}
ws.close(); wsB.close(); process.exit(0);
