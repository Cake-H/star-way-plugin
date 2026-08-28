// 关掉卡死的字节 tab 并重开同 URL（浏览器级 WS，不依赖渲染进程）
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, 10000);
});
if (t) {
  const r = await send('Target.closeTarget', { targetId: t.id });
  console.log('close:', JSON.stringify(r.result || r));
}
await new Promise((r) => setTimeout(r, 1500));
const created = await send('Target.createTarget', { url: 'https://jobs.bytedance.com/campus/resume/edit' });
console.log('created:', JSON.stringify(created.result || created));
ws.close();
process.exit(0);
