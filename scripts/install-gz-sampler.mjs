// 在页面上安装 工作类型 行 + 弹层采样器（真实填入运行期间观察）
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
const r = await send('Runtime.evaluate', { expression: `
  window.__trace = [];
  const items = Array.from(document.querySelectorAll('.mtd-form-item'));
  const item = items.find(i => i.querySelector('.label')?.textContent.includes('工作类型'));
  if (!item) { 'no item'; }
  else {
    const host = item.querySelector('.mtd-select');
    const input = host.querySelector('input');
    window.__traceTimer = setInterval(() => {
      try {
        const p = document.querySelector('.mtd-select-popup-wrapper');
        const vis = p && getComputedStyle(p).display !== 'none';
        const opts = vis ? Array.from(p.querySelectorAll('.mtd-select-item-content')).map(o => (o.textContent||'').trim()).slice(0,5) : [];
        const l = host.querySelector('.mtd-select-filter-label');
        const label = l && !l.classList.contains('mtd-select-filter-hint') ? l.textContent.trim() : '(hint)';
        const ae = document.activeElement;
        const aeDesc = ae ? (ae.tagName + (ae === input ? '=GZ-INPUT' : '')) : '-';
        window.__trace.push([Date.now(), vis ? 'OPEN' : 'closed', 'in=' + JSON.stringify(input.value), 'lab=' + label, 'ae=' + aeDesc, opts.join('/')].join(' '));
      } catch (e) {}
    }, 200);
  }
  'sampler installed'
`, returnByValue: true });
console.log(JSON.stringify(r.result?.result?.value));
ws.close();
