// 学历下拉：确保关闭→打开→立即抓取 option 元素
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
const evalJs = (expression) => send('Runtime.evaluate', { expression, returnByValue: true });

const state = async () => {
  const r = await evalJs(`
    (function(){
      const dds = Array.from(document.querySelectorAll('[class*="select__dropdown"]'));
      const open = dds.filter(el => !String(el.className).includes('leave') && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 20);
      return open.length;
    })()
  `);
  return r.result?.result?.value;
};

console.log('open dropdowns initially:', await state());
// 若开着就按 Esc 关掉
await evalJs(`document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); 'esc'`);
await new Promise((r) => setTimeout(r, 800));
console.log('after esc:', await state());

// 点击打开
await evalJs(`
  (function(){
    const item = document.querySelector('#formily-item-degree');
    const sel = item.querySelector('[class*="select__selector"]');
    ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(type => sel.dispatchEvent(new MouseEvent(type, {bubbles:true, cancelable:true, view:window})));
    return 'clicked';
  })()
`);
for (let i = 0; i < 10; i++) {
  await new Promise((r) => setTimeout(r, 400));
  if ((await state()) > 0) break;
}
console.log('after click:', await state());
const r2 = await evalJs(`
  (function(){
    const dds = Array.from(document.querySelectorAll('[class*="select__dropdown"]'));
    const dd = dds.find(el => !String(el.className).includes('leave') && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 20);
    if (!dd) return 'STILL CLOSED';
    const opts = Array.from(dd.querySelectorAll('*')).filter(el => {
      const t = (el.textContent || '').trim();
      return t && t.length <= 6 && el.children.length === 0;
    }).slice(0, 10);
    return opts.map(o => {
      const chain = [];
      let cur = o;
      for (let d = 0; d < 3 && cur && cur !== dd; d++) { chain.push(cur.tagName + '.' + String(cur.className).split(' ').slice(0,3).join('.') + (cur.getAttribute && cur.getAttribute('role') ? '[role=' + cur.getAttribute('role') + ']' : '')); cur = cur.parentElement; }
      return '«' + o.textContent.trim() + '» ' + chain.join(' < ');
    }).join('\\n');
  })()
`);
console.log(r2.result?.result?.value);
await evalJs(`document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); 'esc'`);
ws.close();
