// 看字节页当前内容
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const tab = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!tab) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 20000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const r = await send('Runtime.evaluate', { expression: `JSON.stringify({
  url: location.href,
  title: document.title,
  body: document.body ? document.body.innerText.slice(0, 200) : null,
  scripts: document.scripts.length,
  readyState: document.readyState,
})`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result).slice(0, 300));
ws.close(); process.exit(0);
