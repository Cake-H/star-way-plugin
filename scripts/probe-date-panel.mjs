// 点开教育经历「起止时间」面板，dump 面板 DOM
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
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

console.log(await evalJs(`
  (async () => {
    // 教育经历起止时间的开始输入框
    const edu = document.querySelector('#formily-item-education_list');
    if (!edu) return 'no education_list';
    const inp = edu.querySelector('input.ud__native-input');
    if (!inp) return 'no date input';
    inp.scrollIntoView({ block: 'center' });
    ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(type =>
      inp.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true })));
    inp.focus();
    await new Promise(r => setTimeout(r, 1000));
    // 找弹层面板
    const cands = Array.from(document.querySelectorAll('div')).filter(d => {
      const cls = String(d.className || '');
      if (!/picker|date|calendar/i.test(cls)) return false;
      const r = d.getBoundingClientRect();
      const st = getComputedStyle(d);
      return r.height > 100 && st.display !== 'none' && st.visibility !== 'hidden';
    });
    if (!cands.length) return 'no panel; input rect=' + JSON.stringify(inp.getBoundingClientRect());
    const p = cands[cands.length - 1];
    // 概要：头部、按钮、月格
    const heads = Array.from(p.querySelectorAll('*')).filter(n => /header|title|year|month/i.test(String(n.className)) && n.children.length <= 3).slice(0, 8)
      .map(n => n.tagName + '.' + String(n.className).slice(0, 60) + ' «' + (n.textContent || '').trim().slice(0, 20) + '»');
    const btns = Array.from(p.querySelectorAll('button, [role="button"], svg, span')).filter(n => /prev|next|arrow|icon/i.test(String(n.className) + (n.getAttribute && n.getAttribute('aria-label') || ''))).slice(0, 10)
      .map(n => n.tagName + '.' + String(n.className).slice(0, 60) + ' aria=' + (n.getAttribute && n.getAttribute('aria-label')));
    return 'PANEL cls=' + String(p.className).slice(0, 100) + '\nHEADS:\n' + heads.join('\n') + '\nBTNS:\n' + btns.join('\n');
  })()
`, true));
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
