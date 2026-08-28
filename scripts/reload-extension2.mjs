// reload v3：先刷新 chrome://extensions 再点重载
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const ext = list.find((t) => (t.url || '') === 'chrome://extensions/');
if (!ext) { console.log('chrome://extensions page not open'); process.exit(1); }
const ws = new WebSocket(ext.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params) => Promise.race([
  new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); }),
  new Promise((res) => setTimeout(() => res({ timeout: true }), 12000)),
]);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
console.log('open. reloading extensions page...');
console.log('Page.enable:', JSON.stringify((await send('Page.enable', {})).result ?? 'timeout'));
console.log('Page.reload:', JSON.stringify((await send('Page.reload', { ignoreCache: true })).result ?? 'timeout'));
await new Promise((r) => setTimeout(r, 4000));
// 重新连接（reload 后旧 session 可能失效）
const list2 = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const ext2 = list2.find((t) => (t.url || '') === 'chrome://extensions/');
const ws2 = new WebSocket(ext2.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws2.onopen = res; ws2.onerror = rej; });
const r = await Promise.race([
  new Promise((res) => {
    ws2.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) res(m); };
    ws2.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `
      (function(){
        const mgr = document.querySelector('extensions-manager');
        const list = mgr && mgr.shadowRoot && mgr.shadowRoot.querySelector('extensions-item-list');
        const items = list && list.shadowRoot ? Array.from(list.shadowRoot.querySelectorAll('extensions-item')) : [];
        for (const it of items) {
          const name = it.shadowRoot && it.shadowRoot.querySelector('#name');
          if (name && name.textContent.includes('智能求职助手')) {
            const btn = it.shadowRoot.querySelector('#dev-reload-button');
            if (btn) { btn.click(); return 'reloaded: ' + name.textContent.trim(); }
            return 'no reload button for ' + name.textContent.trim();
          }
        }
        return 'extension not found (' + items.length + ' items)';
      })()
    `, returnByValue: true } }));
  }),
  new Promise((res) => setTimeout(() => res({ timeout: true }), 15000)),
]);
console.log('result:', JSON.stringify(r.result?.result?.value ?? r).slice(0, 300));
process.exit(0);
