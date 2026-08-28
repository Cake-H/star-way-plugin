// 学校字段实证：harness 填 江苏科技大学，抓 [sa-dd] 日志
const fs = await import('node:fs');
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no bytedance tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
const consoleLines = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled') {
    const txt = (m.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
    if (txt.includes('[sa-dd]') || txt.includes('[sa-cs]')) consoleLines.push(txt);
  }
};
const send = (method, params) => new Promise((res) => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
await send('Runtime.enable', {}); console.log('[p] runtime enabled');
const evalJs = async (expression, awaitPromise = false) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.result?.exceptionDetails) return 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 600);
  return r.result?.result?.value;
};
// 防后台节流
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const wsB = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsB.onopen = res; wsB.onerror = rej; });
let idB = 900;
const pendingB = new Map();
wsB.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pendingB.has(m.id)) { pendingB.get(m.id)(m); pendingB.delete(m.id); } };
const sendB = (method, params) => new Promise((res) => { const i = ++idB; pendingB.set(i, res); wsB.send(JSON.stringify({ id: i, method, params })); });
const keeper = setInterval(() => { sendB('Target.activateTarget', { targetId: t.id }).catch(() => {}); }, 8000);
await sendB('Target.activateTarget', { targetId: t.id });

const code = fs.readFileSync('test/apply-harness.js', 'utf8');
console.log('[p] injecting harness', code.length); await send('Runtime.evaluate', { expression: code }); console.log('[p] harness injected');
await new Promise((r) => setTimeout(r, 300));
consoleLines.length = 0; // 丢掉历史回放，只看本次 apply 的日志

const which = process.argv[2] || '学校名称';
const value = process.argv[3] || '江苏科技大学';
console.log('[p] applying...'); console.log('apply:', await evalJs(`
  (async () => {
    const asm = window.__applyAPI.assignmentForLabel(${JSON.stringify(which)}, ${JSON.stringify(value)});
    if (!asm) return 'no field';
    return JSON.stringify(await window.__applyAPI.applyOneAssignmentAsync(asm));
  })()
`, true));

console.log('school shown:', await evalJs(`(() => { const it = document.querySelector('#formily-item-school'); const s = it && it.querySelector('[class*="select__selector"]'); return s ? (s.textContent||'').replace(/\\s+/g,'') : '?'; })()`));
console.log('=== sa-dd LOGS ===');
console.log(consoleLines.join('\n'));
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
