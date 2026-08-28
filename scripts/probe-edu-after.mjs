// run11 后页面实况：教育卡数、每个学校 label 的归属
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
const r = await new Promise((res) => {
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) res(m); };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `
    (function(){
      const eduList = document.querySelector('#formily-item-education_list');
      const cardWrap = eduList ? eduList.querySelector('[class*="apply-form-array-card"]') : null;
      const cards = cardWrap ? Array.from(cardWrap.children) : [];
      const cardInfo = cards.map((c, i) => {
        const isAdd = /添加/.test((c.textContent||'').slice(0,20));
        const inputs = c.querySelectorAll('input').length;
        const schoolLabels = Array.from(c.querySelectorAll('label')).filter(l => (l.textContent||'').includes('学校')).length;
        const cls = String(c.className).split(' ')[0].slice(0, 40);
        return 'card' + i + ' cls=' + cls + ' inputs=' + inputs + ' schoolLabels=' + schoolLabels + (isAdd ? ' [ADD-BAR]' : '');
      });
      // 全页学校 label 归属
      const all = [];
      document.querySelectorAll('label').forEach(l => {
        const tx = (l.textContent||'').replace(/\\s+/g,'');
        if (!tx.includes('学校')) return;
        const card = l.closest('[class*="apply-form-array-card-content"]');
        const idx = card ? cards.indexOf(card) : -1;
        all.push(tx.slice(0,8) + ' in card' + idx + ' vis=' + (l.getBoundingClientRect().height > 0));
      });
      // 每个 education card 的学校 input 值
      const schoolVals = Array.from(document.querySelectorAll('#formily-item-education_list input[data-form-field-id="school"]')).map(i => i.value || '(空)');
      return 'cards=' + cards.length + '\\n' + cardInfo.join('\\n') + '\\n--- labels: ' + all.join(' | ') + '\\n--- school values: ' + JSON.stringify(schoolVals);
    })()
  `, returnByValue: true } }));
});
console.log(r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails).slice(0,300));
ws.close();
