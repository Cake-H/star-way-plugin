// 读取页面上所有 ud 日期区间的当前值
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params })); });
const r = await send({ expression: `(() => {
  const out = [];
  document.querySelectorAll('.throne-biz-date-range-picker-wrapper').forEach((w) => {
    const inputs = w.querySelectorAll('input');
    if (inputs.length < 2) return;
    const card = w.closest('[id^="formily-item"]');
    const rc = w.getBoundingClientRect();
    out.push((card ? card.id : '?') + ' | start=' + (inputs[0].value || '(空)') + ' end=' + (inputs[1].value || '(空)') + ' | h=' + Math.round(rc.height) + ' top=' + Math.round(rc.top + window.scrollY));
  });
  return out.join('\\n');
})()`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r).slice(0, 300));
ws.close(); process.exit(0);
