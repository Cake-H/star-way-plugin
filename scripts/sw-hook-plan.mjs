// 在扩展 SW 中 hook fetch，捕获 autofill-plan 流量到 globalThis.__planLog
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const sw = list.find((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://'));
if (!sw) { console.error('no sw'); process.exit(1); }
const ws = new WebSocket(sw.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params) => new Promise((res) => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
const expr = `(() => {
  if (globalThis.__planHooked) return 'already hooked, log=' + globalThis.__planLog.length;
  globalThis.__planHooked = true;
  globalThis.__planLog = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async function(...args) {
    const resp = await orig.apply(this, args);
    try {
      const url = String(args[0] && args[0].url ? args[0].url : args[0]);
      if (/autofill-plan\\/tasks/i.test(url)) {
        const clone = resp.clone();
        clone.text().then((t) => {
          globalThis.__planLog.push({ url, at: Date.now(), body: t.slice(0, 200000) });
        }).catch(() => {});
      }
    } catch (e) { /* ignore */ }
    return resp;
  };
  return 'hooked ok';
})()`;
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
if (r.result?.exceptionDetails) {
  console.log('EXC: ' + JSON.stringify(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails));
} else {
  console.log('hook:', JSON.stringify(r.result?.result?.value));
}
ws.close();
