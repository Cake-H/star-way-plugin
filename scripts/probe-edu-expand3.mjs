// 隔离实验 v3：不刷新（页面已干净），只向 frame 0 发一次 COLLECT_SNAPSHOT，监控卡片数
const SITE = 'jobs.bytedance.com';
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find((x) => (x.url || '').includes(SITE) && x.type === 'page');

// keeper
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const wsB = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsB.onopen = res; wsB.onerror = rej; });
let idB = 900;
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
const keeper = setInterval(() => { sendB('Target.activateTarget', { targetId: page.id }).catch(() => {}); }, 8000);
await sendB('Target.activateTarget', { targetId: page.id });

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

const cardsNow = async () => {
  const r = await send('Runtime.evaluate', { expression: `(document.querySelector('#formily-item-education_list')||document).querySelectorAll('[class*="apply-form-array-card-content"]').length`, returnByValue: true });
  return r.result?.result?.value;
};
console.log('cards before:', await cardsNow());

// 监控点击 添加
await send('Runtime.evaluate', { expression: `
  window.__eduLog = [];
  document.addEventListener('click', (e) => {
    let n = e.target;
    for (let d = 0; d < 4 && n; d++) {
      const txt = ((n.textContent || '') + '').replace(/\\s+/g,'').slice(0,10);
      if (/^添加/.test(txt)) { window.__eduLog.push(Date.now() + ' CLICK_ADD «' + txt + '»'); break; }
      n = n.parentElement;
    }
  }, true);
  'on'
`, returnByValue: true });

// 找最新 popup target（带重试）
let popup = null;
for (let i = 0; i < 10 && !popup; i++) {
  const l = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  popup = l.filter((x) => (x.url || '').includes('popup.html')).pop();
  if (!popup) await new Promise((r) => setTimeout(r, 1000));
}
const wsP = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsP.onopen = res; wsP.onerror = rej; });
const snapP = new Promise((res) => {
  wsP.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) res(m); };
  wsP.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: {
    expression: `new Promise(async (res) => {
      const ts = await chrome.tabs.query({});
      const t = ts.find(x => (x.url||'').includes('${SITE}'));
      if (!t) { res('no tab'); return; }
      try {
        const snap = await chrome.tabs.sendMessage(t.id, { type: 'COLLECT_SNAPSHOT', moduleCounts: { certificate: 2, competition: 2, education: 1, language: 1, project: 2, skill: 8, work: 1 } }, { frameId: 0 });
        res('fields=' + (snap && snap.fields ? snap.fields.length : 'null'));
      } catch (e) { res('ERR ' + String(e && e.message || e).slice(0, 120)); }
    })`,
    awaitPromise: true, returnByValue: true } }));
});
const poller = setInterval(async () => { console.log('  cards during:', await cardsNow()); }, 3000);
const timeout = new Promise((r) => setTimeout(() => r({ result: { result: { value: 'TIMEOUT 240s' } } }), 240000));
const snapRes = await Promise.race([snapP, timeout]);
clearInterval(poller);
console.log('snapshot:', snapRes.result?.result?.value);
console.log('cards after:', await cardsNow());
const log = await send('Runtime.evaluate', { expression: `(window.__eduLog||[]).join('\\n') || 'no add clicks'`, returnByValue: true });
console.log('=== ADD CLICKS ===');
console.log(log.result?.result?.value);
clearInterval(keeper);
ws.close(); wsP.close(); wsB.close();
