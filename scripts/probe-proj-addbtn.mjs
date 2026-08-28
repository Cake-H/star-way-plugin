// 项目模块「添加」按钮实证：列候选按钮 → 点击 → 观察卡片增长
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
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
const evalJs = async (expression, awaitPromise = false) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.result?.exceptionDetails) return 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 500);
  return r.result?.result?.value;
};
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const wsB = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsB.onopen = res; wsB.onerror = rej; });
let idB = 900;
const pendingB = new Map();
wsB.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pendingB.has(m.id)) { pendingB.get(m.id)(m); pendingB.delete(m.id); } };
const sendB = (method, params) => new Promise((res) => { const i = ++idB; pendingB.set(i, res); wsB.send(JSON.stringify({ id: i, method, params })); });
const keeper = setInterval(() => { sendB('Target.activateTarget', { targetId: t.id }).catch(() => {}); }, 8000);
await sendB('Target.activateTarget', { targetId: t.id });

console.log(await evalJs(`
  (function(){
    const c = document.getElementById('formily-item-project_list');
    if (!c) return 'no project_list';
    const cards = c.querySelectorAll('[class*="apply-form-array-card-content"]').length;
    // 列出容器内所有按钮样元素及文本
    const btns = Array.from(c.querySelectorAll('button, [role="button"]')).map(b => {
      const r = b.getBoundingClientRect();
      return (b.className || '').toString().split(' ').slice(0,2).join('.') + ' «' + (b.textContent||'').replace(/\\s+/g,'').slice(0,20) + '» vis=' + (r.width > 0 && r.height > 0);
    });
    return 'cards=' + cards + '\\n' + btns.join('\\n');
  })()
`));
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
