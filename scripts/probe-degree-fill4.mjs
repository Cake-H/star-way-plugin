// 干净页面诊断：reload → 等表单 → harness 填 专业 → 填 学历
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

await send('Page.reload', { ignoreCache: false });
console.log('reloading...');
let streak = 0, ready = false;
for (let i = 0; i < 45; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const v = String((await send('Runtime.evaluate', { expression: `
    (function(){
      const n = document.querySelectorAll('input, textarea, select').length;
      const txt = document.body ? document.body.innerText : '';
      return n + '|' + txt.includes('教育经历') + '|' + txt.includes('姓名');
    })()
  `, returnByValue: true })).result?.result?.value || '');
  const p = v.split('|');
  if (p[1] === 'true' && p[2] === 'true' && Number(p[0]) >= 10) { if (++streak >= 2) { ready = true; console.log('ready:', v); break; } }
  else streak = 0;
}
if (!ready) { console.log('ABORT not ready'); clearInterval(keeper); process.exit(1); }
await new Promise((r) => setTimeout(r, 2000));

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

// selector 存在性预检
console.log('degree el:', await evalJs(`!!document.querySelector('[data-form-field-id="degree"]')`));
console.log('degree input:', await evalJs(`(function(){ const el = document.querySelector('[data-form-field-id="degree"]'); if (!el) return 'none'; const inp = el.matches('input') ? el : el.querySelector('[class*="select__selector"] input, input'); return inp ? (inp.className + ' role=' + inp.getAttribute('role') + ' readonly=' + inp.readOnly) : 'no inner input'; })()`));

// 1) 专业（纯文本）
console.log(await evalJs(`
  (async () => {
    const page = window.__applyAPI.collectPageFormSnapshot();
    const f = page.fields.find(x => (x.labelText||'').trim() === '专业');
    if (!f) return 'no 专业 field';
    const r = await window.__applyAPI.applyOneAssignmentAsync({ selector: f.selector, labelText: '专业', value: '计算机科学与技术', interactionMode: f.interactionMode });
    return 'major res=' + JSON.stringify(r);
  })()
`, true));

const degreeVal = `(() => { const it = document.querySelector('#formily-item-degree'); const s = it && it.querySelector('[class*="select__selector"]'); return s ? (s.textContent||'').replace(/\\s+/g,'') : '?'; })()`;

// 2) 学历
console.log(await evalJs(`
  (async () => {
    const page = window.__applyAPI.collectPageFormSnapshot();
    const f = page.fields.find(x => (x.labelText||'').trim() === '学历');
    if (!f) return 'no 学历 field';
    const asm = { selector: f.selector, labelText: '学历', value: '本科', interactionMode: f.interactionMode, fallbackValues: ['学士'] };
    const res = await window.__applyAPI.applyOneAssignmentAsync(asm);
    return 'degree res=' + JSON.stringify(res);
  })()
`, true));
console.log('degree shown:', await evalJs(degreeVal));
console.log('=== EVENTS ===');
console.log(await evalJs(`(window.__evlog||[]).slice(-30).join('\\n')`));
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
