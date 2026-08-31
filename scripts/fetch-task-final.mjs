// 从 popup 上下文取 token 并拉取任务终批结果
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const popup = list.find((x) => (x.url || '').includes('popup.html'));
if (!popup) { console.log('no popup'); process.exit(1); }
const ws = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (params, timeoutMs = 20000) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, timeoutMs);
});
// 用 popup 里的 fetch 直接请求（自带同源/凭证逻辑不可用时手动加 token）
const r = await send({ expression: `(async () => {
  const st = await chrome.storage.local.get(null);
  const keys = Object.keys(st);
  const tokenKey = keys.find((k) => /token|auth|jwt/i.test(k));
  const token = tokenKey ? (typeof st[tokenKey] === 'string' ? st[tokenKey] : (st[tokenKey]?.token || st[tokenKey]?.accessToken || '')) : '';
  if (!token) return 'NO TOKEN; keys=' + keys.join(',');
  const resp = await fetch('http://localhost:8089/api/v1/plugin/resume/autofill-plan/tasks/edc41a06-a57e-4965-8edd-7243e374e891', {
    headers: { Authorization: 'Bearer ' + token },
  });
  const j = await resp.json();
  const asgs = j.data?.result?.assignments || j.data?.partialResult?.assignments || [];
  const lines = asgs.map((a, k) => {
    const subs = (a.subAssignments || []).map((s) => s.targetRole + '=' + s.value).join(', ');
    return String(k + 1).padStart(2) + ' | ' + (a.labelText || a.i18nLabel || '?') + ' => ' + JSON.stringify(a.value) + ' | mode=' + (a.interactionMode || '-') + (subs ? ' | subs: ' + subs : '');
  });
  return 'HTTP ' + resp.status + ' assignments=' + asgs.length + '\\n' + lines.join('\\n') + '\\nblocked: ' + JSON.stringify((j.data?.result?.blockedFields || j.data?.partialResult?.blockedFields || []).map((b) => b.i18nLabel || b.userHint));
})()`, returnByValue: true, awaitPromise: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r).slice(0, 500));
ws.close(); process.exit(0);
