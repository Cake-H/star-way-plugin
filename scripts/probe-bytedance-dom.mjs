// 字节页面：看一个下拉开采字段的 DOM 结构 + 教育经历模块结构
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com'));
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
    const out = {};
    // 找「学历」字段控件结构
    const inputs = Array.from(document.querySelectorAll('input'));
    out.inputSamples = inputs.slice(0, 8).map(i => {
      const wrap = i.closest('[class]');
      const chain = [];
      let cur = i;
      for (let d = 0; d < 4 && cur; d++) { chain.push(cur.tagName + '.' + String(cur.className).split(' ').slice(0,2).join('.')); cur = cur.parentElement; }
      return { ph: i.placeholder || '', ro: i.readOnly, chain: chain.join(' < ') };
    });
    // 教育经历模块容器
    const eduInputs = inputs.filter(i => {
      const anc = i.closest('[class*="edu"], [class*="Edu"], [data-testid], form, section, div');
      let cur = i, text = '';
      for (let d = 0; d < 6 && cur; d++) { text = cur.textContent || ''; if (text.includes('教育经历') && text.length < 500) break; cur = cur.parentElement; }
      return false;
    });
    // 找页面里所有 role=combobox / 下拉触发器
    out.comboboxes = document.querySelectorAll('[role="combobox"]').length;
    out.listboxes = document.querySelectorAll('[role="listbox"]').length;
    // body 级弹层容器
    out.bodyPopups = Array.from(document.body.children).map(c => c.tagName + '.' + String(c.className).split(' ').slice(0,2).join('.')).slice(0, 15);
    return JSON.stringify(out);
  })()
`, returnByValue: true });
const o = JSON.parse(r.result?.result?.value || '{}');
console.log('comboboxes:', o.comboboxes, 'listboxes:', o.listboxes);
console.log('body children:', (o.bodyPopups || []).join(' | '));
(o.inputSamples || []).forEach((s, i) => console.log('input', i, 'ph=' + s.ph, 'ro=' + s.ro, '::', s.chain));
ws.close();
