const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, 10000); });
const expr = `(() => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const dds = Array.from(document.querySelectorAll('.ud__select__dropdown'));
  const out = [];
  dds.forEach((dd, i) => {
    const items = Array.from(dd.querySelectorAll('.ud__select__list__item'));
    if (!items.some((o) => norm(o.textContent) === '本科')) return;
    items.forEach((o) => out.push('dd' + i + ' [' + norm(o.textContent).slice(0, 8) + '] cls=' + o.className));
  });
  return out.join('\\n');
})()`;
const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 300));
ws.close(); process.exit(0);
