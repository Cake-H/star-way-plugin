// 提取工作类型采样 trace（状态去重 + 焦点行）
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((t) => (t.url || '').includes('zhaopin.meituan.com'));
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
const expr = `(function(){
  clearInterval(window.__traceTimer);
  const lines = window.__trace || [];
  if (!lines.length) return 'empty';
  const t0 = Number(lines[0].split(' ')[0]);
  const out = [];
  let lastSig = '';
  for (const l of lines) {
    const p = l.split(' ');
    const sig = p.slice(1, 4).join(' ');
    const focused = l.indexOf('ae=INPUT=GZ-INPUT') >= 0;
    if (sig !== lastSig || focused) {
      out.push('+' + (Number(p[0]) - t0) + 'ms ' + p.slice(1).join(' '));
      lastSig = sig;
    }
  }
  return out.join('\\n');
})()`;
const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
if (r.result?.exceptionDetails) console.log('EXC:', JSON.stringify(r.result.exceptionDetails).slice(0, 400));
else console.log(r.result?.result?.value);
ws.close();
