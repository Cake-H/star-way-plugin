// 解剖 degree 节点：有几个、各自位置/可见性、点击后各自打开什么弹层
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
const evalJs = async (expression, ms = 30000) => {
  const r = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, ms);
  if (r.__timeout) return 'TIMEOUT';
  if (r.result?.exceptionDetails) return 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 500);
  return r.result?.result?.value;
};
console.log(await evalJs(`(async () => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const nodes = Array.from(document.querySelectorAll('[data-form-field-id="degree"]'));
  out.push('degree nodes=' + nodes.length);
  for (let k = 0; k < nodes.length; k++) {
    const n = nodes[k];
    const item = n.closest('[class*="formily-item"]') || n.parentElement;
    const r = n.getBoundingClientRect();
    const shell = n.closest('.ud__select') || n.querySelector('.ud__select');
    const sel = shell ? shell.querySelector('[class*="select__selector"]') : null;
    out.push('--- node' + k + ': tag=' + n.tagName + ' rect=' + Math.round(r.top) + ',' + Math.round(r.left) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' visible=' + (r.height >= 8) + ' shellText=' + norm(sel ? sel.textContent : '?') + ' itemLabel=' + norm((item || n).textContent).slice(0, 30));
  }
  // 逐个点开，记录弹层内容
  const fire = (el, ty, c) => {
    const base = { bubbles: true, cancelable: true, view: window };
    if (c) { base.clientX = c.x; base.clientY = c.y; base.button = 0; }
    el.dispatchEvent(new (ty.startsWith('pointer') ? PointerEvent : MouseEvent)(ty, c ? { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true } : base));
  };
  const clickSeq = (el) => { const r = el.getBoundingClientRect(); const c = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; ['pointerdown','mousedown','pointerup','mouseup','click'].forEach((ty) => fire(el, ty, c)); };
  for (let k = 0; k < nodes.length; k++) {
    const n = nodes[k];
    const shell = n.closest('.ud__select') || n.querySelector('.ud__select');
    const sel = shell ? (shell.querySelector('[class*="select__selector"]') || shell) : null;
    if (!sel) { out.push('node' + k + ': no selector'); continue; }
    if (sel.getBoundingClientRect().height < 8) { out.push('node' + k + ': hidden, skip click'); continue; }
    sel.scrollIntoView({ block: 'center' });
    await sleep(300);
    clickSeq(sel);
    await sleep(900);
    const dds = Array.from(document.querySelectorAll('.ud__select__dropdown')).filter((d) => d.getBoundingClientRect().height >= 8);
    const desc = dds.map((d) => {
      const r = d.getBoundingClientRect();
      const items = Array.from(d.querySelectorAll('.ud__select__list__item')).map((o) => norm(o.textContent).slice(0, 6));
      return 'dd@' + Math.round(r.top) + ' items=' + items.join('|');
    });
    out.push('node' + k + ' click → ' + (desc.join(' ; ') || 'NO DROPDOWN'));
    // 关掉
    const ae = document.activeElement;
    if (ae) ae.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    for (const ty of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) fire(document.documentElement, ty);
    await sleep(600);
  }
  return out.join('\\n');
})()`, 60000));
clearInterval(keeper); page.ws.close(); browser.ws.close();
process.exit(0);
