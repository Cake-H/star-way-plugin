// 字节页：填报后字段值核查 + 手动开一个下拉捕获弹层结构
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

// 1) 字段值核查：遍历 formily item，取 label + 控件当前显示值
const r1 = await send('Runtime.evaluate', { expression: `
  (function(){
    const rows = [];
    document.querySelectorAll('[id^="formily-item-"], [class*="formily-item"]').forEach(item => {
      const idAttr = item.id || '';
      const label = (item.querySelector('label')?.textContent || '').replace(/\\s+/g,'').slice(0,10);
      if (!label) return;
      const inp = item.querySelector('input, textarea');
      let shown = '';
      if (inp) shown = inp.value || '';
      // select 的展示值常在 selector 内的文本节点
      const sel = item.querySelector('[class*="select__selector"]');
      const selText = sel ? (sel.textContent || '').replace(/\\s+/g,'').slice(0,20) : '';
      rows.push(label + ' | input=' + JSON.stringify((shown||'').slice(0,24)) + ' | selText=' + JSON.stringify(selText) + ' | ' + idAttr.slice(0,40));
    });
    return rows.slice(0, 60).join('\\n');
  })()
`, returnByValue: true });
console.log('=== FIELD VALUES ===');
console.log(r1.result?.result?.value || JSON.stringify(r1.result?.exceptionDetails).slice(0,300));

// 2) 手动点开「学历」下拉，捕获弹层 DOM
const r2 = await send('Runtime.evaluate', { expression: `
  (function(){
    // 找「学历」(非学历类型) 的 select
    const items = Array.from(document.querySelectorAll('[id^="formily-item-"]'));
    for (const item of items) {
      const label = (item.querySelector('label')?.textContent || '').replace(/\\s+/g,'');
      if (label === '学历') {
        const sel = item.querySelector('[class*="select__selector"]');
        if (sel) {
          ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(type => {
            sel.dispatchEvent(new MouseEvent(type, {bubbles:true, cancelable:true, view:window}));
          });
          return 'opened 学历 @' + (item.id||'');
        }
      }
    }
    return 'not found';
  })()
`, returnByValue: true });
console.log('open select:', r2.result?.result?.value);
await new Promise((r) => setTimeout(r, 1200));
const r3 = await send('Runtime.evaluate', { expression: `
  (function(){
    const cands = Array.from(document.querySelectorAll('[role="listbox"], [class*="dropdown"], [class*="option-list"], [class*="select__popup"], [class*="popup"]'));
    const vis = cands.filter(el => { const st = getComputedStyle(el); return st.display!=='none' && st.visibility!=='hidden' && el.getBoundingClientRect().height > 20; });
    return vis.map(el => {
      const cls = String(el.className).slice(0,80);
      const kids = Array.from(el.querySelectorAll('*')).slice(0, 60);
      const optLike = kids.filter(k => {
        const t = (k.textContent||'').trim();
        return t && t.length < 20 && k.children.length === 0;
      }).slice(0,8).map(k => k.tagName + '.' + String(k.className).split(' ').slice(0,2).join('.') + '«' + k.textContent.trim().slice(0,10) + '»');
      return 'POPUP ' + el.tagName + '.' + cls + '\\n  options: ' + optLike.join(' | ');
    }).join('\\n') || 'NO VISIBLE POPUP';
  })()
`, returnByValue: true });
console.log('=== POPUP STRUCTURE ===');
console.log(r3.result?.result?.value);
// 关闭弹层（Esc）
await send('Runtime.evaluate', { expression: `document.activeElement && document.activeElement.blur(); document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); 'esc'` , returnByValue: true });
ws.close();
