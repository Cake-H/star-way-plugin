// 查看各下拉的当前 DOM 状态（input.value vs selector textContent）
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
    const dump = (fid) => {
      const item = document.querySelector('#formily-item-' + fid);
      if (!item) return fid + ': none';
      const host = item.querySelector('.ud__select');
      const inp = item.querySelector('input[role="combobox"], [class*="select__selector"] input');
      const sel = item.querySelector('[class*="select__selector"]');
      const content = item.querySelector('[class*="selector__content"], [class*="selection"]');
      return fid + ': input.value=「' + (inp ? inp.value : '?') + '」 selectorText=「' + (sel ? sel.textContent.replace(/\\s+/g,'') : '?') + '」 contentText=「' + (content ? content.textContent.replace(/\\s+/g,'') : '-') + '」 hostText=「' + (host ? host.textContent.replace(/\\s+/g,'').slice(0,30) : '?') + '」';
    };
    return ['school','degree','education_type','language','preferred_city_list'].map(dump).join('\\n');
  })()
`, returnByValue: true });
console.log(r.result?.result?.value);
ws.close();
process.exit(0);
