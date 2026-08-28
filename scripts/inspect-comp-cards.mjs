// 解剖竞赛卡字段：有几个、可见性、各自点开能否枚举选项
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const mkConn = async (url) => {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const send = (method, params, timeoutMs = 20000) => new Promise((res) => {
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
const evalJs = async (expression, ms = 40000) => {
  const r = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, ms);
  if (r.__timeout) return 'TIMEOUT';
  if (r.result?.exceptionDetails) return 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 500);
  return r.result?.result?.value;
};
console.log(await evalJs(`(async () => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  // 找所有题面为「竞赛名称」的 formily-item
  const items = Array.from(document.querySelectorAll('[class*="formily-item"]')).filter((it) => {
    const lab = it.querySelector('[class*="form-item-label"], label, [class*="FormItemLabel"]');
    return lab && norm(lab.textContent) === '竞赛名称';
  });
  out.push('竞赛名称 items=' + items.length);
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    const shell = it.querySelector('.ud__select');
    const sel = shell ? shell.querySelector('[class*="select__selector"]') : null;
    const inp = it.querySelector('input');
    const r = (sel || it).getBoundingClientRect();
    out.push('--- item' + k + ': rect=' + Math.round(r.top) + ',' + Math.round(r.left) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) +
      ' shell=' + !!shell + ' inputVal=' + (inp ? inp.value : '?') +
      ' fid=' + (it.getAttribute('data-form-field-id') || (it.querySelector('[data-form-field-id]') || {}).getAttribute?.('data-form-field-id') || '?'));
    if (!sel) continue;
    // 滚到视野内再点开
    sel.scrollIntoView({ block: 'center' });
    await sleep(400);
    const rc = sel.getBoundingClientRect();
    const fire = (el, ty, c) => {
      const base = { bubbles: true, cancelable: true, view: window, clientX: c.x, clientY: c.y, button: 0 };
      el.dispatchEvent(new (ty.startsWith('pointer') ? PointerEvent : MouseEvent)(ty, { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    };
    const c = { x: rc.left + rc.width / 2, y: rc.top + rc.height / 2 };
    ['pointerdown','mousedown','pointerup','mouseup','click'].forEach((ty) => fire(sel, ty, c));
    await sleep(1000);
    const dds = Array.from(document.querySelectorAll('.ud__select__dropdown')).filter((d) => d.getBoundingClientRect().height >= 8);
    const desc = dds.map((d) => {
      const dr = d.getBoundingClientRect();
      const items2 = Array.from(d.querySelectorAll('.ud__select__list__item')).map((o) => norm(o.textContent).slice(0, 6));
      const tree = d.querySelectorAll('.ud__tree__node').length;
      return 'dd@' + Math.round(dr.top) + ' items=' + items2.length + (tree ? ' tree=' + tree : '') + ' [' + items2.slice(0, 4).join('|') + ']';
    });
    out.push('  click → ' + (desc.join(' ; ') || 'NO DROPDOWN'));
    const ae = document.activeElement;
    if (ae) ae.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    ['pointerdown','mousedown','pointerup','mouseup','click'].forEach((ty) => {
      const base = { bubbles: true, cancelable: true, view: window };
      document.documentElement.dispatchEvent(new (ty.startsWith('pointer') ? PointerEvent : MouseEvent)(ty, { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    });
    await sleep(500);
  }
  return out.join('\\n');
})()`, 60000));
clearInterval(keeper); page.ws.close(); browser.ws.close();
process.exit(0);
