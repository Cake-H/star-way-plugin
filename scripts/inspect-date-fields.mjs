// 直接检查字节页面：所有时间字段的当前值 + 描边状态
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
if (!t) { console.log('no tab'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params, timeoutMs = 25000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const r = await send('Runtime.evaluate', { expression: `(() => {
  const norm = (s) => (s || '').replace(/\\s+/g, '');
  const out = [];
  // 找所有题面含「时间」的 formily-item
  const items = Array.from(document.querySelectorAll('[class*="formily-item"]')).filter((it) => {
    const lab = it.querySelector('[class*="form-item-label"], label');
    return lab && /时间/.test(lab.textContent || '');
  });
  out.push('时间 fields: ' + items.length);
  items.forEach((it, k) => {
    const lab = it.querySelector('[class*="form-item-label"], label');
    const name = norm(lab ? lab.textContent : '?').slice(0, 12);
    const rc = it.getBoundingClientRect();
    const inputs = Array.from(it.querySelectorAll('input')).map((i) => i.value || '(空)').join(' / ');
    // 描边：自己或子元素上有 ring 属性/错误类
    const ringEl = it.querySelector('[data-sa-af-ring]') || (it.hasAttribute('data-sa-af-ring') ? it : null);
    const cls = ringEl ? (ringEl.className || '').toString() : '';
    const isErr = /err/i.test(cls);
    const isDone = /done/i.test(cls);
    const marked = it.querySelector('[data-sa-filled]') ? 'FILLED' : '';
    const blockReason = (it.querySelector('[data-sa-block-reason]') || {}).dataset?.saBlockReason || '';
    out.push(k + ' | ' + name + ' | rect.top=' + Math.round(rc.top) + ' | vals: ' + inputs + ' | ' + (ringEl ? (isErr ? 'RED-ERR' : isDone ? 'done-ring' : 'ring') : 'no-ring') + ' ' + marked + (blockReason ? ' blocked=' + blockReason : ''));
  });
  return out.join('\\n');
})()`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 400));
ws.close(); process.exit(0);
