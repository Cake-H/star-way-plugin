// 实证：连续两次点「添加」，观察项目卡片增长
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

console.log('before:', await evalJs(`document.querySelectorAll('#formily-item-project_list [class*="apply-form-array-card-content"]').length`));
console.log(await evalJs(`
  (async () => {
    const c = document.getElementById('formily-item-project_list');
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const count = () => c.querySelectorAll('[class*="apply-form-array-card-content"]').length;
    const findBtn = () => Array.from(c.querySelectorAll('button')).find(b => (b.textContent||'').replace(/\\s+/g,'') === '添加');
    const out = [];
    for (let i = 0; i < 2; i++) {
      const btn = findBtn();
      if (!btn) { out.push('click' + i + ': no btn'); break; }
      const before = count();
      btn.click();
      const t0 = Date.now();
      while (Date.now() - t0 < 2500 && count() <= before) await sleep(100);
      out.push('click' + i + ': ' + before + '→' + count() + ' (' + (Date.now() - t0) + 'ms) disabled=' + btn.disabled);
    }
    return out.join('\\n');
  })()
`, true));
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
