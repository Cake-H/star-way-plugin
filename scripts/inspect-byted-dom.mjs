// 看主内容区 DOM 结构 + 简历接口返回
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map(); const apiResp = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Network.responseReceived') {
    const u = m.params.response.url;
    if (/resume|portal|api|profile/i.test(u) && !/\.(js|css|png|svg|woff)/.test(u)) {
      apiResp.push(m.params.response.status + ' ' + u.slice(0, 120));
    }
  }
};
const send = (method, params, timeoutMs = 15000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
await send('Network.enable');
const r = await send('Runtime.evaluate', { expression: `(() => {
  const outline = [];
  const walk = (el, depth) => {
    if (depth > 4) return;
    const cls = (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').toString().slice(0, 50);
    outline.push('  '.repeat(depth) + el.tagName.toLowerCase() + (cls ? '.' + cls.split(' ').slice(0,2).join('.') : '') + ' [' + el.children.length + ']');
    Array.from(el.children).slice(0, 8).forEach((c) => walk(c, depth + 1));
  };
  if (document.body) Array.from(document.body.children).slice(0, 10).forEach((c) => walk(c, 0));
  return outline.join('\\n');
})()`, returnByValue: true });
console.log('=== DOM outline ===');
console.log(r.__timeout ? 'TIMEOUT' : r.result?.result?.value);
// 刷新一次抓接口
await send('Page.enable');
await send('Page.reload', { ignoreCache: true });
await new Promise((r2) => setTimeout(r2, 18000));
console.log('=== api responses ===');
apiResp.slice(0, 20).forEach((x) => console.log(' ', x));
ws.close(); process.exit(0);
