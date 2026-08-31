// 打开字节简历编辑页并等表单就绪
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
let tab = list.find((x) => (x.url || '').startsWith('chrome://newtab') && x.type === 'page') || list.find((x) => x.type === 'page');
if (!tab) { console.log('no tab'); process.exit(1); }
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
await send('Page.navigate', { url: 'https://jobs.bytedance.com/campus/resume/edit' });
for (let i = 0; i < 20; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  const r = await send('Runtime.evaluate', { expression: `(() => {
    const fid = document.querySelectorAll('[data-form-field-id]').length;
    const t = document.body ? document.body.innerText.length : 0;
    return location.href.slice(0, 70) + ' fid=' + fid + ' bodyLen=' + t;
  })()`, returnByValue: true });
  const v = String(r.result?.result?.value || '');
  console.log('poll ' + i * 3 + 's: ' + v);
  const m = v.match(/fid=(\d+)/);
  if (m && Number(m[1]) > 10) { console.log('FORM READY'); break; }
}
ws.close(); process.exit(0);
