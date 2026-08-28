// 依次尝试美团简历/个人中心 URL，找到能打开的简历表单页
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const tab = list.find((x) => (x.url || '').includes('zhaopin.meituan.com') && x.type === 'page');
if (!tab) { console.log('no meituan tab'); process.exit(1); }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 25000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
await send('Page.enable');
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return r.result?.exceptionDetails ? 'EXC' : r.result?.result?.value;
};
const CANDIDATES = ['/web/resume', '/web/personalCenter', '/web/personal', '/web/user', '/web/account'];
for (const path of CANDIDATES) {
  await send('Page.navigate', { url: 'https://zhaopin.meituan.com' + path });
  await new Promise((r) => setTimeout(r, 6000));
  const info = await evalJs(`(() => {
    const t = document.body ? document.body.innerText.replace(/\\s+/g, ' ').trim() : '';
    return JSON.stringify({ url: location.href, len: t.length, head: t.slice(0, 120), hasInput: document.querySelectorAll('input').length });
  })()`);
  console.log('TRY ' + path + ' => ' + info);
  const u = (JSON.parse(info)).url;
  if (u.includes(path)) { console.log('STAYED at ' + path); break; }
}
ws.close(); process.exit(0);
