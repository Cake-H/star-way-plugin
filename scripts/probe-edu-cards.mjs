// 字节教育卡片结构详查：卡数、摘要、删除按钮、每条卡内 input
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
const r = await send('Runtime.evaluate', { expression: `
  (function(){
    const list = document.querySelector('#formily-item-education_list');
    if (!list) return 'no education_list';
    const cardWrap = list.querySelector('[class*="apply-form-array-card"]');
    const cards = cardWrap ? Array.from(cardWrap.children) : [];
    const info = cards.map((c, i) => {
      const cls = String(c.className).split(' ').slice(0,3).join('.');
      const txt = (c.textContent || '').replace(/\\s+/g, '').slice(0, 100);
      const inputs = c.querySelectorAll('input').length;
      // 删除按钮候选
      const btns = Array.from(c.querySelectorAll('button, [role="button"], [class*="delete"], [class*="remove"], [class*="Delete"], [class*="Remove"]'))
        .map(b => b.tagName + '.' + String(b.className).split(' ').slice(0,2).join('.') + '«' + (b.textContent||'').replace(/\\s+/g,'').slice(0,6) + '«' + (b.getAttribute('aria-label')||'') + '»')
        .slice(0, 6);
      return 'CARD' + i + ' .' + cls + ' inputs=' + inputs + '\\n  text: ' + txt + '\\n  btns: ' + btns.join(' | ');
    });
    // 列表级「添加」按钮
    const adds = Array.from(list.querySelectorAll('button, [role="button"], [class*="add"], [class*="Add"]'))
      .filter(b => /添加|新增|\\+/.test((b.textContent||'') + (b.getAttribute('aria-label')||'')))
      .map(b => b.tagName + '.' + String(b.className).split(' ').slice(0,2).join('.') + '«' + (b.textContent||'').replace(/\\s+/g,'').slice(0,10) + '»')
      .slice(0, 5);
    return 'cards=' + cards.length + '\\n' + info.join('\\n') + '\\nADDS: ' + adds.join(' | ');
  })()
`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails).slice(0,400));
ws.close();
