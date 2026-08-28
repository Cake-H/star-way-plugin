// 学历单字段：progressive 路径拿 fieldResults 诊断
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

const code = fs.readFileSync('test/apply-harness.js', 'utf8');
await send('Runtime.evaluate', { expression: code });

// 先看快照里「学历」字段长什么样
const f = await evalJs(`
  (function(){
    const page = window.__applyAPI.collectPageFormSnapshot();
    const fs = page.fields.filter(x => (x.labelText||'').includes('学历'));
    return JSON.stringify(fs.map(x => ({
      label: x.labelText, sel: (x.selector||'').slice(-50), mode: x.interactionMode,
      seg: x.compoundSegment, key: x.clientFieldKey, opts: x.optionLabelsSample,
    })), null, 1).slice(0, 1500);
  })()
`);
console.log('snapshot 学历 fields:', f);

const r = await evalJs(`
  (async () => {
    const page = window.__applyAPI.collectPageFormSnapshot();
    const f = page.fields.find(x => (x.labelText||'').trim() === '学历');
    if (!f) return 'field not in snapshot';
    const asm = {
      selector: f.selector, labelText: '学历', value: '本科',
      interactionMode: f.interactionMode, compoundSegment: f.compoundSegment,
      optionLabelsSample: f.optionLabelsSample, clientFieldKey: f.clientFieldKey,
    };
    const res = await window.__applyAPI.applyAutofillAssignmentsProgressive([asm], { stepDelayMs: 10, pauseBeforeWriteMs: 10, pauseAfterWriteMs: 10 });
    return JSON.stringify(res).slice(0, 800);
  })()
`, true);
console.log('progressive result:', r);
const dv = await evalJs(`(() => { const it = document.querySelector('#formily-item-degree'); const s = it && it.querySelector('[class*="select__selector"]'); return s ? (s.textContent||'').replace(/\\s+/g,'') : '?'; })()`);
console.log('degree shown:', JSON.stringify(dv));
clearInterval(keeper);
ws.close(); wsB.close();
