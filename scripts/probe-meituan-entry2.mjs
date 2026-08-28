// 等美团首页 SPA 渲染后，找简历入口
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const tab = list.find((x) => (x.url || '').includes('zhaopin.meituan.com') && x.type === 'page');
if (!tab) { console.log('no meituan tab'); process.exit(1); }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 20000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, 30000);
  if (r.result?.exceptionDetails) return 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300);
  return r.result?.result?.value;
};
// 最多等 20s 直到 body 有内容
for (let i = 0; i < 10; i++) {
  const len = await evalJs(`document.body ? document.body.innerText.trim().length : 0`);
  if (Number(len) > 50) break;
  await new Promise((r) => setTimeout(r, 2000));
}
console.log(await evalJs(`(() => {
  const out = [];
  out.push('URL: ' + location.href);
  const links = Array.from(document.querySelectorAll('a[href]'));
  links.slice(0, 30).forEach((a) => out.push('A: ' + (a.textContent || '').replace(/\\s+/g, '').slice(0, 24) + ' -> ' + a.getAttribute('href')));
  out.push('BODY: ' + document.body.innerText.replace(/\\s+/g, ' ').slice(0, 500));
  return out.join('\\n');
})()`));
ws.close(); process.exit(0);
