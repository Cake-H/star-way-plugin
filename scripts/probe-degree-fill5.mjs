// 级联顺序诊断：学校→学院→专业→学历，观察学历步骤的事件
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
console.log('harness:', await evalJs(`typeof window.__applyAPI`));

await evalJs(`
  window.__evlog = [];
  ['pointerdown','mousedown','click'].forEach(type => document.addEventListener(type, (e) => {
    const n = e.target;
    const p = n instanceof Element ? (n.tagName + '.' + String(n.className||'').split(' ').slice(0,2).join('.') + '«' + (n.textContent||'').trim().slice(0,14) + '»') : '';
    window.__evlog.push(Date.now() + ' ' + type + ' ' + p);
  }, true));
  'on'
`);

const step = async (label, value, extra = '') => {
  const before = await evalJs(`(window.__evlog||[]).length`);
  const r = await evalJs(`
    (async () => {
      const asm = window.__applyAPI.assignmentForLabel(${JSON.stringify(label)}, ${JSON.stringify(value)} ${extra ? ', ' + extra : ''});
      if (!asm) return 'no field';
      const res = await window.__applyAPI.applyOneAssignmentAsync(asm);
      return 'res=' + JSON.stringify(res);
    })()
  `, true);
  const after = await evalJs(`(window.__evlog||[]).length`);
  console.log(`[${label}] ${r}  events ${before}→${after}`);
  return r;
};

await step('学校名称', '江苏科技大学');
await step('学院', '计算机学院');
await step('专业', '计算机科学与技术');
await step('学历', '本科', `{ fallbackValues: ['学士'] }`);
await step('学历类型', '全日制');

const vals = await evalJs(`
  (function(){
    const pick = (id) => { const it = document.querySelector('#formily-item-' + id); if (!it) return '?'; const s = it.querySelector('[class*="select__selector"]'); const inp = it.querySelector('input:not([readonly]), textarea'); return s ? (s.textContent||'').replace(/\\s+/g,'') : (inp ? inp.value : '?'); };
    return JSON.stringify({ school: pick('school'), degree: pick('degree'), edutype: pick('education_type'), major: pick('field_of_study') });
  })()
`);
console.log('values:', vals);
console.log('=== EVENTS (last 40) ===');
console.log(await evalJs(`(window.__evlog||[]).slice(-40).join('\\n')`));
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
