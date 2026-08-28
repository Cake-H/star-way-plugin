// 检查美团站登录态 + 尝试个人中心/投递记录入口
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
const evalJs = async (expression, ms = 25000) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, ms);
  return r.result?.exceptionDetails ? 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300) : r.result?.result?.value;
};
// 回首页检查登录态
await send('Page.navigate', { url: 'https://zhaopin.meituan.com/web/home' });
await new Promise((r) => setTimeout(r, 6000));
console.log('=== login state ===');
console.log(await evalJs(`(() => {
  const t = document.body.innerText.replace(/\\s+/g, ' ');
  const hasLogin = /登录|注册/.test(t.slice(0, 400));
  const hasUser = /个人中心|退出|我的投递/.test(t);
  // 右上角区域
  const nav = document.querySelector('header, [class*="header"], [class*="nav"]');
  return JSON.stringify({ hasLogin, hasUser, navText: nav ? nav.innerText.replace(/\\s+/g, '').slice(0, 80) : '?' });
})()`));
// 尝试个人中心候选路径
for (const path of ['/web/personalCenter', '/web/personal', '/web/user', '/web/account', '/web/campus/deliveryRecord', '/web/deliveryRecord']) {
  await send('Page.navigate', { url: 'https://zhaopin.meituan.com' + path });
  await new Promise((r) => setTimeout(r, 6000));
  const info = await evalJs(`(() => {
    const t = document.body.innerText.replace(/\\s+/g, ' ').trim();
    return JSON.stringify({ url: location.href, notFound: t.includes('没有找到页面'), needLogin: /登录/.test(t.slice(0, 200)) && t.length < 400, head: t.slice(0, 100) });
  })()`);
  console.log('TRY ' + path + ' => ' + info);
}
ws.close(); process.exit(0);
