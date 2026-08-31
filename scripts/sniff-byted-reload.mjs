// 抓刷新过程中的网络失败与控制台报错
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
const failed = []; const errors = []; const responses = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Network.loadingFailed') failed.push(m.params.errorText + ' | ' + (m.params.type || ''));
  if (m.method === 'Network.responseReceived') {
    const r2 = m.params.response;
    if (r2.status >= 400) responses.push(r2.status + ' ' + r2.url.slice(0, 110));
  }
  if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
    errors.push((m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 160));
  }
  if (m.method === 'Runtime.exceptionThrown') {
    errors.push('EXC ' + JSON.stringify(m.params.exceptionDetails).slice(0, 200));
  }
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
await new Promise((r2) => setTimeout(r2, 25000));
const st = await send('Runtime.evaluate', { expression: `document.querySelectorAll('input').length + '|' + (document.body ? document.body.innerHTML.length : -1)`, returnByValue: true });
console.log('state:', st.__timeout ? 'TIMEOUT' : st.result?.result?.value);
console.log('=== failed requests ==='); failed.slice(0, 15).forEach((x) => console.log(' ', x));
console.log('=== http>=400 ==='); responses.slice(0, 15).forEach((x) => console.log(' ', x));
console.log('=== console errors ==='); errors.slice(0, 15).forEach((x) => console.log(' ', x));
ws.close(); process.exit(0);
