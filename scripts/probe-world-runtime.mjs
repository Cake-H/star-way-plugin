// 检查每个隔离世界的 chrome.runtime.id —— 只有属于当前扩展实例的世界能收到消息
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((t) => (t.url || '').includes('zhaopin.meituan.com'));
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
const contexts = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.executionContextCreated') contexts.push(m.params.context);
};
const send = (method, params) => new Promise((res) => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
await send('Runtime.enable', {});
await new Promise((r) => setTimeout(r, 800));
for (const c of contexts) {
  if (c.auxData?.isDefault) continue;
  if (!(c.name || '').includes('智能求职助手')) continue;
  const r = await send('Runtime.evaluate', {
    expression: `(function(){ try { return JSON.stringify({rtid: chrome.runtime && chrome.runtime.id || null, hasPanel: !!document.querySelector('#sa-float-panel-host, [id*="float-panel"]') }); } catch(e){ return 'ERR ' + e.message; } })()`,
    returnByValue: true, contextId: c.id });
  console.log('ctx', c.id, '→', r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails?.exception?.description));
}
await send('Runtime.disable', {});
ws.close();
