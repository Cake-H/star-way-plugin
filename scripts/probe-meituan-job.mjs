// 点击职位卡片 → 详情页 → 找投递按钮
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
const evalJs = async (expression, ms = 25000) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, ms);
  return r.result?.exceptionDetails ? 'EXC: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300) : r.result?.result?.value;
};
// 点击第一张职位卡（取含「实习生」且面积最小的可点击容器）
console.log(await evalJs(`(() => {
  const cands = Array.from(document.querySelectorAll('[class*="job"], [class*="position"], [class*="card"], li, a'))
    .filter((e) => /实习生|工程师|专员/.test(e.innerText || '') && (e.innerText || '').length < 120);
  if (!cands.length) return 'NO CARD';
  // 取最深的那个（避免点到大容器）
  const el = cands.sort((a, b) => (a.contains(b) ? 1 : -1))[0];
  el.scrollIntoView({ block: 'center' });
  const r = el.getBoundingClientRect();
  ['pointerdown','mousedown','pointerup','mouseup','click'].forEach((ty) => {
    const base = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    el.dispatchEvent(new (ty.startsWith('pointer') ? PointerEvent : MouseEvent)(ty, { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
  });
  return 'clicked: ' + (el.innerText || '').replace(/\\s+/g, ' ').slice(0, 60);
})()`));
await new Promise((r) => setTimeout(r, 5000));
console.log(await evalJs(`(() => {
  const out = [];
  out.push('URL: ' + location.href);
  const btns = Array.from(document.querySelectorAll('button, a, [class*="btn"], [class*="button"]')).filter((e) => /投递|申请|apply/i.test((e.innerText || '').slice(0, 20)));
  btns.slice(0, 6).forEach((b) => out.push('BTN: ' + (b.innerText || '').replace(/\\s+/g, '').slice(0, 20) + ' cls=' + (b.className || '').toString().slice(0, 60)));
  return out.join('\\n');
})()`));
ws.close(); process.exit(0);
