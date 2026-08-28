// 各模块实际行数清点 + 每个「添加」按钮的归属
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
const r = await new Promise((res) => {
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) res(m); };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `
    (function(){
      const out = [];
      // 所有 formily-item-xxx_list 容器
      document.querySelectorAll('[id$="_list"], [id*="formily-item-"]').forEach(el => {
        if (!/_list$/.test(el.id)) return;
        const cards = el.querySelectorAll('[class*="apply-form-array-card-content"]').length;
        out.push(el.id + ' cards=' + cards);
      });
      // 所有「添加」按钮及其最近 list 容器
      const adds = [];
      document.querySelectorAll('button').forEach(b => {
        const tx = (b.textContent||'').replace(/\\s+/g,'');
        if (!tx.includes('添加')) return;
        const list = b.closest('[id$="_list"]');
        adds.push(tx.slice(0,12) + ' @' + (list ? list.id : 'none'));
      });
      return out.join('\\n') + '\\n--- ADD BUTTONS ---\\n' + adds.join('\\n');
    })()
  `, returnByValue: true } }));
});
console.log(r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails).slice(0,300));
ws.close();
