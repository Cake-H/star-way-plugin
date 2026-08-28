const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
const r = await send('Runtime.evaluate', { expression: `
  (function(){
    const inp = document.querySelector('input[data-form-field-id="school"]');
    if (!inp) return 'no input';
    const chain = [];
    let n = inp;
    for (let i = 0; i < 8 && n; i++) {
      chain.push(n.tagName + '.' + String(n.className || '').slice(0, 70) + (n.id ? '#' + n.id : ''));
      n = n.parentElement;
    }
    return chain.join(' | ');
  })()
`, returnByValue: true });
console.log(JSON.stringify(r, null, 1).slice(0, 1500));
ws.close();
process.exit(0);
