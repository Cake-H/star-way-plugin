// 学校下拉搜索结果 DOM dump：打开 → 键入 → 打印候选行结构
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

console.log(await evalJs(`
  (async () => {
    const inp = document.querySelector('input[data-form-field-id="school"]');
    if (!inp) return 'no school input';
    inp.scrollIntoView({ block: 'center' });
    const setVal = (el, v) => {
      const proto = Object.getPrototypeOf(el);
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      desc.set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    ['pointerdown','mousedown','mouseup','click'].forEach(type => inp.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })));
    inp.focus();
    await new Promise(r => setTimeout(r, 800));
    setVal(inp, '江苏科技大学');
    await new Promise(r => setTimeout(r, 2500));
    const dds = Array.from(document.querySelectorAll('[class*="select__dropdown"], [class*="select-dropdown"]'))
      .filter(d => { const st = getComputedStyle(d); return st.display !== 'none' && st.visibility !== 'hidden' && d.getBoundingClientRect().height > 0; });
    if (!dds.length) return 'no visible dropdown; input.value=' + inp.value;
    return dds.map((d, i) => '--- dd' + i + ' cls=' + String(d.className).slice(0, 80) + ' ---\\n' +
      Array.from(d.querySelectorAll('*')).filter(n => n.children.length === 0 || /item|option/i.test(String(n.className))).slice(0, 12)
        .map(n => n.tagName + '.' + String(n.className).slice(0, 60) + ' «' + (n.textContent || '').trim().slice(0, 40) + '»').join('\\n')
    ).join('\\n');
  })()
`, true));
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
