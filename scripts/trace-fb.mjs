// 并行观察：跑 fb 路径测试的同时，每 250ms 采样弹层/输入/label 状态
import fs from 'node:fs';
const txt = fs.readFileSync(process.env.TEMP + '/plan2.txt', 'utf8');
const parts = txt.split('====NEXT====').filter(s => s.trim());
const last = JSON.parse(parts[parts.length - 1]);
const school = last.data.result.assignments.find(a => a.order === 3);
const a2 = { ...school, value: '不存在的大学xyz', fallbackValues: ['江苏科技大学'], labelText: '学校名称' };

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

// 清标记 + 安装采样器
await send('Runtime.evaluate', { expression: `
  document.querySelectorAll('[data-sa-filled]').forEach(e => e.removeAttribute('data-sa-filled'));
  window.__trace = [];
  const items = Array.from(document.querySelectorAll('.mtd-form-item'));
  const item = items.find(i => i.querySelector('.label')?.textContent.includes('学校名称'));
  window.__schoolHost = item.querySelector('.mtd-select');
  window.__schoolInput = window.__schoolHost.querySelector('input');
  window.__traceTimer = setInterval(() => {
    const p = document.querySelector('.mtd-select-popup-wrapper');
    const vis = p && getComputedStyle(p).display !== 'none';
    const opts = vis ? Array.from(p.querySelectorAll('.mtd-select-item-content')).map(o => (o.textContent||'').trim()).slice(0,4) : [];
    const l = window.__schoolHost.querySelector('.mtd-select-filter-label');
    const label = l && !l.classList.contains('mtd-select-filter-hint') ? l.textContent.trim() : '(hint)';
    window.__trace.push([Date.now(), vis ? 'OPEN' : 'closed', JSON.stringify(window.__schoolInput.value), label, opts.join('/')].join(' | '));
  }, 250);
  'sampler on'
`, returnByValue: true });

// 跑 fb 测试
const expr = `(async () => {
  const a = ${JSON.stringify(JSON.stringify(a2))};
  const t0 = Date.now();
  const ok = await window.__applyAPI.applyOneAssignmentAsync(JSON.parse(a));
  return JSON.stringify({ok, ms: Date.now() - t0});
})()`;
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
console.log('result:', JSON.stringify(r.result?.result?.value));

// 收采样
const r2 = await send('Runtime.evaluate', { expression: `
  clearInterval(window.__traceTimer);
  const t0 = window.__trace[0] ? Number(window.__trace[0].split(' | ')[0]) : 0;
  window.__trace.map(l => { const p = l.split(' | '); return '+' + (Number(p[0]) - t0) + 'ms ' + p.slice(1).join(' | '); }).join('\\n')
`, returnByValue: true });
console.log(r2.result?.result?.value);
ws.close();
