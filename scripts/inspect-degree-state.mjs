// 查看学历字段实时状态：壳文本、内部值、各选项 selected 类
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, 10000); });
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400);
  return r.result?.result?.value;
};
console.log(await evalJs(`(() => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const it = document.querySelector('#formily-item-degree');
  if (!it) return 'no degree item';
  const sel = it.querySelector('[class*="select__selector"]');
  const inp = it.querySelector('input');
  const out = [];
  out.push('shellText=' + norm(sel ? sel.textContent : '?'));
  out.push('inputVal=' + (inp ? inp.value : '?') + ' inputRO=' + (inp ? inp.readOnly : '?'));
  // 隐藏 input / formily 值
  const hiddens = Array.from(it.querySelectorAll('input')).map((h) => h.className.slice(0, 40) + '=' + h.value);
  out.push('inputs: ' + hiddens.join(' | '));
  // 所有下拉（含隐藏）里属于学历的选项及 selected 类
  const dds = Array.from(document.querySelectorAll('.ud__select__dropdown'));
  dds.forEach((dd, i) => {
    const r = dd.getBoundingClientRect();
    const items = Array.from(dd.querySelectorAll('.ud__select__list__item')).map((o) => {
      const cls = String(o.className);
      const selc = /selected|active|checked/i.test(cls) ? '*' : '';
      return selc + norm(o.textContent).slice(0, 12);
    });
    if (items.some((x) => x.includes('本科') || x.includes('硕士') || x.includes('博士'))) {
      out.push('dd' + i + ' h=' + Math.round(r.height) + ' w=' + Math.round(r.width) + ' items=' + items.join(','));
    }
  });
  return out.join('\\n');
})()`));
ws.close();
process.exit(0);
