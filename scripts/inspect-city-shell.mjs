const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, 10000); });
const r = await send('Runtime.evaluate', { expression: `(() => {
  const out = [];
  // 城市字段
  const city = document.querySelector('[data-form-field-id*="city"], [data-form-field-id*="location"], [data-form-field-id*="expect"]');
  document.querySelectorAll('[data-form-field-id]').forEach((n) => out.push('fid=' + n.getAttribute('data-form-field-id')));
  const shell = city ? city.closest('.ud__select') || city.querySelector('.ud__select') : null;
  out.push('cityShellCls=' + (shell ? shell.className : '?'));
  return out.join('\\n');
})()`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 300));
ws.close(); process.exit(0);
