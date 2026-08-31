// 诊断：逐步解析 #22（工作）的 date_start/date_end 步，打印解析到的元素身份再应用
const fs = await import('node:fs');
const j = JSON.parse(fs.readFileSync(process.env.TEMP + '/task-final-full.json', 'utf8'));
const asgs = j.data.result.assignments;
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map(); const consoleLines = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled') {
    const txt = (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
    if (txt.includes('[sa')) consoleLines.push(txt);
  }
};
const send = (method, params, timeoutMs = 480000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
await send('Runtime.enable');
await send('Runtime.evaluate', { expression: 'window.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16); "ok"' }, 10000);
const code = fs.readFileSync('test/apply-harness.js', 'utf8');
await send('Runtime.evaluate', { expression: code }, 30000);
await new Promise((r) => setTimeout(r, 300));

consoleLines.length = 0;
const r = await send('Runtime.evaluate', { expression: `(async () => {
  const a = ${JSON.stringify(asgs[21])};
  const out = [];
  const steps = window.__applyAPI.expandAssignmentSteps(a);
  out.push('steps=' + steps.map((s) => s.targetRole + ':' + s.value).join(' | '));
  // 手动登记 peer（模拟批次）
  // 逐步：先打印解析结果再应用
  for (const s of steps) {
    const sel = s.selector;
    const hit = document.querySelector(sel);
    const desc = hit ? ('tag=' + hit.tagName + ' marked=' + hit.hasAttribute('data-sa-filled') + ' val=' + JSON.stringify(hit.value || '') + ' vis=' + (hit.getBoundingClientRect().height > 0)) : 'NULL';
    out.push('step ' + s.targetRole + ' sel-hit: ' + desc);
    const ok = await window.__applyAPI.applyOneAssignmentAsync(s);
    out.push('step ' + s.targetRole + '=' + s.value + ' -> ' + ok);
  }
  const main = document.querySelector(a.selector);
  const sub = document.querySelector(a.subAssignments[0].selector);
  out.push('final: start=' + (main ? JSON.stringify(main.value) : 'NULL') + ' marked=' + (main ? main.hasAttribute('data-sa-filled') : '-') +
    ' | end=' + (sub ? JSON.stringify(sub.value) : 'NULL') + ' marked=' + (sub ? sub.hasAttribute('data-sa-filled') : '-'));
  return out.join('\\n');
})()`, returnByValue: true, awaitPromise: true }, 480000);
console.log(r.__timeout ? 'TIMEOUT' : (r.result?.result?.value ?? ('EXC ' + JSON.stringify(r.result?.exceptionDetails).slice(0, 400))));
console.log('=== logs ===');
console.log(consoleLines.join('\n') || '(no logs)');
ws.close(); process.exit(0);
