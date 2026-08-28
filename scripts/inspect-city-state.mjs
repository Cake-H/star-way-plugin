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
  if (r.result?.exceptionDetails) return 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400);
  return r.result?.result?.value;
};
console.log(await evalJs(`(async () => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const fid = document.querySelector('[data-form-field-id="preferred_city_list"]');
  if (!fid) return 'no city field';
  const shell = fid.closest('.ud__select') || fid.querySelector('.ud__select');
  const sel = shell.querySelector('[class*="select__selector"]');
  out.push('shellText(now)=' + norm(sel.textContent));
  out.push('shellHtml=' + sel.innerHTML.slice(0, 400));
  const ddVis = () => Array.from(document.querySelectorAll('.ud__select__dropdown')).filter((d) => d.getBoundingClientRect().height >= 8).length;
  out.push('ddVis=' + ddVis());
  // 深圳节点勾选态（含隐藏预渲染）
  const szAll = Array.from(document.querySelectorAll('.ud__tree__node')).filter((n) => norm(n.textContent) === '深圳');
  out.push('szNodes=' + szAll.length + ' checked=' + szAll.map((n) => { const i = n.querySelector('input[type=checkbox]'); return i ? String(i.checked) : '?'; }).join(','));
  // 尝试关闭弹层后再读
  const ae = document.activeElement;
  out.push('activeElement=' + (ae ? ae.tagName + '.' + String(ae.className).slice(0, 40) : 'null'));
  if (ae instanceof HTMLElement) {
    ae.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    ae.blur();
  }
  await sleep(500);
  out.push('afterEsc ddVis=' + ddVis() + ' shellText=' + norm(sel.textContent));
  return out.join('\\n');
})()`));
clearInterval(keeper); page.ws.close(); browser.ws.close();
process.exit(0);
