// 在悬浮面板 popup.html iframe 中 hook fetch，捕获 autofill-plan 轮询响应
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((t) => (t.url || '').includes('popup.html'));
if (!t) { console.error('no popup target'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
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
  if (window.__planHooked) return 'already hooked, log=' + window.__planLog.length;
  window.__planHooked = true;
  window.__planLog = [];
  const orig = window.fetch;
  window.fetch = async function(...args) {
    const resp = await orig.apply(this, args);
    try {
      const url = String(args[0] && args[0].url ? args[0].url : args[0]);
      if (/autofill-plan/i.test(url)) {
        const clone = resp.clone();
        clone.text().then((t) => {
          window.__planLog.push({ url, at: Date.now(), body: t.slice(0, 400000) });
        }).catch(() => {});
      }
    } catch (e) { /* ignore */ }
    return resp;
  };
  return 'popup hooked ok';
})()`;
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
if (r.result?.exceptionDetails) {
  console.log('EXC: ' + JSON.stringify(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails));
} else {
  console.log(JSON.stringify(r.result?.result?.value));
}
ws.close();
