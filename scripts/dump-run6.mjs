// run6 结果回收：__clicks（事件落点）+ __wrap（全部弹层实例状态变化）+ 工作类型当前态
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
  (function(){
    clearInterval(window.__wrapTimer);
    const clicks = (window.__clicks || []).slice(0, 200);
    const wrap = window.__wrap || [];
    const t0 = wrap.length ? Number(wrap[0].split(' :: ')[0]) : (clicks.length ? Number(clicks[0].split(' ')[0]) : 0);
    const rel = (l) => { const ts = Number(l.split(' ')[0]); return '+' + (ts - t0) + 'ms ' + l.slice(String(ts).length + 1); };
    const items = Array.from(document.querySelectorAll('.mtd-form-item'));
    const item = items.find(i => i.querySelector('.label') && i.querySelector('.label').textContent.includes('工作类型'));
    let gz = 'no item';
    if (item) {
      const l = item.querySelector('.mtd-select .mtd-select-filter-label');
      const label = l && !l.classList.contains('mtd-select-filter-hint') ? l.textContent.trim() : '(hint)';
      const err = item.querySelector('[data-sa-af-ring]') ? 'ERR-RING' : '';
      const marked = item.querySelector('[data-sa-filled]') ? 'FILLED' : '';
      gz = 'label=' + label + ' ' + err + ' ' + marked;
    }
    return '=== GZ NOW: ' + gz + '\\n=== WRAPPERS (' + wrap.length + ' changes):\\n' +
      wrap.slice(-80).map(rel).join('\\n') +
      '\\n=== CLICKS (' + clicks.length + '):\\n' + clicks.map(rel).join('\\n');
  })()
`, returnByValue: true });
const v = r.result?.result?.value;
if (v) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.TEMP + '/run6-dump.txt', v);
  console.log(v.slice(0, 3000));
  console.log('... full dump at %TEMP%/run6-dump.txt, len=' + v.length);
} else {
  console.log('EXC:', JSON.stringify(r.result?.exceptionDetails).slice(0, 500));
}
ws.close();
