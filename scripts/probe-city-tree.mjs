// 打开期望工作地点下拉， dump 树节点 DOM 结构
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

// 点开城市下拉
console.log(await evalJs(`
  (async () => {
    const item = document.querySelector('#formily-item-preferred_city_list');
    const inp = item && item.querySelector('input[role="combobox"]');
    if (!inp) return 'no combobox';
    ['pointerdown','mousedown','click'].forEach(type => inp.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })));
    await new Promise(r => setTimeout(r, 1200));
    const tree = document.querySelector('[class*="ud__tree"], [class*="select__dropdown"] [class*="tree"]');
    if (!tree) {
      const dd = Array.from(document.querySelectorAll('[class*="dropdown"]')).filter(d => { const st = getComputedStyle(d); return st.display !== 'none' && st.visibility !== 'hidden'; });
      return 'no tree; visible dropdowns: ' + dd.map(d => String(d.className).slice(0,60)).join(' | ');
    }
    const node = tree.querySelector('[class*="tree__node"]');
    return node ? node.outerHTML.slice(0, 800) : 'tree found but no node';
  })()
`, true));
// 关掉弹层（Escape）
await evalJs(`document.activeElement && document.activeElement.blur(); 'ok'`);
clearInterval(keeper);
ws.close(); wsB.close();
process.exit(0);
