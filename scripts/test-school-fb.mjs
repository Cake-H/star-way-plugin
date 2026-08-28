// 注入 harness 并用 run3 plan 的学校 assignment（val=大学 fb=江苏科技大学）测试 fb 路径
import fs from 'node:fs';
const harness = fs.readFileSync('test/apply-harness.js', 'utf8');
const txt = fs.readFileSync(process.env.TEMP + '/plan2.txt', 'utf8');
const parts = txt.split('====NEXT====').filter(s => s.trim());
const last = JSON.parse(parts[parts.length - 1]);
const school = last.data.result.assignments.find(a => a.order === 3);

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
  const a = ${JSON.stringify(school)};
  a.labelText = '学校名称';
  const t0 = Date.now();
  const ok = await window.__applyAPI.applyOneAssignmentAsync(a);
  const items = Array.from(document.querySelectorAll('.mtd-form-item'));
  const item = items.find(i => i.querySelector('.label')?.textContent.includes('学校名称'));
  const l = item.querySelector('.mtd-select .mtd-select-filter-label');
  const committed = l && !l.classList.contains('mtd-select-filter-hint') ? l.textContent.trim() : '(hint)';
  return JSON.stringify({ok, ms: Date.now() - t0, committed});
})()`;
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
console.log(JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description ?? r.result?.exceptionDetails));
ws.close();
