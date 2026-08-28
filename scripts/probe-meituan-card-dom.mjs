// 解析职位卡片 DOM 结构
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const tab = list.find((x) => (x.url || '').includes('zhaopin.meituan.com/web/campus') && x.type === 'page');
if (!tab) { console.log('no campus tab'); process.exit(1); }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 25000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const r = await send('Runtime.evaluate', { expression: `(() => {
  const cands = Array.from(document.querySelectorAll('[class*="job"], [class*="position"], [class*="card"], li, a'))
    .filter((e) => /实习生|工程师/.test(e.innerText || '') && (e.innerText || '').length < 120);
  if (!cands.length) return 'NO CARD';
  const el = cands.sort((a, b) => (a.contains(b) ? 1 : -1))[0];
  // 向上找4层结构
  let cur = el, chain = [];
  for (let i = 0; i < 5 && cur; i++) {
    chain.push(cur.tagName + '.' + (cur.className || '').toString().slice(0, 60) + (cur.getAttribute('href') ? ' href=' + cur.getAttribute('href') : ''));
    cur = cur.parentElement;
  }
  return 'CHAIN:\\n' + chain.join('\\n') + '\\n\\nHTML:\\n' + el.outerHTML.slice(0, 800);
})()`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 400));
ws.close(); process.exit(0);
