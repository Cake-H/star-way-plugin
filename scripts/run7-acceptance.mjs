// 干净验收测试：置前台 → 刷新页面 → 等表单就绪 → 装 tap+采样器 → 触发真实填入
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

// 1) 前台 + 刷新
await send('Page.enable', {});
await send('Page.bringToFront', {});
await send('Page.reload', { ignoreCache: false });
console.log('reloading...');
await new Promise((r) => setTimeout(r, 3000));

// 2) 等表单就绪（工作类型 label 出现）
let ready = false;
for (let i = 0; i < 40; i++) {
  const r = await send('Runtime.evaluate', { expression: `
    (function(){
      const items = document.querySelectorAll('.mtd-form-item');
      const has = Array.from(items).some(it => it.querySelector('.label') && it.querySelector('.label').textContent.includes('工作类型'));
      return items.length + '|' + has + '|' + document.visibilityState;
    })()
  `, returnByValue: true });
  const v = String(r.result?.result?.value || '');
  if (v.includes('|true|')) { ready = true; console.log('form ready:', v); break; }
  await new Promise((r) => setTimeout(r, 1500));
}
if (!ready) { console.log('FORM NOT READY'); }

// 3) 装 tap + 修正版采样器
await send('Runtime.evaluate', { expression: `
  window.__clicks = [];
  window.__wrap = [];
  const desc = (el) => {
    if (!el || !el.tagName) return String(el);
    const cls = (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').toString().split(' ').slice(0,3).join('.');
    const txt = (el.textContent || '').trim().slice(0, 14);
    return el.tagName + (cls ? '.' + cls : '') + (txt ? '«' + txt + '»' : '');
  };
  ['pointerdown','mousedown','click'].forEach((type) => {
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
      const open = ws.filter(w => getComputedStyle(w).display !== 'none');
      const opts = open.length ? Array.from(open[0].querySelectorAll('.mtd-select-item-content')).map(o => (o.textContent||'').trim()).slice(0,4).join('/') : '';
      const items = Array.from(document.querySelectorAll('.mtd-form-item'));
      const gi = items.find(i => i.querySelector('.label') && i.querySelector('.label').textContent.includes('工作类型'));
      const gl = gi && gi.querySelector('.mtd-select-filter-label');
      const glab = gl && !gl.classList.contains('mtd-select-filter-hint') ? gl.textContent.trim() : '(hint)';
      const ginp = gi && gi.querySelector('.mtd-select input');
      window.__wrap.push(Date.now() + ' n=' + ws.length + ' open=' + open.length + (opts ? ' [' + opts + ']' : '') + ' gzLab=' + glab + ' gzIn=' + JSON.stringify(ginp ? ginp.value : '?'));
    } catch (e) {}
  }, 150);
  'tap2 installed'
`, returnByValue: true }).then(r => console.log('tap:', r.result?.result?.value));

// 4) 触发填入（SW → TOGGLE_FLOAT_PANEL → popup 点击）
const sw = list.find((x) => (x.url || '').startsWith('chrome-extension://') && (x.url || '').includes('service-worker'));
if (sw) {
  const ws2 = new WebSocket(sw.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws2.onopen = res; ws2.onerror = rej; });
  let id2 = 100;
  const pending2 = new Map();
  ws2.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending2.has(m.id)) { pending2.get(m.id)(m); pending2.delete(m.id); }
  };
  await new Promise((res) => {
    pending2.set(++id2, res);
    ws2.send(JSON.stringify({ id: id2, method: 'Runtime.evaluate', params: { expression: `
      chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
        if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, {type: 'TOGGLE_FLOAT_PANEL'});
      });
    'sent'` } }));
  });
  ws2.close();
  await new Promise((r) => setTimeout(r, 2000));
}
const list2 = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const popup = list2.find((x) => (x.url || '').includes('popup.html'));
if (!popup) { console.log('NO POPUP'); process.exit(1); }
const ws3 = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws3.onopen = res; ws3.onerror = rej; });
let id3 = 200;
const pending3 = new Map();
ws3.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending3.has(m.id)) { pending3.get(m.id)(m); pending3.delete(m.id); }
};
const rc = await new Promise((res) => {
  pending3.set(++id3, res);
  ws3.send(JSON.stringify({ id: id3, method: 'Runtime.evaluate', params: { expression: `
    (function(){
      const btn = document.querySelector('#btn-smart-fill');
      if (!btn) return 'no button';
      btn.click();
      return 'clicked disabled=' + btn.disabled;
    })()
  `, returnByValue: true } }));
});
console.log('fill:', rc.result?.result?.value);
ws3.close();
ws.close();
console.log('RUN7 STARTED');
