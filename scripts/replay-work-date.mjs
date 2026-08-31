// 重放 #22（工作起止时间 2026-04~2026-06）：expand 步骤→逐条 apply→看日志与落值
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
  const a = ${JSON.stringify(asgs[21])};
  const out = [];
  // 模拟批次登记（真实流程在批次开始时会调）
  const steps = window.__applyAPI.expandAssignmentSteps(a);
  out.push('steps=' + steps.length + ' roles=' + steps.map((s) => s.targetRole + ':' + s.value).join(' | '));
  for (const s of steps) {
    const ok = await window.__applyAPI.applyOneAssignmentAsync(s);
    out.push('step ' + s.targetRole + '=' + s.value + ' -> ' + ok);
  }
  // 落值检查
  const el = document.querySelector(a.selector);
  const sub = document.querySelector(a.subAssignments[0].selector);
  out.push('startInput val=' + (el ? el.value : 'NULL') + ' endInput val=' + (sub ? sub.value : 'NULL'));
  return out.join('\\n');
})()`, returnByValue: true, awaitPromise: true }, 120000);
console.log(r.__timeout ? 'TIMEOUT' : (r.result?.result?.value ?? ('EXC ' + JSON.stringify(r.result?.exceptionDetails).slice(0, 400))));
console.log('=== logs ===');
console.log(page.consoleLines.join('\n') || '(no logs)');
clearInterval(keeper); page.ws.close(); browser.ws.close();
process.exit(0);
