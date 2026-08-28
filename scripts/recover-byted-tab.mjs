// 恢复卡死的字节 tab：处理可能存在的 JS 对话框 + 带超时探活 + 必要时重新导航
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.method === 'Page.javascriptDialogOpening') {
    console.log('DIALOG:', m.params.type, (m.params.message || '').slice(0, 60));
    send('Page.handleJavaScriptDialog', { accept: true });
  }
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params, timeoutMs = 8000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
await send('Page.enable');
const ping = await send('Runtime.evaluate', { expression: '1+1', returnByValue: true }, 5000);
console.log('ping:', ping.__timeout ? 'TIMEOUT' : JSON.stringify(ping.result?.result?.value));
if (ping.__timeout) {
  console.log('navigating fresh...');
  await send('Page.navigate', { url: 'https://jobs.bytedance.com/campus/resume/edit' }, 10000);
  await new Promise((r) => setTimeout(r, 8000));
  const ping2 = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, 5000);
  console.log('ping2:', ping2.__timeout ? 'TIMEOUT' : JSON.stringify(ping2.result?.result?.value));
}
ws.close();
process.exit(0);
