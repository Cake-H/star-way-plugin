// 隔离实验 v2：前台保持 + 一次 COLLECT_SNAPSHOT，全程监控教育卡片数与添加按钮点击
const SITE = 'jobs.bytedance.com';
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find((x) => (x.url || '').includes(SITE) && x.type === 'page');
const popup = list.find((x) => (x.url || '').includes('popup.html'));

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
await send('Page.enable', {});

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

// 刷新并等渲染稳定（等到 document 换过 + 表单就绪）
await send('Page.reload', { ignoreCache: false });
await new Promise((r) => setTimeout(r, 3000));
for (let i = 0; i < 30; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const r = await send('Runtime.evaluate', { expression: `document.readyState + '|' + document.querySelectorAll('input').length + '|' + (document.body.innerText.includes('教育经历'))`, returnByValue: true });
  const v = String(r.result?.result?.value || '');
  const p = v.split('|');
  if (p[0] === 'complete' && Number(p[1]) >= 15 && p[2] === 'true') { console.log('ready:', v); break; }
}
await new Promise((r) => setTimeout(r, 2000));

// 监控：教育卡片数 + 添加按钮点击日志 + 采样器
await send('Runtime.evaluate', { expression: `
  window.__eduLog = [];
  window.__eduSnap = () => {
    const list = document.querySelector('#formily-item-education_list');
    const cards = list ? list.querySelectorAll('[class*="apply-form-array-card-content"]').length : -1;
    window.__eduLog.push(Date.now() + ' cards=' + cards);
  };
  window.__eduTimer = setInterval(window.__eduSnap, 300);
  window.__eduSnap();
  document.addEventListener('click', (e) => {
    const t = e.target;
    const txt = ((t.textContent || '') + '').replace(/\\s+/g,'').slice(0,12);
    if (txt.includes('添加') || String(t.className||'').includes('add')) {
      window.__eduLog.push(Date.now() + ' CLICK ' + t.tagName + '.' + String(t.className).split(' ').slice(0,2).join('.') + '«' + txt + '»');
    }
  }, true);
  'monitor on'
`, returnByValue: true });

const cardsNow = async () => {
  const r = await send('Runtime.evaluate', { expression: `document.querySelector('#formily-item-education_list') ? document.querySelector('#formily-item-education_list').querySelectorAll('[class*="apply-form-array-card-content"]').length : -1`, returnByValue: true });
  return r.result?.result?.value;
};
console.log('cards before:', await cardsNow());

// popup 上下文发一次 COLLECT_SNAPSHOT（与 SW 完全同路径）
const wsP = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsP.onopen = res; wsP.onerror = rej; });
const snapP = new Promise((res) => {
  wsP.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) res(m); };
  wsP.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: {
    expression: `new Promise(async (res) => {
      const ts = await chrome.tabs.query({});
      const t = ts.find(x => (x.url||'').includes('${SITE}'));
      if (!t) { res('no tab'); return; }
      const frames = await chrome.webNavigation.getAllFrames({ tabId: t.id });
      const per = [];
      for (const f of (frames && frames.length ? frames : [{ frameId: 0 }])) {
        try {
          const snap = await chrome.tabs.sendMessage(t.id, { type: 'COLLECT_SNAPSHOT', moduleCounts: { certificate: 2, competition: 2, education: 1, language: 1, project: 2, skill: 8, work: 1 } }, { frameId: f.frameId });
          per.push('frame' + f.frameId + ' fields=' + (snap && snap.fields ? snap.fields.length : 'null'));
        } catch (e) { per.push('frame' + f.frameId + ' ERR ' + String(e && e.message || e).slice(0, 80)); }
      }
      res(JSON.stringify(per));
    })`,
    awaitPromise: true, returnByValue: true } }));
});
// 采样期间每 3s 报一次卡片数
const poller = setInterval(async () => { console.log('  cards during:', await cardsNow()); }, 3000);
const snapRes = await snapP;
clearInterval(poller);
console.log('snapshot result:', snapRes.result?.result?.value);
console.log('cards after:', await cardsNow());

const log = await send('Runtime.evaluate', { expression: `clearInterval(window.__eduTimer); (window.__eduLog||[]).map(l => { const t0 = Number(String(window.__eduLog[0]).split(' ')[0]); const ts = Number(l.split(' ')[0]); return '+' + (ts - t0) + 'ms ' + l.slice(String(ts).length + 1); }).join('\\n')`, returnByValue: true });
console.log('=== EDU LOG ===');
console.log(log.result?.result?.value);
clearInterval(keeper);
ws.close(); wsP.close(); wsB.close();
