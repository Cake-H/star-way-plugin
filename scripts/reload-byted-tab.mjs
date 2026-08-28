// 重载字节标签页并等待就绪（带保活，防后台节流）
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const mkConn = async (url) => {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const send = (method, params, timeoutMs = 15000) => new Promise((res) => {
    const i = ++id; pending.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
    setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
  });
  return { ws, send };
};
const page = await mkConn(t.webSocketDebuggerUrl);
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const browser = await mkConn(ver.webSocketDebuggerUrl);
await browser.send('Target.activateTarget', { targetId: t.id });
const keeper = setInterval(() => { browser.send('Target.activateTarget', { targetId: t.id }); }, 8000);

await page.send('Page.enable', {});
console.log('reloading...');
await page.send('Page.reload', { ignoreCache: false });
await new Promise((r) => setTimeout(r, 3000));
let ready = false;
for (let i = 0; i < 25; i++) {
  const r = await page.send('Runtime.evaluate', { expression: `!!document.querySelector('#formily-item-degree')`, returnByValue: true }, 8000);
  if (r.__timeout) { console.log('poll', i, 'timeout'); continue; }
  if (r.result?.result?.value === true) { console.log('ready after poll', i); ready = true; break; }
  await new Promise((r2) => setTimeout(r2, 1500));
}
if (!ready) console.log('NOT READY');
clearInterval(keeper);
page.ws.close(); browser.ws.close();
process.exit(0);
