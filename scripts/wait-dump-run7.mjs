// 等 run7 结束（popup 按钮恢复可用）→ 落盘 __wrap + __clicks + 全字段状态
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const popup = list.find((x) => (x.url || '').includes('popup.html'));
const page = list.find((x) => (x.url || '').includes('zhaopin.meituan.com'));

const wsP = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsP.onopen = res; wsP.onerror = rej; });
let idP = 0;
const pendingP = new Map();
wsP.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pendingP.has(m.id)) { pendingP.get(m.id)(m); pendingP.delete(m.id); }
};
const sendP = (method, params) => new Promise((res) => {
  const i = ++idP;
  pendingP.set(i, res);
  wsP.send(JSON.stringify({ id: i, method, params }));
});

// 等按钮恢复（最长 6 分钟）
let done = false;
for (let i = 0; i < 72; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const r = await sendP('Runtime.evaluate', { expression: `
    (function(){
      const btn = document.querySelector('#btn-smart-fill');
      return btn ? 'disabled=' + btn.disabled : 'gone';
    })()
  `, returnByValue: true });
  const v = String(r.result?.result?.value || '');
  if (i % 6 === 0) console.log('poll', i * 5 + 's:', v);
  if (v === 'disabled=false') { done = true; console.log('RUN FINISHED at ~' + i * 5 + 's'); break; }
  if (v === 'gone') break;
}
if (!done) console.log('still running after wait window');

// 落盘页面侧数据
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 1000;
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
    const wrap = window.__wrap || [];
    const clicks = window.__clicks || [];
    const t0 = wrap.length ? Number(wrap[0].split(' ')[0]) : Date.now();
    const rel = (l) => { const ts = Number(l.split(' ')[0]); return '+' + (ts - t0) + 'ms ' + l.slice(String(ts).length + 1); };
    // 全字段状态
    const items = Array.from(document.querySelectorAll('.mtd-form-item'));
    const fields = items.map(it => {
      const lab = it.querySelector('.label');
      const name = lab ? lab.textContent.trim().replace(/[\\s*]/g, '').slice(0, 12) : '?';
      const err = it.querySelector('[data-sa-af-ring]') ? 'ERR' : '';
      const marked = it.querySelector('[data-sa-filled]') ? 'OK' : '';
      const inp = it.querySelector('input, textarea');
      const fl = it.querySelector('.mtd-select-filter-label');
      const sel = fl && !fl.classList.contains('mtd-select-filter-hint') ? fl.textContent.trim().slice(0, 20) : '';
      const v = inp && inp.value ? String(inp.value).slice(0, 20) : sel;
      return [name, v, marked, err].filter(Boolean).join(' | ');
    });
    return '=== FIELDS (\\n' + fields.join('\\n') + '\\n)\\n=== WRAP (' + wrap.length + '):\\n' + wrap.map(rel).join('\\n') + '\\n=== CLICKS (' + clicks.length + '):\\n' + clicks.map(rel).join('\\n');
  })()
`, returnByValue: true });
const v = r.result?.result?.value;
if (v) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.TEMP + '/run7-dump.txt', v);
  console.log('dumped to %TEMP%/run7-dump.txt len=' + v.length);
  // 打印字段状态部分
  console.log(v.split('=== WRAP')[0]);
} else {
  console.log('EXC:', JSON.stringify(r.result?.exceptionDetails).slice(0, 400));
}
ws.close();
wsP.close();
