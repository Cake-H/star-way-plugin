// 用 CDP 可信鼠标事件点击学历下拉的「本科」选项，验证是否为合成事件问题
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }

const mkConn = async (url) => {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params, timeoutMs = 10000) => new Promise((res) => {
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

const evalJs = async (expression, awaitPromise = false) => {
  const r = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }, 15000);
  if (r.__timeout) return 'EVAL TIMEOUT';
  if (r.result?.exceptionDetails) return 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400);
  return r.result?.result?.value;
};
const mouseClick = async (x, y) => {
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await new Promise((r) => setTimeout(r, 60));
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};

// 1. 滚动到学历字段，可信点击选择器
const pos = JSON.parse(await evalJs(`(async () => {
  const it = document.querySelector('#formily-item-degree');
  it.scrollIntoView({ block: 'center' });
  await new Promise(r => setTimeout(r, 500));
  const sel = it.querySelector('[class*="select__selector"]');
  const r = sel.getBoundingClientRect();
  return JSON.stringify({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) });
})()`, true));
console.log('selector pos:', JSON.stringify(pos));
await mouseClick(pos.x, pos.y);
await new Promise((r) => setTimeout(r, 1200));
const ddInfo = JSON.parse(await evalJs(`(() => {
  const norm = s => (s||'').replace(/\\s+/g,'');
  const dds = Array.from(document.querySelectorAll('.ud__select__dropdown')).map((d, i) => {
    const r = d.getBoundingClientRect();
    return { i, vis: r.height > 0, texts: Array.from(d.querySelectorAll('.rc-virtual-list-holder-inner > *')).map(c => norm(c.textContent).slice(0,10)).join('|').slice(0,70) };
  });
  return JSON.stringify(dds.filter(d => d.vis));
})()`));
console.log('visible dropdowns:', JSON.stringify(ddInfo));
if (!ddInfo.length) { console.log('DROPDOWN DID NOT OPEN with trusted click'); clearInterval(keeper); process.exit(0); }
// 2. 找「本科」选项坐标并可信点击
const optPos = JSON.parse(await evalJs(`(() => {
  const norm = s => (s||'').replace(/\\s+/g,'');
  const dd = Array.from(document.querySelectorAll('.ud__select__dropdown')).find(d => d.getBoundingClientRect().height > 0);
  const opt = Array.from(dd.querySelectorAll('.rc-virtual-list-holder-inner > *')).find(c => norm(c.textContent) === '本科');
  if (!opt) return 'null';
  const r = opt.getBoundingClientRect();
  return JSON.stringify({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), cls: String(opt.className).slice(0,50) });
})()`));
console.log('option pos:', JSON.stringify(optPos));
await mouseClick(optPos.x, optPos.y);
await new Promise((r) => setTimeout(r, 800));
// 3. 读提交状态
console.log('result:', await evalJs(`(() => {
  const it = document.querySelector('#formily-item-degree');
  const norm = s => (s||'').replace(/\\s+/g,'');
  return JSON.stringify({
    selectorText: norm(it.querySelector('[class*="select__selector"]').textContent),
    shellCls: String(it.querySelector('.ud__select').className).slice(0, 90),
    ddOpen: Array.from(document.querySelectorAll('.ud__select__dropdown')).some(d => d.getBoundingClientRect().height > 0),
  });
})()`));
clearInterval(keeper);
page.ws.close(); browser.ws.close();
process.exit(0);
