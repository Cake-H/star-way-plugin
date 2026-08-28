// 重装采样器（聚焦工作类型）→ 等 run7 真正结束 → 落盘
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find((x) => (x.url || '').includes('zhaopin.meituan.com'));
const popup = list.find((x) => (x.url || '').includes('popup.html'));

const ws = new WebSocket(page.webSocketDebuggerUrl);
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

await send('Runtime.evaluate', { expression: `
  window.__wrap2 = [];
  clearInterval(window.__wrap2Timer);
  window.__wrap2Timer = setInterval(() => {
    try {
      const ws = Array.from(document.querySelectorAll('.mtd-select-popup-wrapper'));
      const open = ws.filter(w => getComputedStyle(w).display !== 'none');
      const opts = open.length ? Array.from(open[0].querySelectorAll('.mtd-select-item-content')).map(o => (o.textContent||'').trim()).slice(0,4).join('/') : '';
      const items = Array.from(document.querySelectorAll('.mtd-form-item'));
      const gi = items.find(i => i.querySelector('.label') && i.querySelector('.label').textContent.includes('工作类型'));
      const gl = gi && gi.querySelector('.mtd-select-filter-label');
      const glab = gl && !gl.classList.contains('mtd-select-filter-hint') ? gl.textContent.trim() : '(hint)';
      const ginp = gi && gi.querySelector('.mtd-select input');
      window.__wrap2.push(Date.now() + ' open=' + open.length + (opts ? ' [' + opts + ']' : '') + ' gzLab=' + glab + ' gzIn=' + JSON.stringify(ginp ? ginp.value : '?'));
    } catch (e) {}
  }, 150);
  'sampler3 on'
`, returnByValue: true }).then(r => console.log('sampler:', r.result?.result?.value));

// 等结束
const wsP = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsP.onopen = res; wsP.onerror = rej; });
let idP = 500;
const pendingP = new Map();
wsP.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pendingP.has(m.id)) { pendingP.get(m.id)(m); pendingP.delete(m.id); }
};
const sendP = (params) => new Promise((res) => {
  const i = ++idP;
  pendingP.set(i, res);
  wsP.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params }));
});
for (let i = 0; i < 90; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const r = await sendP({ expression: `(function(){ const b = document.querySelector('#btn-smart-fill'); return b ? 'disabled=' + b.disabled : 'gone'; })()`, returnByValue: true });
  const v = String(r.result?.result?.value || '');
  if (v === 'disabled=false') { console.log('RUN FINISHED after extra ~' + i * 5 + 's'); break; }
  if (v === 'gone') { console.log('popup gone'); break; }
  if (i === 89) console.log('STILL RUNNING');
}

// 落盘
const r = await send('Runtime.evaluate', { expression: `
  (function(){
    clearInterval(window.__wrap2Timer);
    const w2 = window.__wrap2 || [];
    const clicks = window.__clicks || [];
    const t0 = clicks.length ? Number(clicks[0].split(' ')[0]) : (w2.length ? Number(w2[0].split(' ')[0]) : 0);
    const rel = (l) => { const ts = Number(l.split(' ')[0]); return '+' + (ts - t0) + 'ms ' + l.slice(String(ts).length + 1); };
    const items = Array.from(document.querySelectorAll('.mtd-form-item'));
    const fields = items.map(it => {
      const lab = it.querySelector('.label');
      const name = lab ? lab.textContent.trim().replace(/[\\s*]/g, '').slice(0, 12) : '?';
      const err = it.querySelector('[data-sa-af-ring]') ? 'ERR' : '';
      const marked = it.querySelector('[data-sa-filled]') ? 'OK' : '';
      const inp = it.querySelector('input, textarea');
      const fl = it.querySelector('.mtd-select-filter-label');
      const sel = fl && !fl.classList.contains('mtd-select-filter-hint') ? fl.textContent.trim().slice(0, 20) : '';
      const v = inp && inp.value ? String(inp.value).slice(0, 24) : sel;
      return [name, v, marked, err].filter(Boolean).join(' | ');
    });
    return '=== FIELDS:\\n' + fields.join('\\n') + '\\n=== WRAP2 (' + w2.length + '):\\n' + w2.map(rel).join('\\n') + '\\n=== CLICKS (' + clicks.length + '):\\n' + clicks.map(rel).join('\\n');
  })()
`, returnByValue: true });
const v = r.result?.result?.value;
if (v) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.TEMP + '/run7-final.txt', v);
  console.log('dumped run7-final.txt len=' + v.length);
  console.log(v.split('=== WRAP2')[0]);
}
ws.close();
wsP.close();
