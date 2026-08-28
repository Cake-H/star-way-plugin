// 找所有含「学校」的 label 的位置
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
const r = await new Promise((res) => {
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) res(m); };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `
    (function(){
      const out = [];
      document.querySelectorAll('label').forEach(l => {
        const tx = (l.textContent||'').replace(/\\s+/g,'');
        if (!tx.includes('学校')) return;
        const item = l.closest('[id^="formily-item-"]');
        const fi = l.closest('[data-form-field-id]');
        const vis = l.getBoundingClientRect().height > 0;
        out.push(tx.slice(0,10) + ' @' + (item ? item.id : '?') + ' field=' + (fi ? fi.getAttribute('data-form-field-id') : '?') + ' vis=' + vis);
      });
      return out.length ? out.join('\\n') : 'NONE';
    })()
  `, returnByValue: true } }));
});
console.log(r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails).slice(0,300));
ws.close();
