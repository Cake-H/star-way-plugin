// 新开 chrome://extensions → 点重载 → 关标签
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const wsB = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsB.onopen = res; wsB.onerror = rej; });
let idB = 1;
const pendingB = new Map();
wsB.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pendingB.has(m.id)) { pendingB.get(m.id)(m); pendingB.delete(m.id); }
};
const sendB = (method, params) => new Promise((res) => {
  const i = ++idB;
  pendingB.set(i, res);
  wsB.send(JSON.stringify({ id: i, method, params }));
});
const created = await sendB('Target.createTarget', { url: 'chrome://extensions/' });
const tid = created.result?.targetId;
console.log('created extensions tab:', tid);
await new Promise((r) => setTimeout(r, 3000));

// 找到该页 target 并评估
let ext = null;
for (let i = 0; i < 10 && !ext; i++) {
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  ext = list.find((t) => (t.url || '') === 'chrome://extensions/');
  if (!ext) await new Promise((r) => setTimeout(r, 1000));
}
if (!ext) { console.log('extensions page never appeared'); process.exit(1); }
const ws = new WebSocket(ext.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let done = false;
for (let attempt = 0; attempt < 5 && !done; attempt++) {
  const r = await Promise.race([
    new Promise((res) => {
      ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) res(m); };
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `
        (function(){
          const mgr = document.querySelector('extensions-manager');
          const list = mgr && mgr.shadowRoot && mgr.shadowRoot.querySelector('extensions-item-list');
          const items = list && list.shadowRoot ? Array.from(list.shadowRoot.querySelectorAll('extensions-item')) : [];
          for (const it of items) {
            const name = it.shadowRoot && it.shadowRoot.querySelector('#name');
            if (name && name.textContent.includes('智能投递助手')) {
              const btn = it.shadowRoot.querySelector('#dev-reload-button');
              if (btn) { btn.click(); return 'reloaded: ' + name.textContent.trim(); }
              return 'no reload button';
            }
          }
          return 'extension not found (' + items.length + ' items)';
        })()
      `, returnByValue: true } }));
    }),
    new Promise((res) => setTimeout(() => res({ timeout: true }), 8000)),
  ]);
  const v = r.result?.result?.value;
  console.log('attempt', attempt, '→', v ?? 'timeout');
  if (typeof v === 'string' && v.startsWith('reloaded')) done = true;
  else await new Promise((r2) => setTimeout(r2, 2000));
}
ws.close();
if (tid) { await sendB('Target.closeTarget', { targetId: tid }); console.log('extensions tab closed'); }
process.exit(done ? 0 : 1);
