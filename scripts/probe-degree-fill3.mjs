// 学历诊断：先填专业满足级联，再填学历，观察是否走到点击路径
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

// 事件监控
await evalJs(`
  window.__evlog = [];
  ['pointerdown','mousedown','click'].forEach(type => document.addEventListener(type, (e) => {
    const n = e.target;
    const p = n instanceof Element ? (n.tagName + '.' + String(n.className||'').split(' ').slice(0,2).join('.') + '«' + (n.textContent||'').trim().slice(0,14) + '»') : '';
    window.__evlog.push(Date.now() + ' ' + type + ' ' + p);
  }, true));
  'on'
`);

// 先填专业（纯文本）→ 满足教育级联 maxRank>=30
const majorRes = await evalJs(`
  (async () => {
    const page = window.__applyAPI.collectPageFormSnapshot();
    const f = page.fields.find(x => (x.labelText||'').trim() === '专业');
    if (!f) return 'no 专业 field';
    const asm = { selector: f.selector, labelText: '专业', value: '计算机科学与技术', interactionMode: f.interactionMode };
    const r = await window.__applyAPI.applyOneAssignmentAsync(asm);
    return 'major=' + JSON.stringify(r);
  })()
`, true);
console.log(majorRes);

const degreeVal = `(() => { const it = document.querySelector('#formily-item-degree'); const s = it && it.querySelector('[class*="select__selector"]'); return s ? (s.textContent||'').replace(/\\s+/g,'') : '?'; })()`;
console.log('degree before:', await evalJs(degreeVal));

// 再填学历
const r = await evalJs(`
  (async () => {
    const page = window.__applyAPI.collectPageFormSnapshot();
    const f = page.fields.find(x => (x.labelText||'').trim() === '学历');
    if (!f) return 'no 学历 field';
    const asm = {
      selector: f.selector, labelText: '学历', value: '本科',
      interactionMode: f.interactionMode, compoundSegment: f.compoundSegment,
      optionLabelsSample: f.optionLabelsSample, clientFieldKey: f.clientFieldKey,
      fallbackValues: ['学士'],
    };
    const res = await window.__applyAPI.applyOneAssignmentAsync(asm);
    return JSON.stringify({ snap: { sel: f.selector, mode: f.interactionMode }, res });
  })()
`, true);
console.log('degree apply:', r);
console.log('degree after:', await evalJs(degreeVal));
console.log('=== EVENTS (degree window) ===');
const ev = await evalJs(`(window.__evlog||[]).slice(-30).join('\\n')`);
console.log(ev);
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
