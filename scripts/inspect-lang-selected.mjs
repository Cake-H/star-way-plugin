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
const r = await send('Runtime.evaluate', { expression: `(() => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const out = [];
  const langNodes = Array.from(document.querySelectorAll('[data-form-field-id="language"]'));
  out.push('language fid nodes=' + langNodes.length);
  langNodes.forEach((n, k) => {
    const r = n.getBoundingClientRect();
    out.push('  node' + k + ' rect=' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' connected=' + n.isConnected);
  });
  const sels = Array.from(document.querySelectorAll('.ud__select__list__item-selected'));
  out.push('selected items total=' + sels.length);
  sels.forEach((o) => {
    const dd = o.closest('.ud__select__dropdown');
    const dr = dd ? dd.getBoundingClientRect() : null;
    out.push('  *' + norm(o.textContent).slice(0, 14) + ' ddRect=' + (dr ? Math.round(dr.top) + ' ' + Math.round(dr.width) + 'x' + Math.round(dr.height) : 'none'));
  });
  return out.join('\\n');
})()`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 400));
ws.close(); process.exit(0);
