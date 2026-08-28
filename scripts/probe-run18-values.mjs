// run18 后页面值抽查：学历/学历类型是否提交、实验室/领域方向/导师是否保持为空、各字段值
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
    const out = {};
    // 每个 formily-item：label + 显示值（input.value 或 select selector 文本）
    const items = Array.from(document.querySelectorAll('[id^="formily-item-"]'));
    const rows = [];
    for (const it of items) {
      const idAttr = it.id;
      const lab = it.querySelector('label');
      const label = lab ? (lab.textContent || '').replace(/\\s+/g, '').slice(0, 12) : '';
      const inp = it.querySelector('input:not([type="hidden"]), textarea');
      const sel = it.querySelector('[class*="select__selector"]');
      let val = '';
      if (sel) val = (sel.textContent || '').replace(/\\s+/g, '');
      else if (inp) val = inp.value || '';
      if (label || val) rows.push(idAttr.replace('formily-item-', '') + ' | ' + label + ' = ' + val.slice(0, 40));
    }
    out.rows = rows;
    // 教育块行数
    const eduList = document.querySelector('#formily-item-education_list');
    out.eduCards = eduList ? eduList.querySelectorAll('[class*="apply-form-array-card-content"]').length : -1;
    const projList = document.querySelector('#formily-item-project_list');
    out.projCards = projList ? projList.querySelectorAll('[class*="apply-form-array-card-content"]').length : -1;
    const carList = document.querySelector('#formily-item-career_list');
    out.careerCards = carList ? carList.querySelectorAll('[class*="apply-form-array-card-content"]').length : -1;
    return JSON.stringify(out, null, 1);
  })()
`, returnByValue: true });
console.log(r.result?.result?.value);
ws.close();
process.exit(0);
