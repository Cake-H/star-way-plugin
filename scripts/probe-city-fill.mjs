// 期望工作地点实证：harness 填 深圳，记录全过程事件
const fs = await import('node:fs');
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
  if (r.result?.exceptionDetails) return 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 600);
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

const code = fs.readFileSync('test/apply-harness.js', 'utf8');
await send('Runtime.evaluate', { expression: code });
await evalJs(`
  window.__evlog = [];
  ['pointerdown','mousedown','click'].forEach(type => document.addEventListener(type, (e) => {
    const n = e.target;
    const p = n instanceof Element ? (n.tagName + '.' + String(n.className||'').split(' ').slice(0,2).join('.') + '«' + (n.textContent||'').trim().slice(0,16) + '»') : '';
    window.__evlog.push(Date.now() + ' ' + type + ' ' + p);
  }, true));
  'on'
`);

// 快照里该字段长什么样
console.log(await evalJs(`
  (function(){
    const page = window.__applyAPI.collectPageFormSnapshot();
    const f = page.fields.find(x => (x.labelText||'').includes('期望工作地点'));
    return f ? JSON.stringify({ sel: f.selector, mode: f.interactionMode, sample: (f.optionLabelsSample||[]).slice(0,8) }) : 'not found';
  })()
`));

console.log('apply:', await evalJs(`
  (async () => {
    const asm = window.__applyAPI.assignmentForLabel('期望工作地点', '深圳');
    if (!asm) return 'no field';
    return JSON.stringify(await window.__applyAPI.applyOneAssignmentAsync(asm));
  })()
`, true));

console.log('city shown:', await evalJs(`(() => { const it = document.querySelector('#formily-item-preferred_city_list'); const s = it && it.querySelector('[class*="select__selector"]'); return s ? (s.textContent||'').replace(/\\s+/g,'') : '?'; })()`));
console.log('=== EVENTS ===');
console.log(await evalJs(`(window.__evlog||[]).slice(0, 60).join('\\n')`));
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
