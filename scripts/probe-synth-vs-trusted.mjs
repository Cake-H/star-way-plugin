// 实验：可信点击打开下拉 → 合成事件点击可见选项，看是否提交
// 先测「证书名称」字段（当前为空，选项含 教师资格证/其他）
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
// 用「语言」字段（formily-item-language? 先找）—— 改用精通程度旁边语言太麻烦，直接用学历类型 education_type
const pos = JSON.parse(await evalJs(`(async () => {
  const it = document.querySelector('[data-form-field-id="education_type"]')?.closest('[class*="formily-item"]')
    || document.querySelector('#formily-item-education_type');
  if (!it) return 'null';
  it.scrollIntoView({ block: 'center' });
  await new Promise(r => setTimeout(r, 500));
  const sel = it.querySelector('[class*="select__selector"]');
  const r = sel.getBoundingClientRect();
  return JSON.stringify({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) });
})()`, true));
console.log('selector pos:', JSON.stringify(pos));
await mouseClick(pos.x, pos.y);
await new Promise((r) => setTimeout(r, 1200));
console.log('visible dd:', await evalJs(`(() => {
  const norm = s => (s||'').replace(/\\s+/g,'');
  const dds = Array.from(document.querySelectorAll('.ud__select__dropdown')).filter(d => d.getBoundingClientRect().height > 0);
  return JSON.stringify(dds.map(d => Array.from(d.querySelectorAll('.rc-virtual-list-holder-inner > *')).map(c => norm(c.textContent).slice(0,12)).join('|')));
})()`));
// 合成事件点击「统招全日制」
console.log('synthetic click result:', await evalJs(`(() => {
  const norm = s => (s||'').replace(/\\s+/g,'');
  const dd = Array.from(document.querySelectorAll('.ud__select__dropdown')).find(d => d.getBoundingClientRect().height > 0);
  if (!dd) return 'no visible dd';
  const opt = Array.from(dd.querySelectorAll('.rc-virtual-list-holder-inner > *')).find(c => norm(c.textContent) === '统招全日制');
  if (!opt) return 'option not found';
  const fire = (el, type) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, view: window }));
  const r = opt.getBoundingClientRect();
  ['pointerover','mouseover','pointerdown','mousedown','pointerup','mouseup','click'].forEach(ty => fire(opt, ty));
  return 'clicked, rect h=' + Math.round(r.height);
})()`));
await new Promise((r) => setTimeout(r, 800));
console.log('state after synthetic click:', await evalJs(`(() => {
  const it = document.querySelector('[data-form-field-id="education_type"]')?.closest('[class*="formily-item"]')
    || document.querySelector('#formily-item-education_type');
  const norm = s => (s||'').replace(/\\s+/g,'');
  return JSON.stringify({
    selectorText: norm(it.querySelector('[class*="select__selector"]').textContent),
    ddOpen: Array.from(document.querySelectorAll('.ud__select__dropdown')).some(d => d.getBoundingClientRect().height > 0),
  });
})()`));
clearInterval(keeper);
page.ws.close(); browser.ws.close();
process.exit(0);
