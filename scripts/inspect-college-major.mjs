const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 15000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const r = await send('Runtime.evaluate', { expression: `(() => {
  const out = [];
  const collegeQ = document.querySelectorAll('[data-form-field-id*="college" i], [data-form-field-id*="department" i], [data-form-field-i18n-name*="学院"]');
  out.push('collegeFields=' + collegeQ.length + ' ' + Array.from(collegeQ).map((n) => n.getAttribute('data-form-field-id') || n.getAttribute('data-form-field-i18n-name')).join(','));
  const majorQ = document.querySelectorAll('[data-form-field-id*="major" i], [data-form-field-id*="field_of_study" i], [data-form-field-i18n-name*="专业"]');
  out.push('majorFields=' + majorQ.length + ' ' + Array.from(majorQ).map((n) => n.getAttribute('data-form-field-id') || n.getAttribute('data-form-field-i18n-name')).join(','));
  // 专业字段当前值
  majorQ.forEach((n) => {
    const item = n.closest('[class*="form-item"], [class*="formily-item"]') || n;
    const inp = item.querySelector('input');
    out.push('major item text=' + (item.textContent || '').replace(/\\s+/g, '').slice(0, 40) + ' inputVal=' + (inp ? inp.value : '?'));
  });
  return out.join('\\n');
})()`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 400));
ws.close(); process.exit(0);
