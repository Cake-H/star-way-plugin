// 字节页教育经历块结构：找删除按钮、每行字段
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
    // 找行的直接容器：含「学校名称」label 的最小子块
    const schoolInputs = Array.from(list.querySelectorAll('input[data-form-field-id="school"]'));
    const rows = schoolInputs.map((si, i) => {
      // 向上找到包含 删除 按钮的行容器
      let cur = si;
      let rowEl = null;
      for (let d = 0; d < 12 && cur && cur !== list; d++) {
        cur = cur.parentElement;
        if (!cur) break;
        const del = Array.from(cur.querySelectorAll('button, [role="button"], span, div')).find(b => {
          const t = (b.textContent || '').replace(/\\s+/g,'');
          return (t === '删除' || t === '移除' || /^删/.test(t) && t.length <= 4) && b.children.length <= 2;
        });
        if (del) { rowEl = cur; break; }
      }
      return {
        row: i,
        school: si.value,
        rowFound: !!rowEl,
        rowText: rowEl ? (rowEl.textContent||'').replace(/\\s+/g,'').slice(0,80) : '',
      };
    });
    // 整个 list 的直接子结构
    const structure = [];
    const walk = (el, d) => {
      if (d > 4) return;
      structure.push('  '.repeat(d) + el.tagName + '.' + String(el.className).split(' ').slice(0,2).join('.') + (el.children.length ? ' (' + el.children.length + ' kids)' : ''));
      Array.from(el.children).slice(0, 6).forEach(c => walk(c, d + 1));
    };
    walk(list, 0);
    return JSON.stringify({ rows, structHead: structure.slice(0, 40) }, null, 1);
  })()
`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails).slice(0,400));
ws.close();
