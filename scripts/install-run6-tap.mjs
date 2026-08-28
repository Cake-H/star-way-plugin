// run6 诊断：捕获真实填入期间所有 pointer/mouse/click 事件的落点 + 全部 mtd 弹层状态
// 目的：确认 waitAndPickOption 点中的「实习」选项是否真收到点击、点击落在哪个弹层实例上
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
const r = await send('Runtime.evaluate', { expression: `
  window.__clicks = [];
  window.__wrap = [];
  const desc = (el) => {
    if (!el || !el.tagName) return String(el);
    const cls = (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').toString().split(' ').slice(0,3).join('.');
    const txt = (el.textContent || '').trim().slice(0, 14);
    return el.tagName + (cls ? '.' + cls : '') + (txt ? '«' + txt + '»' : '');
  };
  ['pointerdown','mousedown','pointerup','mouseup','click'].forEach((type) => {
    document.addEventListener(type, (e) => {
      try {
        const inPopup = e.composedPath().some(n => n instanceof Element && n.classList && n.classList.contains('mtd-select-popup-wrapper'));
        const inOption = e.composedPath().some(n => n instanceof Element && n.classList && n.classList.contains('mtd-select-item-content'));
        if (inPopup || inOption || /mtd-select/.test(String(e.target.className))) {
          window.__clicks.push(Date.now() + ' ' + type + ' tgt=' + desc(e.target) + (inOption ? ' [OPTION]' : '') + (inPopup ? ' [POPUP]' : ''));
        }
      } catch (err) {}
    }, true);
  });
  window.__wrapTimer = setInterval(() => {
    try {
      const ws = Array.from(document.querySelectorAll('.mtd-select-popup-wrapper'));
      const sig = ws.map((w, i) => {
        const vis = getComputedStyle(w).display !== 'none';
        const opts = vis ? Array.from(w.querySelectorAll('.mtd-select-item-content')).map(o => (o.textContent||'').trim()).slice(0,4).join('/') : '';
        return '#' + i + (vis ? ':OPEN[' + opts + ']' : ':closed');
      }).join(' ');
      const last = window.__wrap[window.__wrap.length - 1];
      if (!last || last.split(' :: ')[1] !== sig) window.__wrap.push(Date.now() + ' :: ' + (sig || '(none)'));
    } catch (err) {}
  }, 150);
  'tap installed'
`, returnByValue: true });
console.log(JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails));
ws.close();
