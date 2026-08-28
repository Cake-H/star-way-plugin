// 打开美团校招站点，登录态持久化于 chrome-mcp-profile，找简历编辑入口
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const tab = list.find((x) => (x.url || '').startsWith('chrome://newtab') && x.type === 'page');
if (!tab) { console.log('no newtab'); process.exit(1); }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 20000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
await send('Page.enable');
await send('Page.navigate', { url: 'https://zhaopin.meituan.com/' });
await new Promise((r) => setTimeout(r, 5000));
const r = await send('Runtime.evaluate', { expression: `(() => {
  const out = [];
  out.push('URL: ' + location.href);
  out.push('TITLE: ' + document.title);
  // 收集所有含「简历」的链接/按钮
  const els = Array.from(document.querySelectorAll('a, button, [class*="menu"] li, [class*="item"]'));
  const hits = els.filter((e) => /简历|个人中心|我的投递|账户/.test((e.textContent || '').slice(0, 30)));
  hits.slice(0, 12).forEach((e) => out.push('LINK: ' + (e.textContent || '').replace(/\\s+/g, '').slice(0, 20) + ' -> ' + (e.href || e.tagName)));
  out.push('bodyLen: ' + (document.body ? document.body.innerText.length : 0));
  return out.join('\\n');
})()`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 400));
ws.close(); process.exit(0);
