// 诊断字节标签页当前真实内容
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('bytedance') && x.type === 'page');
if (!t) { console.log('no tab; all targets:'); list.forEach((x) => console.log(' -', x.type, (x.url || '').slice(0, 80))); process.exit(1); }
console.log('tab url:', t.url);
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (params, timeoutMs = 15000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const r = await send({ expression: `JSON.stringify({readyState: document.readyState, url: location.href.slice(0,90), title: document.title.slice(0,40), inputs: document.querySelectorAll('input').length, bodyLen: document.body ? document.body.innerHTML.length : -1, text: document.body ? document.body.innerText.slice(0,150) : '(no body)'})`, returnByValue: true });
console.log(r.__timeout ? 'EVAL TIMEOUT (renderer wedged)' : r.result?.result?.value);
ws.close(); process.exit(0);
