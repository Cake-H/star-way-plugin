// 修正：先滚动，等待稳定，再取坐标点击
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const tab = list.find((x) => (x.url || '').includes('zhaopin.meituan.com/web/campus') && x.type === 'page');
if (!tab) { console.log('no campus tab'); process.exit(1); }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 25000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return r.result?.exceptionDetails ? 'EXC' : r.result?.result?.value;
};
console.log(await evalJs(`JSON.stringify({ w: window.innerWidth, h: window.innerHeight, scrollY: window.scrollY })`));
await evalJs(`(() => { document.querySelector('.position_list_item').scrollIntoView({ block: 'center' }); window.scrollBy(0, 0); })()`);
await new Promise((r) => setTimeout(r, 1500));
const rect = await evalJs(`(() => {
  const el = document.querySelector('.position_list_item');
  const r = el.getBoundingClientRect();
  return JSON.stringify({ x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) });
})()`);
console.log('rect:', rect);
const { x, y } = JSON.parse(rect);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
await new Promise((r) => setTimeout(r, 6000));
console.log('URL after:', await evalJs(`location.href`));
const list2 = await (await fetch('http://127.0.0.1:9222/json/list')).json();
list2.filter((t) => t.type === 'page').forEach((t) => console.log('TAB: ' + (t.url || '').slice(0, 110)));
ws.close(); process.exit(0);
