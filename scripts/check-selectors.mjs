// 拉终批全部 35 条，检查每条 selector 是否为空
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const popup = list.find((x) => (x.url || '').includes('popup.html'));
if (!popup) { console.log('no popup'); process.exit(1); }
const ws = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (params, timeoutMs = 30000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
const r = await send({ expression: `(async () => {
  try {
    const st = await chrome.storage.local.get(null);
    const tk = Object.keys(st).find((k) => /token|auth|jwt/i.test(k));
    const token = tk ? (typeof st[tk] === 'string' ? st[tk] : (st[tk]?.token || '')) : '';
    const resp = await fetch('http://localhost:8089/api/v1/plugin/resume/autofill-plan/tasks/edc41a06-a57e-4965-8edd-7243e374e891', { headers: { Authorization: 'Bearer ' + token } });
    const j = await resp.json();
    const asgs = j.data?.result?.assignments || [];
    return 'HTTP ' + resp.status + ' n=' + asgs.length + '\\n' + asgs.map((a, k) => String(k + 1).padStart(2) + ' | ' + (a.labelText || '?').padEnd(6) +
      ' | sel=' + (a.selector ? 'len' + a.selector.length : 'EMPTY') +
      ' | fid=' + (a.dataFormFieldId || '-') +
      ' | key=' + (a.clientFieldKey || '-') +
      ' | match=' + (a.matchType || '-') +
      ' | val=' + JSON.stringify((a.value || '').slice(0, 16))).join('\\n');
  } catch (e) { return 'ERR ' + e.message; }
})()`, returnByValue: true, awaitPromise: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 400));
ws.close(); process.exit(0);
