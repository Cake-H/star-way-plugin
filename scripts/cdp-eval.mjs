// 连接任意 CDP target（page/iframe/service_worker）执行表达式
// 用法: node scripts/cdp-eval.mjs <urlMatch> <jsExpression>
const [, , urlMatch, expr] = process.argv;
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((t) => (t.url || '').includes(urlMatch));
if (!t) { console.error('target not found for ' + urlMatch); process.exit(1); }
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
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
if (r.result?.exceptionDetails) {
  console.log('EXC: ' + JSON.stringify(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text));
} else {
  const v = r.result?.result?.value;
  console.log(typeof v === 'string' ? v : JSON.stringify(v));
}
ws.close();
