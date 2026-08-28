// 美团填入结果独立核查：填充标记数 + 关键字段值 + 面板状态
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('zhaopin.meituan.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 25000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const r = await send('Runtime.evaluate', { expression: `(() => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const out = [];
  // 插件填充标记
  const marked = document.querySelectorAll('[data-smartapply-filled], [data-sa-filled], [data-fill-mark]');
  out.push('marks=' + marked.length);
  // 直接数有值的可见 input/textarea
  const inputs = Array.from(document.querySelectorAll('input, textarea')).filter((e) => {
    const rc = e.getBoundingClientRect();
    return rc.width > 40 && rc.height >= 8 && e.value && e.value.trim();
  });
  out.push('filledInputs=' + inputs.length);
  // 面板文本
  const panel = document.querySelector('#btn-smart-fill');
  out.push('btn=' + (panel ? 'disabled=' + panel.disabled + ' text=' + norm(panel.textContent).slice(0, 30) : 'gone'));
  const panelText = Array.from(document.querySelectorAll('[class*="smart"], [id*="smart"]')).map((e) => norm(e.innerText || '').slice(0, 60)).filter((s) => s.length > 5);
  out.push('panelText: ' + panelText.slice(0, 4).join(' || '));
  // 关键字段值抽查
  const grab = (labelRe) => {
    const els = Array.from(document.querySelectorAll('label, [class*="label"], [class*="title"]')).filter((e) => labelRe.test(norm(e.textContent)) && norm(e.textContent).length < 14);
    for (const lab of els) {
      let box = lab.closest('[class*="item"], [class*="field"], [class*="row"]') || lab.parentElement;
      for (let i = 0; i < 4 && box; i++) {
        const inp = box.querySelector('input, textarea');
        if (inp && inp.value) return norm(inp.value).slice(0, 24);
        box = box.parentElement;
      }
    }
    return '?';
  };
  out.push('姓名=' + grab(/^姓名/));
  out.push('手机=' + grab(/手机|电话/));
  out.push('邮箱=' + grab(/邮箱/));
  out.push('学校=' + grab(/学校|院校/));
  return out.join('\\n');
})()`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 400));
ws.close(); process.exit(0);
