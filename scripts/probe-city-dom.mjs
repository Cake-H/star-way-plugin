// city 字段 DOM 结构核查
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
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
const r = await send('Runtime.evaluate', { expression: `
  (function(){
    const els = Array.from(document.querySelectorAll('[data-form-field-id="preferred_city_list"]'));
    return els.map((el, i) => {
      const r = el.getBoundingClientRect();
      const item = el.closest('[id^="formily-item-"]');
      const lab = item ? item.querySelector('label') : null;
      const innerInput = el.matches('input') ? el : el.querySelector('input');
      return {
        i, tag: el.tagName, cls: String(el.className||'').slice(0,60),
        visible: r.width > 0 && r.height > 0,
        formilyItem: item ? item.id : null,
        label: lab ? (lab.textContent||'').replace(/\\s+/g,'') : null,
        innerInput: innerInput ? innerInput.className.slice(0,50) + ' role=' + innerInput.getAttribute('role') + ' ro=' + innerInput.readOnly : null,
      };
    });
  })()
`, returnByValue: true });
console.log(JSON.stringify(r.result?.result?.value, null, 1));
ws.close();
process.exit(0);
