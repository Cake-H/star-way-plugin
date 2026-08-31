// 整页 navigate 重启 SPA 路由，轮询表单恢复
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 20000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const wsB = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsB.onopen = res; wsB.onerror = rej; });
let idB = 0; const pendingB = new Map();
wsB.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pendingB.has(m.id)) { pendingB.get(m.id)(m); pendingB.delete(m.id); } };
const sendB = (method, params) => new Promise((res) => {
  const i = ++idB; pendingB.set(i, res);
  wsB.send(JSON.stringify({ id: i, method, params }));
});
await sendB('Target.activateTarget', { targetId: t.id });
await send('Page.enable');
// 先去首页再回编辑页，强制 SPA 完整重走路由
await send('Page.navigate', { url: 'https://jobs.bytedance.com/campus' });
await new Promise((r2) => setTimeout(r2, 8000));
await sendB('Target.activateTarget', { targetId: t.id }).catch(() => {});
await send('Page.navigate', { url: 'https://jobs.bytedance.com/campus/resume/edit' });
let ok = false;
for (let k = 0; k < 15; k++) {
  await new Promise((r2) => setTimeout(r2, 5000));
  await sendB('Target.activateTarget', { targetId: t.id }).catch(() => {});
  const r = await send('Runtime.evaluate', { expression: `document.querySelectorAll('input').length + '|' + (document.body ? document.body.innerHTML.length : -1)`, returnByValue: true });
  const v = r.__timeout ? 'TIMEOUT' : r.result?.result?.value;
  console.log('poll', k, ':', v);
  if (v && /^([1-9]\d+)\|/.test(v)) { ok = true; break; }
}
console.log(ok ? 'FORM BACK' : 'STILL DEAD');
ws.close(); wsB.close(); process.exit(ok ? 0 : 1);
