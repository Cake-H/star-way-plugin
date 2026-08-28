// 恢复调试 Chrome 窗口尺寸（innerWidth=0 说明窗口被最小化）
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const tab = list.find((x) => (x.url || '').includes('zhaopin.meituan.com') && x.type === 'page');
if (!tab) { console.log('no campus tab'); process.exit(1); }
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 25000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const w = await send('Browser.getWindowForTarget', { targetId: tab.id });
console.log('window:', JSON.stringify(w.result));
const winId = w.result.windowId;
await send('Browser.setWindowBounds', { windowId: winId, bounds: { windowState: 'normal' } });
await send('Browser.setWindowBounds', { windowId: winId, bounds: { left: 50, top: 50, width: 1440, height: 900 } });
await new Promise((r) => setTimeout(r, 1000));
// 验证
const ws2 = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws2.onopen = res; ws2.onerror = rej; });
let id2 = 0; const pending2 = new Map();
ws2.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending2.has(m.id)) { pending2.get(m.id)(m); pending2.delete(m.id); } };
const send2 = (method, params) => new Promise((res) => {
  const i = ++id2; pending2.set(i, res);
  ws2.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending2.has(i)) { pending2.delete(i); res({ __timeout: true }); } }, 15000);
});
const r = await send2('Runtime.evaluate', { expression: `JSON.stringify({ w: window.innerWidth, h: window.innerHeight })`, returnByValue: true });
console.log('viewport now:', r.result?.result?.value);
ws.close(); ws2.close(); process.exit(0);
