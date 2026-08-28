// 活页解剖：1) 城市弹层容器结构 2) 竞赛名称「其他」选项点击实验
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const mkConn = async (url) => {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const consoleLines = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled') {
      const txt = (m.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
      if (txt.includes('[probe]')) consoleLines.push(txt);
    }
  };
  const send = (method, params, timeoutMs = 20000) => new Promise((res) => {
    const i = ++id; pending.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
    setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
  });
  return { ws, send, consoleLines };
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

// === 1. 城市弹层结构 ===
console.log('=== city popup ===');
console.log(await evalJs(`(async () => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const fid = document.querySelector('[data-form-field-id="preferred_city_list"]');
  if (!fid) return 'no city field';
  const shell = fid.closest('.ud__select') || fid.querySelector('.ud__select');
  const sel = shell.querySelector('[class*="select__selector"]');
  const r0 = sel.getBoundingClientRect();
  const fire = (el, ty, coords) => {
    const base = { bubbles: true, cancelable: true, view: window };
    if (coords) { base.clientX = coords.x; base.clientY = coords.y; base.button = 0; }
    el.dispatchEvent(new (ty.startsWith('pointer') ? PointerEvent : MouseEvent)(ty, coords ? { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true } : base));
  };
  const clickSeq = (el) => { const r = el.getBoundingClientRect(); const c = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; ['pointerdown','mousedown','pointerup','mouseup','click'].forEach((ty) => fire(el, ty, c)); };
  fid.scrollIntoView({ block: 'center' });
  await sleep(300);
  clickSeq(sel);
  await sleep(900);
  // 所有可见弹层：类名 + 是否含 tree/checkbox
  const pops = [];
  document.querySelectorAll('div[class*="dropdown"], div[class*="popup"], div[class*="popper"], div[class*="panel"]').forEach((d) => {
    const r = d.getBoundingClientRect();
    if (r.height < 20 || r.width < 40) return;
    if (!d.querySelector('.ud__tree__node, [class*="checkbox"], .ud__select__list__item')) return;
    pops.push(d.className.toString().slice(0, 80) + ' | h=' + Math.round(r.height) + ' tree=' + !!d.querySelector('.ud__tree__node') + ' items=' + d.querySelectorAll('.ud__tree__node').length);
  });
  out.push('visiblePops:\\n' + pops.join('\\n'));
  // .ud__select__dropdown 计数与可见性
  const sdds = Array.from(document.querySelectorAll('.ud__select__dropdown'));
  out.push('selectDropdowns=' + sdds.length + ' visible=' + sdds.filter((d) => d.getBoundingClientRect().height >= 8).length);
  // 深圳节点结构
  const sz = Array.from(document.querySelectorAll('.ud__tree__node')).find((n) => norm(n.textContent) === '深圳' && n.getBoundingClientRect().height >= 8);
  if (sz) {
    out.push('szNode cls=' + sz.className);
    out.push('szNode html=' + sz.outerHTML.slice(0, 500));
  } else out.push('szNode not visible; treeNodes visible=' + Array.from(document.querySelectorAll('.ud__tree__node')).filter((n) => n.getBoundingClientRect().height >= 8).length);
  // 关闭
  fire(document.body, 'pointerdown'); fire(document.body, 'mousedown'); fire(document.body, 'click');
  await sleep(300);
  return out.join('\\n');
})()`));

// === 2. 竞赛名称「其他」点击实验 ===
console.log('=== competition other ===');
console.log(await evalJs(`(async () => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  // 找竞赛名称字段（在竞赛卡片里）
  const items = Array.from(document.querySelectorAll('[data-form-field-id]'));
  const compItem = items.find((n) => {
    const row = n.closest('[class*="form-item"], [class*="formily-item"]') || n.parentElement;
    return row && norm(row.textContent).includes('竞赛名称');
  });
  if (!compItem) return 'no competition field; fids with labels: ' + items.slice(0, 30).map((n) => n.getAttribute('data-form-field-id')).join(',');
  const shell = compItem.closest('.ud__select') || compItem.querySelector('.ud__select') || compItem.parentElement.querySelector('.ud__select');
  out.push('comp shell=' + (shell ? shell.className.toString().slice(0, 50) : 'NONE') + ' fid=' + compItem.getAttribute('data-form-field-id'));
  const sel = shell ? (shell.querySelector('[class*="select__selector"]') || shell) : null;
  if (!sel) return out.join('\\n') + '\\nno selector';
  const fire = (el, ty, coords) => {
    const base = { bubbles: true, cancelable: true, view: window };
    if (coords) { base.clientX = coords.x; base.clientY = coords.y; base.button = 0; }
    el.dispatchEvent(new (ty.startsWith('pointer') ? PointerEvent : MouseEvent)(ty, coords ? { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true } : base));
  };
  const clickSeq = (el) => { const r = el.getBoundingClientRect(); const c = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; ['pointerdown','mousedown','pointerup','mouseup','click'].forEach((ty) => fire(el, ty, c)); };
  shell.scrollIntoView({ block: 'center' });
  await sleep(300);
  clickSeq(sel);
  await sleep(900);
  const items2 = Array.from(document.querySelectorAll('.ud__select__list__item')).filter((o) => o.getBoundingClientRect().height >= 8);
  out.push('visible items: ' + items2.map((o) => norm(o.textContent).slice(0, 14)).join('|'));
  const other = items2.find((o) => /^其他$/.test(norm(o.textContent).replace(/[（(].*$/, '')));
  if (!other) return out.join('\\n') + '\\nno 其他 visible';
  clickSeq(other);
  await sleep(600);
  out.push('after click 其他: otherCls=' + other.className + ' connected=' + other.isConnected);
  out.push('shellText=' + norm(shell.querySelector('[class*="select__selector"]').textContent));
  return out.join('\\n');
})()`));

clearInterval(keeper); page.ws.close(); browser.ws.close();
process.exit(0);
