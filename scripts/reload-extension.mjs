// 重载扩展（chrome://extensions 的 dev-reload-button）
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const ext = list.find((t) => (t.url || '') === 'chrome://extensions/');
if (!ext) { console.log('chrome://extensions page not open'); process.exit(1); }
const ws = new WebSocket(ext.webSocketDebuggerUrl);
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
const r = await send('Runtime.evaluate', { expression: `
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
`, returnByValue: true });
console.log(r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails).slice(0, 300));
ws.close();
