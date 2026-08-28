// 直接查看 popup 文档的完整状态文本和按钮
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const popup = list.find((x) => (x.url || '').includes('popup.html'));
if (!popup) { console.log('no popup target'); process.exit(1); }
const ws = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (params) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, 15000);
});
const r = await send({ expression: `(() => {
  const b = document.querySelector('#btn-smart-fill');
  const txt = document.body.innerText.replace(/\\s+/g, ' ').trim();
  return JSON.stringify({
    btn: b ? { disabled: b.disabled, text: b.textContent.trim().slice(0, 20) } : null,
    bodyText: txt.slice(0, 400),
  });
})()`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 400));
ws.close(); process.exit(0);
