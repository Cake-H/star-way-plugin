// 通过 CDP 连接扩展 service worker，向匹配 URL 的 tab 转发一条 runtime 消息
// 用法: node scripts/sw-send-message.mjs <urlMatch> <jsonMessage>
const [, , urlMatch, msgJson] = process.argv;
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const sw = list.find((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://'));
if (!sw) throw new Error('no service worker target');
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
const expr = `(async () => {
  const tabs = await chrome.tabs.query({});
  const tab = tabs.find(t => (t.url || '').includes(${JSON.stringify(urlMatch)}));
  if (!tab) return JSON.stringify({ error: 'tab not found' });
  try {
    const r = await chrome.tabs.sendMessage(tab.id, ${msgJson});
    return JSON.stringify({ tabId: tab.id, resp: r ?? null });
  } catch (e) {
    return JSON.stringify({ tabId: tab.id, error: String(e) });
  }
})()`;
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
console.log(JSON.stringify(r.result?.result?.value ?? r.result ?? r));
ws.close();
