// 字节页面结构侦察：组件库、表单字段、教育经历模块现状
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com'));
if (!t) { console.log('bytedance page not found'); process.exit(1); }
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
await send('Page.enable', {});
const r = await send('Runtime.evaluate', { expression: `
  (function(){
    const out = {};
    out.url = location.href;
    out.vis = document.visibilityState;
    out.inputs = document.querySelectorAll('input, textarea, select').length;
    // 组件库特征
    out.libs = {
      arco: document.querySelectorAll('[class*="arco-"]').length,
      semi: document.querySelectorAll('[class*="semi-"]').length,
      antd: document.querySelectorAll('[class*="ant-"]').length,
      mtd: document.querySelectorAll('[class*="mtd-"]').length,
    };
    // 表单字段标签
    out.labels = Array.from(document.querySelectorAll('label, [class*="label"], [class*="form-item"]')).map(n => (n.textContent||'').trim().slice(0,10)).filter(s => s && s.length < 8).slice(0, 40);
    // 教育经历模块
    const all = document.body.innerText;
    out.hasEduSection = all.includes('教育经历');
    // 教育经历重复块：找「学校」输入框个数
    out.schoolInputs = Array.from(document.querySelectorAll('input')).filter(i => {
      const ctx = (i.closest('[class*="form"]') || i.parentElement?.parentElement || i).textContent || '';
      return ctx.includes('学校');
    }).length;
    // 常见「添加」按钮
    out.addButtons = Array.from(document.querySelectorAll('button, [role="button"], a')).map(b => (b.textContent||'').trim()).filter(s => /添加|新增/.test(s)).slice(0, 10);
    return JSON.stringify(out);
  })()
`, returnByValue: true });
const v = r.result?.result?.value;
if (v) {
  const o = JSON.parse(v);
  console.log('url:', o.url, ' vis:', o.vis, ' inputs:', o.inputs);
  console.log('libs:', JSON.stringify(o.libs));
  console.log('labels:', o.labels.join(' | '));
  console.log('hasEduSection:', o.hasEduSection, ' schoolInputs:', o.schoolInputs);
  console.log('addButtons:', JSON.stringify(o.addButtons));
} else {
  console.log('EXC:', JSON.stringify(r.result?.exceptionDetails).slice(0, 400));
}
ws.close();
