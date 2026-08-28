// 终态核查：证书两卡名称 + 竞赛两卡名称 + 学历 + 城市 + 学校的当前提交值
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 20000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const r = await send('Runtime.evaluate', { expression: `(() => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const out = [];
  const fieldVal = (labelRe) => {
    const items = Array.from(document.querySelectorAll('[class*="formily-item"]')).filter((it) => {
      const lab = it.querySelector('[class*="form-item-label"], label, [class*="FormItemLabel"]');
      return lab && labelRe.test(norm(lab.textContent));
    });
    return items.map((it) => {
      const sel = it.querySelector('[class*="select__selector"]');
      const tag = sel ? norm(sel.textContent) : '';
      const inp = it.querySelector('input');
      const ta = it.querySelector('textarea');
      return tag || (inp && inp.value) || (ta && ta.value.slice(0, 12)) || '(空)';
    });
  };
  out.push('证书名称: ' + fieldVal(/^证书名称/).join(' | '));
  out.push('竞赛名称: ' + fieldVal(/^竞赛名称/).join(' | '));
  out.push('学历: ' + fieldVal(/^学历$/).join(' | '));
  out.push('学历类型: ' + fieldVal(/^学历类型/).join(' | '));
  out.push('语言: ' + fieldVal(/^语言/).join(' | '));
  out.push('期望工作地点: ' + fieldVal(/^期望工作地点/).join(' | '));
  out.push('学校名称: ' + fieldVal(/^学校名称/).join(' | '));
  out.push('专业: ' + fieldVal(/^专业/).join(' | '));
  out.push('学院: ' + fieldVal(/^学院/).join(' | '));
  // 教育卡数量
  const schools = fieldVal(/^学校名称/);
  out.push('教育卡数: ' + schools.length);
  return out.join('\\n');
})()`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 400));
ws.close(); process.exit(0);
