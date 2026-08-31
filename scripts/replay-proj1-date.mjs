// 重放 #24（项目1 起止时间 2026-04~2026-06）观察完整日志
const fs = await import('node:fs');
const j = JSON.parse(fs.readFileSync(process.env.TEMP + '/task-final-full.json', 'utf8'));
const asgs = j.data.result.assignments;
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
      const txt = (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      if (txt.includes('[sa')) consoleLines.push(txt);
    }
  };
  const send = (method, params, timeoutMs = 25000) => new Promise((res) => {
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
const code = fs.readFileSync('test/apply-harness.js', 'utf8');
await page.send('Runtime.evaluate', { expression: code }, 30000);
await new Promise((r) => setTimeout(r, 300));

page.consoleLines.length = 0;
const r = await page.send('Runtime.evaluate', { expression: `(async () => {
  const a = ${JSON.stringify(asgs[23])};
  const out = [];
  // 诊断：ctrl 的 ud 壳检查为何可能失败
  const el = document.querySelector(a.selector);
  out.push('sel -> ' + (el ? el.tagName + ' connected=' + el.isConnected + ' marked=' + el.hasAttribute('data-sa-filled') + ' val=' + (el.value || '(空)') : 'NULL'));
  if (el) {
    const shell = el.closest('.throne-biz-date-range-picker-wrapper');
    out.push('throne shell: ' + (shell ? 'YES' : 'NO'));
    // 列出祖先类名链
    let cur = el, chain = [];
    for (let i = 0; i < 6 && cur; i++) { chain.push((cur.className || '').toString().slice(0, 45)); cur = cur.parentElement; }
    out.push('ancestors: ' + chain.join(' < '));
  }
  const steps = window.__applyAPI.expandAssignmentSteps(a);
  out.push('steps=' + steps.map((s) => s.targetRole + ':' + s.value).join(' | '));
  for (const s of steps) {
    const ok = await window.__applyAPI.applyOneAssignmentAsync(s);
    out.push('step ' + s.targetRole + '=' + s.value + ' -> ' + ok);
  }
  const el2 = document.querySelector(a.selector);
  const sub = document.querySelector(a.subAssignments[0].selector);
  out.push('final start=' + (el2 ? el2.value : 'NULL') + ' end=' + (sub ? sub.value : 'NULL'));
  return out.join('\\n');
})()`, returnByValue: true, awaitPromise: true }, 120000);
console.log(r.__timeout ? 'TIMEOUT' : (r.result?.result?.value ?? ('EXC ' + JSON.stringify(r.result?.exceptionDetails).slice(0, 400))));
console.log('=== logs ===');
console.log(page.consoleLines.join('\n') || '(no logs)');
clearInterval(keeper); page.ws.close(); browser.ws.close();
process.exit(0);
