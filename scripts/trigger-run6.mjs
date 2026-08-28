// 触发真实填入：确保悬浮面板打开 → 在 popup iframe 里点 #btn-smart-fill
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find((t) => (t.url || '').includes('zhaopin.meituan.com'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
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
// 1) 面板是否已开
const st = await send('Runtime.evaluate', { expression: `
  (function(){
    const host = document.querySelector('#sa-float-panel-host, [id*="float-panel"], [data-sa-panel]');
    return host ? 'open' : 'closed';
  })()
`, returnByValue: true });
console.log('panel:', st.result?.result?.value);
if (st.result?.result?.value !== 'open') {
  // 通过 SW 打开面板
  const sw = list.find((t) => (t.url || '').startsWith('chrome-extension://') && (t.url || '').includes('service-worker'));
  if (sw) {
    const ws2 = new WebSocket(sw.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws2.onopen = res; ws2.onerror = rej; });
    let id2 = 100;
    const pending2 = new Map();
    ws2.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending2.has(m.id)) { pending2.get(m.id)(m); pending2.delete(m.id); }
    };
    const send2 = (method, params) => new Promise((res) => {
      const i = ++id2;
      pending2.set(i, res);
      ws2.send(JSON.stringify({ id: i, method, params }));
    });
    await send2('Runtime.evaluate', { expression: `
      chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
        if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, {type: 'TOGGLE_FLOAT_PANEL'});
      });
    'sent'` });
    ws2.close();
    await new Promise((r) => setTimeout(r, 1500));
  }
}
// 2) 找到 popup iframe target 并点击智能填入
const list2 = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const popup = list2.find((t) => (t.url || '').includes('popup.html'));
if (!popup) { console.log('NO POPUP TARGET'); process.exit(1); }
const ws3 = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws3.onopen = res; ws3.onerror = rej; });
let id3 = 200;
const pending3 = new Map();
ws3.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending3.has(m.id)) { pending3.get(m.id)(m); pending3.delete(m.id); }
};
const send3 = (method, params) => new Promise((res) => {
  const i = ++id3;
  pending3.set(i, res);
  ws3.send(JSON.stringify({ id: i, method, params }));
});
const r = await send3('Runtime.evaluate', { expression: `
  (function(){
    const btn = document.querySelector('#btn-smart-fill');
    if (!btn) return 'no button';
    if (btn.disabled) return 'already disabled (running?)';
    btn.click();
    return 'clicked, disabled=' + btn.disabled;
  })()
`, returnByValue: true });
console.log('fill:', r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails));
ws3.close();
ws.close();
