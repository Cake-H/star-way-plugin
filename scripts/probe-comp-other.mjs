// 竞赛名称「其他」点击变体实验 + 城市树节点点击验证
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
await page.send('Runtime.enable');
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const browser = await mkConn(ver.webSocketDebuggerUrl);
await browser.send('Target.activateTarget', { targetId: t.id });
const keeper = setInterval(() => { browser.send('Target.activateTarget', { targetId: t.id }); }, 8000);
const evalJs = async (expression, ms = 30000) => {
  const r = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, ms);
  if (r.__timeout) return 'TIMEOUT';
  if (r.result?.exceptionDetails) return 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400);
  return r.result?.result?.value;
};

console.log(await evalJs(`(async () => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const items = Array.from(document.querySelectorAll('[data-form-field-id]'));
  const compItem = items.find((n) => {
    const row = n.closest('[class*="form-item"], [class*="formily-item"]') || n.parentElement;
    return row && norm(row.textContent).includes('竞赛名称');
  });
  if (!compItem) return 'no competition field';
  const shell = compItem.closest('.ud__select') || compItem.parentElement.querySelector('.ud__select');
  const sel = shell.querySelector('[class*="select__selector"]') || shell;
  const inp = shell.querySelector('input');
  const state = () => norm((shell.querySelector('[class*="select__selector"]') || shell).textContent);
  const fire = (el, ty, coords) => {
    const base = { bubbles: true, cancelable: true, view: window };
    if (coords) { base.clientX = coords.x; base.clientY = coords.y; base.button = 0; }
    el.dispatchEvent(new (ty.startsWith('pointer') ? PointerEvent : MouseEvent)(ty, coords ? { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true } : base));
  };
  const clickSeq = (el) => { const r = el.getBoundingClientRect(); const c = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; ['pointerdown','mousedown','pointerup','mouseup','click'].forEach((ty) => fire(el, ty, c)); };
  const findOther = () => Array.from(document.querySelectorAll('.ud__select__list__item')).find((o) => o.getBoundingClientRect().height >= 8 && /^其他$/.test(norm(o.textContent).replace(/[（(].*$/, '')));
  const ddVis = () => Array.from(document.querySelectorAll('.ud__select__dropdown')).filter((d) => d.getBoundingClientRect().height >= 8).length;

  shell.scrollIntoView({ block: 'center' });
  await sleep(300);

  // 变体 A：先 focus 搜索框（聚焦态）再点选项
  inp.focus();
  clickSeq(inp);
  await sleep(800);
  let other = findOther();
  out.push('A: ddVis=' + ddVis() + ' other=' + !!other + ' inputVal=' + inp.value);
  if (other) {
    clickSeq(other);
    await sleep(700);
    out.push('A after: state=' + state() + ' otherCls=' + other.className + ' ddVis=' + ddVis());
  }
  if (state().includes('其他')) return out.join('\\n') + '\\nA OK';

  // 变体 B：mousedown 在选项上，但 mouseup/click 也补齐 + 先 hover
  other = findOther();
  if (!other) { clickSeq(sel); await sleep(700); other = findOther(); }
  if (other) {
    fire(other, 'pointerover'); fire(other, 'mouseover'); fire(other, 'mouseenter');
    await sleep(150);
    fire(other, 'pointerdown'); fire(other, 'mousedown');
    await sleep(80);
    fire(other, 'pointerup'); fire(other, 'mouseup'); fire(other, 'click');
    await sleep(700);
    out.push('B after: state=' + state() + ' otherCls=' + other.className + ' ddVis=' + ddVis());
  }
  if (state().includes('其他')) return out.join('\\n') + '\\nB OK';

  // 变体 C：键盘——输入框聚焦后 ArrowDown 高亮 + Enter
  inp.focus();
  clickSeq(inp);
  await sleep(700);
  for (const [ty, code] of [['keydown', 'ArrowDown'], ['keyup', 'ArrowDown']]) {
    inp.dispatchEvent(new KeyboardEvent(ty, { key: code, code: code, bubbles: true, cancelable: true }));
  }
  await sleep(300);
  for (const ty of ['keydown', 'keypress', 'keyup']) {
    inp.dispatchEvent(new KeyboardEvent(ty, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
  }
  await sleep(700);
  out.push('C after: state=' + state() + ' ddVis=' + ddVis());

  // 选项 HTML 结构
  other = findOther();
  if (other) out.push('other html=' + other.outerHTML.slice(0, 400));
  return out.join('\\n');
})()`));

clearInterval(keeper); page.ws.close(); browser.ws.close();
process.exit(0);
