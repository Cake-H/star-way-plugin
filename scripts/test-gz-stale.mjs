// 在过夜旧页面上用 harness 重放 工作类型 assignment（value=实习）——验证主世界合成点击是否还能开弹层
import fs from 'node:fs';
const harness = fs.readFileSync('test/apply-harness.js', 'utf8');
const txt = fs.readFileSync(process.env.TEMP + '/plan2.txt', 'utf8');
const parts = txt.split('====NEXT====').filter(s => s.trim());
const last = JSON.parse(parts[parts.length - 1]);
const gz = last.data.result.assignments.find(a => a.value === '实习');
console.log('assignment found:', !!gz, 'selector tail:', (gz.selector || '').slice(-55));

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
await send('Runtime.evaluate', { expression: harness, returnByValue: true });
const expr = `(async () => {
  const a = ${JSON.stringify(JSON.stringify({ ...gz, labelText: '工作类型' }))};
  const items = Array.from(document.querySelectorAll('.mtd-form-item'));
  const item = items.find(i => i.querySelector('.label')?.textContent.includes('工作类型'));
  if (item) item.querySelectorAll('[data-sa-filled]').forEach(e => e.removeAttribute('data-sa-filled'));
  const t0 = Date.now();
  const ok = await window.__applyAPI.applyOneAssignmentAsync(JSON.parse(a));
  const l = item && item.querySelector('.mtd-select .mtd-select-filter-label');
  const committed = l && !l.classList.contains('mtd-select-filter-hint') ? l.textContent.trim() : '(hint)';
  const openNow = Array.from(document.querySelectorAll('.mtd-select-popup-wrapper')).filter(w => getComputedStyle(w).display !== 'none').length;
  return JSON.stringify({ok, ms: Date.now() - t0, committed, openNow});
})()`;
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
console.log('harness GZ on stale page:', JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails));
ws.close();
