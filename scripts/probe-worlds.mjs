// 枚举页面所有 JS 执行上下文（主世界 + 隔离世界），然后在每个世界里做同一个
// 「合成点击 性别 宿主」实验，看哪个世界的点击能开弹层 —— realm 假说的决定性验证
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((t) => (t.url || '').includes('zhaopin.meituan.com'));
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
const contexts = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.executionContextCreated') {
    contexts.push(m.params.context);
  }
};
const send = (method, params) => new Promise((res) => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
await send('Runtime.enable', {});
await new Promise((r) => setTimeout(r, 800));
console.log('=== contexts:');
for (const c of contexts) {
  console.log(JSON.stringify({ id: c.id, name: c.name, origin: c.origin, isDefault: c.auxData?.isDefault, frameId: c.auxData?.frameId?.slice(0, 8) }));
}

const CLICK_EXPR = `
  (function(){
    const items = Array.from(document.querySelectorAll('.mtd-form-item'));
    const item = items.find(i => i.querySelector('.label') && i.querySelector('.label').textContent.includes('性别'));
    if (!item) return 'no item';
    const host = item.querySelector('.mtd-select');
    const r = host.getBoundingClientRect();
    const base = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width/2, clientY: r.top + r.height/2, button: 0 };
    const p = Object.assign({}, base, { pointerId: 1, pointerType: 'mouse', isPrimary: true });
    host.dispatchEvent(new PointerEvent('pointerdown', p));
    host.dispatchEvent(new MouseEvent('mousedown', base));
    host.dispatchEvent(new PointerEvent('pointerup', p));
    host.dispatchEvent(new MouseEvent('mouseup', base));
    host.dispatchEvent(new MouseEvent('click', base));
    const inp = item.querySelector('.mtd-select input');
    if (inp) { try { inp.focus({preventScroll:true}); } catch(e){} inp.dispatchEvent(new MouseEvent('mousedown', base)); }
    return 'clicked from world: ' + (window === window ? 'ok' : '?');
  })()
`;
const CHECK_EXPR = `
  (function(){
    const ws = Array.from(document.querySelectorAll('.mtd-select-popup-wrapper'));
    const open = ws.filter(w => getComputedStyle(w).display !== 'none');
    const opts = open.length ? Array.from(open[0].querySelectorAll('.mtd-select-item-content')).map(o => (o.textContent||'').trim()).slice(0,4) : [];
    return 'open=' + open.length + ' opts=' + JSON.stringify(opts);
  })()
`;
const CLOSE_EXPR = `document.querySelectorAll('.mtd-select-popup-wrapper').length && document.body.click(), 'closed'`;

for (const c of contexts) {
  if (!c.auxData || c.auxData.frameId !== contexts.find(x => x.auxData?.isDefault)?.auxData?.frameId) continue;
  const label = c.auxData.isDefault ? 'MAIN' : ('ISOLATED:' + (c.name || c.origin));
  // 先关掉可能开着的弹层
  await send('Runtime.evaluate', { expression: CLOSE_EXPR, returnByValue: true });
  await new Promise((r) => setTimeout(r, 400));
  const rc = await send('Runtime.evaluate', { expression: CLICK_EXPR, returnByValue: true, contextId: c.id });
  await new Promise((r) => setTimeout(r, 900));
  const rk = await send('Runtime.evaluate', { expression: CHECK_EXPR, returnByValue: true });
  console.log(label, '→', rc.result?.result?.value, '→', rk.result?.result?.value);
}
await send('Runtime.disable', {});
ws.close();
