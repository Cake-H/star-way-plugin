// 找 3 个学校 input 各自的祖先链
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
const r = await new Promise((res) => {
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) res(m); };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `
    (function(){
      const inputs = Array.from(document.querySelectorAll('input[data-form-field-id="school"]'));
      return inputs.map((inp, i) => {
        const chain = [];
        let cur = inp;
        for (let d = 0; d < 14 && cur && cur !== document.body; d++) {
          const cid = cur.id ? '#' + cur.id : '';
          const cls = String(cur.className || '').split(' ').slice(0, 2).join('.');
          chain.push(cur.tagName + cid + (cls ? '.' + cls : ''));
          cur = cur.parentElement;
        }
        const vis = inp.getBoundingClientRect().height > 0;
        const inEduList = !!inp.closest('#formily-item-education_list');
        return 'INPUT' + i + ' vis=' + vis + ' inEduList=' + inEduList + '\\n  ' + chain.join(' < ');
      }).join('\\n');
    })()
  `, returnByValue: true } }));
});
console.log(r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails).slice(0,300));
ws.close();
