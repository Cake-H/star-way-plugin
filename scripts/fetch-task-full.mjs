// 拉终批完整 JSON 存盘（复用 fetch-task-final 的可用 token 逻辑）
const fs = await import('node:fs');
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
  const st = await chrome.storage.local.get(null);
  const keys = Object.keys(st);
  const tokenKey = keys.find((k) => /token|auth|jwt/i.test(k));
  const token = tokenKey ? (typeof st[tokenKey] === 'string' ? st[tokenKey] : (st[tokenKey]?.token || st[tokenKey]?.accessToken || '')) : '';
  if (!token) return 'NO TOKEN';
  const resp = await fetch('http://localhost:8089/api/v1/plugin/resume/autofill-plan/tasks/edc41a06-a57e-4965-8edd-7243e374e891', { headers: { Authorization: 'Bearer ' + token } });
  return 'HTTP ' + resp.status + '\\n' + JSON.stringify(await resp.json());
})()`, returnByValue: true, awaitPromise: true });
const v = r.result?.result?.value || '';
if (v.startsWith('HTTP 200')) {
  fs.writeFileSync(process.env.TEMP + '/task-final-full.json', v.slice(9));
  console.log('saved, bytes=' + (v.length - 9));
} else {
  console.log(v.slice(0, 300) || JSON.stringify(r).slice(0, 300));
}
ws.close(); process.exit(0);
