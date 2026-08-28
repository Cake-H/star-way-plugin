// 通用页面脚本执行器：node scripts/run-page-js.mjs <page-js文件> [url关键词]
const fs = await import('node:fs');
const file = process.argv[2];
const urlKey = process.argv[3] || 'jobs.bytedance.com';
const expr = fs.readFileSync(file, 'utf8');

const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes(urlKey) && x.type === 'page');
if (!t) { console.log('no tab for', urlKey); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
// 防后台节流
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const wsB = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsB.onopen = res; wsB.onerror = rej; });
let idB = 900;
const pendingB = new Map();
wsB.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pendingB.has(m.id)) { pendingB.get(m.id)(m); pendingB.delete(m.id); } };
const sendB = (method, params) => new Promise((res) => { const i = ++idB; pendingB.set(i, res); wsB.send(JSON.stringify({ id: i, method, params })); });
const keeper = setInterval(() => { sendB('Target.activateTarget', { targetId: t.id }).catch(() => {}); }, 8000);
await sendB('Target.activateTarget', { targetId: t.id });

const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
if (r.result?.exceptionDetails) console.log('EXC:', JSON.stringify(r.result.exceptionDetails).slice(0, 800));
else console.log(r.result?.result?.value);
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
