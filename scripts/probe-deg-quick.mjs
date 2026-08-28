// 快速检查：注入 harness 后枚举字段 + 单跑学历
const fs = await import('node:fs');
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
      if (txt.includes('[sa-')) consoleLines.push(txt);
    }
  };
  const send = (method, params, timeoutMs = 15000) => new Promise((res) => {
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
const inj = await page.send('Runtime.evaluate', { expression: code }, 30000);
console.log('inject:', inj.__timeout ? 'TIMEOUT' : (inj.result?.exceptionDetails ? 'EXC ' + JSON.stringify(inj.result.exceptionDetails).slice(0, 300) : 'ok'));
await new Promise((r) => setTimeout(r, 300));
page.consoleLines.length = 0; // 丢掉 Runtime.enable 的历史回放

const r = await page.send('Runtime.evaluate', {
  expression: `(async () => {
    console.log('[sa-dd] probe marker start');
    if (!window.__applyAPI) return 'no __applyAPI';
    const out = [];
    // 先填学校（真实流程中级联上游），否则学历会被级联守卫跳过
    const asmS = window.__applyAPI.assignmentForLabel('学校名称', '江苏科技大学');
    if (asmS) out.push('school -> ' + JSON.stringify(await window.__applyAPI.applyOneAssignmentAsync(asmS)));
    else out.push('school no field');
    const asmM = window.__applyAPI.assignmentForLabel('专业', '计算机科学与技术');
    if (asmM) out.push('major -> ' + JSON.stringify(await window.__applyAPI.applyOneAssignmentAsync(asmM)));
    else out.push('major no field');
    const asm = window.__applyAPI.assignmentForLabel('学历', '本科');
    if (!asm) return out.join('\\n') + '\\nno field 学历';
    out.push('asm mode=' + asm.interactionMode + ' -> ' + JSON.stringify(await window.__applyAPI.applyOneAssignmentAsync(asm)));
    return out.join('\\n');
  })()`,
  returnByValue: true, awaitPromise: true,
}, 120000);
console.log('apply:', r.__timeout ? 'TIMEOUT' : (r.result?.result?.value ?? ('EXC ' + JSON.stringify(r.result?.exceptionDetails).slice(0, 400))));
console.log('=== logs ===');
console.log(page.consoleLines.slice(0, 200).join('\n'));
clearInterval(keeper); page.ws.close(); browser.ws.close();
process.exit(0);
