// 用修复后的 harness 走完整渐进路径（含 peer 登记 + 步骤排序）重放 #22 工作 + #26 项目2 日期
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
// rAF 需要窗口处于可见状态：保持目标页激活
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const bws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { bws.onopen = res; bws.onerror = rej; });
let bid = 0; const bpending = new Map();
bws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && bpending.has(m.id)) { bpending.get(m.id)(m); bpending.delete(m.id); } };
const bsend = (method, params) => new Promise((res) => { const i = ++bid; bpending.set(i, res); bws.send(JSON.stringify({ id: i, method, params })); });
await bsend('Target.activateTarget', { targetId: t.id });
const keeper = setInterval(() => { bsend('Target.activateTarget', { targetId: t.id }); }, 5000);
await send('Runtime.enable');
// 窗口被遮挡时 visibilityState=hidden、rAF 不触发，progressive 的 nextPaint 会卡死：
// 打补丁用 setTimeout 兜底（仅验证环境）
await send('Runtime.evaluate', { expression: 'window.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16); "raf patched"' }, 10000);
const code = fs.readFileSync('test/apply-harness.js', 'utf8');
await send('Runtime.evaluate', { expression: code }, 30000);
await new Promise((r) => setTimeout(r, 300));

consoleLines.length = 0;
const r = await send('Runtime.evaluate', { expression: `(async () => {
  const batch = [${JSON.stringify(asgs[21])}, ${JSON.stringify(asgs[25])}];
  const res = await window.__applyAPI.applyAutofillAssignmentsProgressive(batch, { stepDelayMs: 50, pauseBeforeWriteMs: 30, pauseAfterWriteMs: 30 });
  return 'applied=' + res.applied + ' skipped=' + res.skipped + '\\n' + res.fieldResults.map((f) => f.status + '|' + (f.failReason || '-') + '|actual=' + (f.actualValue || '')).join('\\n');
})()`, returnByValue: true, awaitPromise: true }, 480000);
console.log(r.__timeout ? 'TIMEOUT' : (r.result?.result?.value ?? ('EXC ' + JSON.stringify(r.result?.exceptionDetails).slice(0, 400))));
console.log('=== logs ===');
console.log(consoleLines.join('\n') || '(no logs)');
clearInterval(keeper); bws.close(); ws.close(); process.exit(0);
