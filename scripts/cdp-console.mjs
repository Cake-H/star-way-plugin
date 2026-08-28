// 订阅页面 console（含 content script 隔离世界的日志），按持续时间收集
// 用法: node scripts/cdp-console.mjs <urlMatch> <durationSec> [containsFilter]
const [, , urlMatch, durSec, filter] = process.argv;
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((t) => (t.url || '').includes(urlMatch));
if (!t) { console.error('target not found'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const send = (method, params) => {
  ws.send(JSON.stringify({ id: ++id, method, params }));
};
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.method === 'Runtime.consoleAPICalled') {
    const text = (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
    if (!filter || text.includes(filter)) {
      console.log(new Date().toISOString().slice(11, 19), text);
    }
  }
};
send('Runtime.enable');
await new Promise((r) => setTimeout(r, Number(durSec) * 1000));
ws.close();
