// 监听网络请求 + console 错误，刷新页面看简历数据接口
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const tab = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!tab) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
const netLog = [], errLog = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Network.responseReceived') {
    const r = m.params.response;
    if (/resume|api|form/i.test(r.url) && !/\.(js|css|png|svg|woff)/.test(r.url)) netLog.push(r.status + ' ' + r.url.slice(0, 110));
  }
  if (m.method === 'Runtime.exceptionThrown') errLog.push(JSON.stringify(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text).slice(0, 200));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errLog.push('console.error: ' + (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200));
};
const send = (method, params, timeoutMs = 20000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
await send('Network.enable');
await send('Runtime.enable');
await send('Page.enable');
await send('Page.reload', { ignoreCache: true });
await new Promise((r) => setTimeout(r, 20000));
const r = await send('Runtime.evaluate', { expression: `'fid=' + document.querySelectorAll('[data-form-field-id]').length + ' inputs=' + document.querySelectorAll('input').length`, returnByValue: true });
console.log('after 20s: ' + (r.result?.result?.value || '?'));
console.log('=== API requests ===');
netLog.forEach((l) => console.log(l));
console.log('=== errors ===');
errLog.slice(0, 10).forEach((l) => console.log(l));
ws.close(); process.exit(0);
