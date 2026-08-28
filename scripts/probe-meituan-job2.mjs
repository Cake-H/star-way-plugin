// 点击 .position_list_item 进入职位详情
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
const evalJs = async (expression, ms = 25000) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, ms);
  return r.result?.exceptionDetails ? 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300) : r.result?.result?.value;
};
console.log(await evalJs(`(() => {
  const el = document.querySelector('.position_list_item');
  if (!el) return 'NO ITEM';
  el.scrollIntoView({ block: 'center' });
  const r = el.getBoundingClientRect();
  ['pointerover','pointerenter','mouseover','pointerdown','mousedown','pointerup','mouseup','click'].forEach((ty) => {
    const base = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    el.dispatchEvent(new (ty.startsWith('pointer') ? PointerEvent : MouseEvent)(ty, { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
  });
  return 'clicked .position_list_item';
})()`));
await new Promise((r) => setTimeout(r, 6000));
console.log(await evalJs(`location.href + ' | inputs=' + document.querySelectorAll('input').length`));
// 检查是否开了新 tab
const list2 = await (await fetch('http://127.0.0.1:9222/json/list')).json();
list2.filter((x) => x.type === 'page').forEach((x) => console.log('TAB: ' + (x.url || '').slice(0, 110)));
ws.close(); process.exit(0);
