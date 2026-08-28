// 捕获 ud select 的：option 元素类名 + 学历控件 input 属性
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

// 学历控件的 input 属性
const r0 = await send('Runtime.evaluate', { expression: `
  (function(){
    const item = document.querySelector('#formily-item-degree');
    if (!item) return 'no degree item';
    const sel = item.querySelector('[class*="ud__select"]');
    const inp = item.querySelector('input');
    return JSON.stringify({
      selCls: sel ? String(sel.className).slice(0, 80) : null,
      inpCls: inp ? String(inp.className).slice(0, 80) : null,
      inpRole: inp ? inp.getAttribute('role') : null,
      inpReadonly: inp ? inp.readOnly : null,
      inpAriaHaspopup: inp ? inp.getAttribute('aria-haspopup') : null,
      selRole: sel ? sel.getAttribute('role') : null,
      selAriaHaspopup: sel ? sel.getAttribute('aria-haspopup') : null,
      selAriaExpanded: sel ? sel.getAttribute('aria-expanded') : null,
      selAriaControls: sel ? sel.getAttribute('aria-controls') : null,
      inpAriaControls: inp ? inp.getAttribute('aria-controls') : null,
    });
  })()
`, returnByValue: true });
console.log('degree control:', r0.result?.result?.value);

// 打开学历下拉
await send('Runtime.evaluate', { expression: `
  (function(){
    const item = document.querySelector('#formily-item-degree');
    const sel = item && item.querySelector('[class*="select__selector"]');
    if (!sel) return 'no selector';
    ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(type => {
      sel.dispatchEvent(new MouseEvent(type, {bubbles:true, cancelable:true, view:window}));
    });
    return 'clicked';
  })()
`, returnByValue: true });
await new Promise((r) => setTimeout(r, 1000));
const r2 = await send('Runtime.evaluate', { expression: `
  (function(){
    const dd = Array.from(document.querySelectorAll('[class*="select__dropdown"]')).find(el => {
      const st = getComputedStyle(el); return st.display !== 'none' && el.getBoundingClientRect().height > 20;
    });
    if (!dd) return 'NO OPEN DROPDOWN';
    // 选项元素链
    const first = dd.querySelector('ul > *, [class*="option"], li') || dd.firstElementChild;
    const opts = Array.from(dd.querySelectorAll('li, [class*="option"]')).slice(0, 4).map(o =>
      o.tagName + '.' + String(o.className).split(' ').slice(0,3).join('.') + ' role=' + o.getAttribute('role') + ' «' + (o.textContent||'').trim().slice(0,8) + '»');
    return 'dropdown cls=' + String(dd.className).slice(0,60) + '\\noptions:\\n' + opts.join('\\n') + '\\nhtml head: ' + dd.outerHTML.slice(0, 500);
  })()
`, returnByValue: true });
console.log(r2.result?.result?.value);
// 关弹层
await send('Runtime.evaluate', { expression: `document.activeElement && document.activeElement.blur(); document.body.click(); 'closed'`, returnByValue: true });
ws.close();
