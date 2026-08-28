// 校园招聘 → 职位列表 → 点一个职位 → 看是否有「立即投递」入口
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
await send('Page.navigate', { url: 'https://zhaopin.meituan.com/web/campus' });
await new Promise((r) => setTimeout(r, 7000));
console.log('=== campus page ===');
console.log(await evalJs(`(() => {
  const out = [];
  out.push('URL: ' + location.href);
  const links = Array.from(document.querySelectorAll('a[href]')).map((a) => a.getAttribute('href')).filter((h) => h && /job|position|detail|apply/i.test(h));
  out.push('jobLinks: ' + JSON.stringify([...new Set(links)].slice(0, 10)));
  // 职位卡片可能是 div 点击
  const cards = Array.from(document.querySelectorAll('[class*="job"], [class*="position"], [class*="card"]')).filter((e) => e.innerText && e.innerText.trim().length > 5 && e.innerText.trim().length < 200);
  out.push('cards: ' + cards.length);
  cards.slice(0, 5).forEach((c) => out.push('  CARD: ' + c.innerText.replace(/\\s+/g, ' ').slice(0, 80)));
  return out.join('\\n');
})()`));
ws.close(); process.exit(0);
