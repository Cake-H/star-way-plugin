// 诊断：用终批第 22 条（工作经历起止时间）原样重放，看解析到哪个控件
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
      const txt = (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      if (txt.includes('[sa')) consoleLines.push(txt);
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

// 从 popup 取完整 assignment #22（带 selector）
const popup = list.find((x) => (x.url || '').includes('popup.html'));
const pop = await mkConn(popup.webSocketDebuggerUrl);
const ar = await pop.send('Runtime.evaluate', { expression: `(async () => {
  const st = await chrome.storage.local.get(null);
  const tk = Object.keys(st).find((k) => /token|auth|jwt/i.test(k));
  const token = tk ? (typeof st[tk] === 'string' ? st[tk] : (st[tk]?.token || '')) : '';
  const resp = await fetch('http://localhost:8089/api/v1/plugin/resume/autofill-plan/tasks/edc41a06-a57e-4965-8edd-7243e374e891', { headers: { Authorization: 'Bearer ' + token } });
  const j = await resp.json();
  const asgs = j.data?.result?.assignments || [];
  return JSON.stringify({ work: asgs[21], proj1: asgs[23] });
})()`, returnByValue: true, awaitPromise: true }, 30000);
const asgData = JSON.parse(ar.result?.result?.value || '{}');
console.log('work selector:', (asgData.work?.selector || '').slice(-80));
console.log('proj1 selector:', (asgData.proj1?.selector || '').slice(-80));

// 注入 harness
const code = fs.readFileSync('test/apply-harness.js', 'utf8');
await page.send('Runtime.evaluate', { expression: code }, 30000);
await new Promise((r) => setTimeout(r, 300));

// 先看第 22 条的 selector 现在解析到什么
page.consoleLines.length = 0;
const probe = await page.send('Runtime.evaluate', { expression: `(async () => {
  const a = ${JSON.stringify(asgData.work)};
  const out = [];
  out.push('label=' + a.labelText + ' value=' + a.value + ' subs=' + JSON.stringify(a.subAssignments));
  // 用选择器直接找
  const el = document.querySelector(a.selector);
  if (!el) { out.push('selector -> NULL'); return out.join('\\n'); }
  const rc = el.getBoundingClientRect();
  out.push('selector -> ' + el.tagName + ' rect=' + Math.round(rc.top) + ',' + Math.round(rc.left) + ' ' + Math.round(rc.width) + 'x' + Math.round(rc.height) + ' connected=' + el.isConnected);
  out.push('el.value=' + (el.value ?? '-'));
  out.push('marked=' + (el.hasAttribute('data-sa-filled') || !!el.closest('[data-sa-filled]')));
  // 该控件所属行的题面
  let row = el.closest('[class*="formily-item"]');
  const lab = row ? row.querySelector('[class*="form-item-label"], label') : null;
  out.push('rowCaption=' + (lab ? lab.textContent.replace(/\\s+/g, '').slice(0, 20) : '?'));
  // 同一选择器命中几个
  out.push('allMatches=' + document.querySelectorAll(a.selector).length);
  return out.join('\\n');
})()`, returnByValue: true, awaitPromise: true }, 30000);
console.log(probe.result?.result?.value || JSON.stringify(probe.result?.exceptionDetails).slice(0, 400));

clearInterval(keeper); page.ws.close(); browser.ws.close(); pop.ws.close();
process.exit(0);
