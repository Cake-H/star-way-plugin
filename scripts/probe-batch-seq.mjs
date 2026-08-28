// 验收探针：按 run27 批次顺序复现 —— 学校→专业→教育日期→学历 + 城市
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
      if (txt.includes('[sa-dd]')) consoleLines.push(txt);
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

const code = fs.readFileSync('test/apply-harness.js', 'utf8');
const inj = await page.send('Runtime.evaluate', { expression: code }, 30000);
console.log('inject:', inj.__timeout ? 'TIMEOUT' : (inj.result?.exceptionDetails ? 'EXC' : 'ok'));
await new Promise((r) => setTimeout(r, 300));
page.consoleLines.length = 0;

const r = await page.send('Runtime.evaluate', {
  expression: `(async () => {
    const out = [];
    const apply = async (label, value) => {
      const asm = window.__applyAPI.assignmentForLabel(label, value);
      if (!asm) { out.push(label + ': NO FIELD'); return; }
      const ok = await window.__applyAPI.applyOneAssignmentAsync(asm);
      out.push(label + '=' + value + ' -> ' + ok);
    };
    await apply('学校名称', '江苏科技大学');
    await apply('专业', '计算机科学与技术');
    await apply('期望工作地点', '深圳');
    await apply('学历', '本科');
    await apply('精通程度', '精通');
    return out.join('\\n');
  })()`,
  returnByValue: true, awaitPromise: true,
}, 240000);
console.log(r.__timeout ? 'TIMEOUT' : (r.result?.result?.value ?? ('EXC ' + JSON.stringify(r.result?.exceptionDetails).slice(0, 400))));
console.log('=== logs (ud fast / multi / FAIL) ===');
console.log(page.consoleLines.filter((l) => /ud fast|multi|FAIL|round2/.test(l)).slice(0, 50).join('\n'));
clearInterval(keeper); page.ws.close(); browser.ws.close();
process.exit(0);
