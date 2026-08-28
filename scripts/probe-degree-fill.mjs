// harness 注入 + 单字段「学历=本科」填入观察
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
  if (r.result?.exceptionDetails) return 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400);
  return r.result?.result?.value;
};

// 前台保持
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const wsB = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsB.onopen = res; wsB.onerror = rej; });
let idB = 900;
const pendingB = new Map();
wsB.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pendingB.has(m.id)) { pendingB.get(m.id)(m); pendingB.delete(m.id); } };
const sendB = (method, params) => new Promise((res) => { const i = ++idB; pendingB.set(i, res); wsB.send(JSON.stringify({ id: i, method, params })); });
const keeper = setInterval(() => { sendB('Target.activateTarget', { targetId: t.id }).catch(() => {}); }, 8000);
await sendB('Target.activateTarget', { targetId: t.id });

// 注入 harness
const code = fs.readFileSync('test/apply-harness.js', 'utf8');
await send('Runtime.evaluate', { expression: code });
console.log('harness:', await evalJs(`typeof window.__applyAPI`));

// 事件监控
await evalJs(`
  window.__evlog = [];
  ['pointerdown','mousedown','click'].forEach(type => document.addEventListener(type, (e) => {
    const p = e.composedPath().map(n => n instanceof Element ? (n.tagName + '.' + String(n.className||'').split(' ')[0]) : '').filter(Boolean).slice(0,3).join('<');
    window.__evlog.push(Date.now() + ' ' + type + ' ' + p.slice(0, 110));
  }, true));
  'on'
`);

const degreeVal = `(() => { const it = document.querySelector('#formily-item-degree'); const s = it && it.querySelector('[class*="select__selector"]'); return s ? (s.textContent||'').replace(/\\s+/g,'') : '?'; })()`;
console.log('degree before:', await evalJs(degreeVal));

// 单字段填入
const r = await evalJs(`
  (async () => {
    const a = window.__applyAPI.assignmentForLabel ? null : null;
    const asg = window.__applyAPI.buildForLabel ? null : null;
    const asm = window.__applyAPI.assignmentForLabel ? window.__applyAPI.assignmentForLabel('学历', '本科') : null;
    if (!asm) return 'no assignment built';
    asm.interactionMode = 'combobox_typeahead';
    const res = await window.__applyAPI.applyOneAssignmentAsync(asm);
    return JSON.stringify(res).slice(0, 200);
  })()
`, true);
console.log('apply result:', r);
console.log('degree after:', await evalJs(degreeVal));
const ev = await evalJs(`(window.__evlog||[]).slice(-40).join('\\n')`);
console.log('=== EVENTS ===');
console.log(ev);
clearInterval(keeper);
ws.close(); wsB.close();
