// 读取 popup __planLog 并落盘
import fs from 'node:fs';
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((t) => (t.url || '').includes('popup.html'));
if (!t) { console.error('no popup target'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params) => new Promise((res) => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
const r = await send('Runtime.evaluate', {
  expression: `(window.__planLog || []).map(e => e.body).join('\\n====NEXT====\\n')`,
  returnByValue: true,
});
if (r.result?.exceptionDetails) {
  console.log('EXC:', JSON.stringify(r.result.exceptionDetails).slice(0, 500));
} else {
  const body = r.result?.result?.value || '';
  const out = (process.env.TEMP || '.') + '/plan2.txt';
  fs.writeFileSync(out, body);
  console.log('saved', body.length, 'chars ->', out);
}
ws.close();
