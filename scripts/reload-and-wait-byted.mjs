// 重载字节标签页并轮询就绪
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
await send('Page.enable');
await send('Page.reload', { ignoreCache: false });
for (let k = 0; k < 15; k++) {
  await new Promise((r2) => setTimeout(r2, 6000));
  const r = await send({ expression: `document.querySelectorAll('input').length + ' inputs, widgets=' + document.querySelectorAll('.throne-biz-date-range-picker-wrapper').length + ', err=' + /ERR_|无法访问/.test(document.body ? document.body.innerText.slice(0, 300) : '')`, returnByValue: true });
  console.log('poll', k, ':', r.__timeout ? 'TIMEOUT' : r.result?.result?.value);
  if (!r.__timeout && r.result?.result?.value && /^[1-9]/.test(r.result.result.value)) break;
}
ws.close(); process.exit(0);
