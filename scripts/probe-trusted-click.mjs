// 用 CDP Input 域发 trusted 鼠标点击 性别 宿主，观察弹层是否打开（验证页面 JS 是否还活着）
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((t) => (t.url || '').includes('zhaopin.meituan.com'));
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

// 拿 性别 宿主坐标
const r1 = await send('Runtime.evaluate', { expression: `
  (function(){
    const items = Array.from(document.querySelectorAll('.mtd-form-item'));
    const item = items.find(i => i.querySelector('.label') && i.querySelector('.label').textContent.includes('性别'));
    const host = item.querySelector('.mtd-select');
    host.scrollIntoView({block:'center'});
    const r = host.getBoundingClientRect();
    return JSON.stringify({x: r.left + r.width/2, y: r.top + r.height/2, w: r.width, h: r.height});
  })()
`, returnByValue: true });
const rect = JSON.parse(r1.result.result.value);
console.log('性别 host rect:', rect);

// 检查控制台错误（React 是否崩了）
const rErr = await send('Runtime.evaluate', { expression: `
  (function(){
    // 检查 React 根是否还挂着监听：看根容器 __reactContainer / 内部属性
    const app = document.querySelector('#app, #root, [id*="app"]');
    const keys = app ? Object.keys(app).filter(k => k.startsWith('__react')) : [];
    return 'app keys: ' + JSON.stringify(keys);
  })()
`, returnByValue: true });
console.log(rErr.result?.result?.value);

// trusted click
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
await new Promise((r) => setTimeout(r, 1200));

const r2 = await send('Runtime.evaluate', { expression: `
  (function(){
    const ws = Array.from(document.querySelectorAll('.mtd-select-popup-wrapper'));
    const open = ws.filter(w => getComputedStyle(w).display !== 'none');
    const opts = open.length ? Array.from(open[0].querySelectorAll('.mtd-select-item-content')).map(o => (o.textContent||'').trim()).slice(0,6) : [];
    return 'wrappers=' + ws.length + ' open=' + open.length + ' opts=' + JSON.stringify(opts);
  })()
`, returnByValue: true });
console.log('after trusted click:', r2.result?.result?.value);
ws.close();
