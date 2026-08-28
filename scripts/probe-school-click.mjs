// 重置学校输入框状态 → 重新打开下拉 → 点击候选 → 验证提交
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

const step = async (label, expr) => console.log(label, await evalJs(expr, true));

await step('reset:', `
  (async () => {
    const inp = document.querySelector('input[data-form-field-id="school"]');
    if (!inp) return 'no input';
    inp.blur();
    document.body.click();
    await new Promise(r => setTimeout(r, 800));
    const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(inp), 'value');
    desc.set.call(inp, '');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 500));
    return 'cleared, value=' + JSON.stringify(inp.value);
  })()
`);

await step('open+type:', `
  (async () => {
    const inp = document.querySelector('input[data-form-field-id="school"]');
    inp.scrollIntoView({ block: 'center' });
    ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(type =>
      inp.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true })));
    inp.focus();
    await new Promise(r => setTimeout(r, 700));
    const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(inp), 'value');
    desc.set.call(inp, '江苏科技大学');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 2200));
    const rows = Array.from(document.querySelectorAll('div.ud__select__list__item'))
      .filter(d => d.getBoundingClientRect().height > 0);
    return 'rows=' + rows.map(r => (r.textContent || '').trim()).join('|') + ' ; value=' + JSON.stringify(inp.value);
  })()
`);

await step('click:', `
  (async () => {
    const inp = document.querySelector('input[data-form-field-id="school"]');
    const rows = Array.from(document.querySelectorAll('div.ud__select__list__item'))
      .filter(d => d.getBoundingClientRect().height > 0);
    const row = rows.find(r => (r.textContent || '').trim() === '江苏科技大学');
    if (!row) return 'no row';
    ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(type =>
      row.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true })));
    await new Promise(r => setTimeout(r, 900));
    const host = inp.closest('.ud__select');
    const sel = host && host.querySelector('[class*="select__selector"]');
    return 'shell=' + (sel ? (sel.textContent || '').replace(/\\s+/g, '') : '?') + ' value=' + JSON.stringify(inp.value);
  })()
`);

await step('recheck:', `
  (async () => {
    const inp = document.querySelector('input[data-form-field-id="school"]');
    const host = inp && inp.closest('.ud__select');
    const sel = host && host.querySelector('[class*="select__selector"]');
    return 'fresh shell=' + (sel ? (sel.textContent || '').replace(/\s+/g, '') : '?') + ' value=' + JSON.stringify(inp && inp.value);
  })()
`);
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
