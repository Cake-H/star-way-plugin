// 在页面上实测三条起止时间选择器的解析结果
const fs = await import('node:fs');
const j = JSON.parse(fs.readFileSync(process.env.TEMP + '/task-final-full.json', 'utf8'));
const asgs = j.data.result.assignments;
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
for (const idx of [20, 21, 23, 25]) {
  const a = asgs[idx];
  const r = await send('Runtime.evaluate', { expression: `(() => {
    const a = ${JSON.stringify({ selector: a.selector, subSel: (a.subAssignments || [])[0]?.selector })};
    const out = [];
    const els = document.querySelectorAll(a.selector);
    out.push('main matches=' + els.length);
    els.forEach((el, k) => {
      const rc = el.getBoundingClientRect();
      let row = el.closest('[class*="apply-form-array-card"]');
      const cardTxt = row ? (row.innerText || '').replace(/\\s+/g, '').slice(0, 30) : '-';
      out.push('  [' + k + '] rect=' + Math.round(rc.top) + ',' + Math.round(rc.left) + ' ' + Math.round(rc.width) + 'x' + Math.round(rc.height) +
        ' connected=' + el.isConnected + ' marked=' + (el.hasAttribute('data-sa-filled')) +
        ' val=' + (el.value || '(空)') + ' card=' + cardTxt);
    });
    const subs = document.querySelectorAll(a.subSel || '__none__');
    out.push('sub matches=' + subs.length);
    return out.join('\\n');
  })()`, returnByValue: true });
  console.log('=== #' + (idx + 1) + ' ' + a.value + ' ===');
  console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails).slice(0, 300));
}
ws.close(); process.exit(0);
