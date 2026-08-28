// 用 run3 捕获的 plan 重放 order 3~12（学校→工作类型），复现真实顺序上下文
import fs from 'node:fs';
const txt = fs.readFileSync(process.env.TEMP + '/plan2.txt', 'utf8');
const parts = txt.split('====NEXT====').filter(s => s.trim());
const last = JSON.parse(parts[parts.length - 1]);
const assignments = last.data.result.assignments.filter(a => a.order >= 3 && a.order <= 12);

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
const expr = `(async () => {
  const assignments = ${JSON.stringify(assignments)};
  const t0 = Date.now();
  const r = await window.__applyAPI.applyAutofillAssignmentsProgressive(assignments, { stepDelayMs: 320, pauseBeforeWriteMs: 120, pauseAfterWriteMs: 90 });
  const out = { ms: Date.now() - t0, applied: r.applied, skipped: r.skipped };
  const items = Array.from(document.querySelectorAll('.mtd-form-item'));
  const read = (kw) => {
    const item = items.find(i => i.querySelector('.label')?.textContent.includes(kw));
    const l = item?.querySelector('.mtd-select .mtd-select-filter-label');
    return l && !l.classList.contains('mtd-select-filter-hint') ? l.textContent.trim() : '(hint)';
  };
  out.school = read('学校名称');
  out.college = read('学院名称');
  out.major = read('专业名称');
  out.workType = read('工作类型');
  out.company = read('公司名称');
  return JSON.stringify(out);
})()`;
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
console.log(JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description ?? r.result?.exceptionDetails));
ws.close();
