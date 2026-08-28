// 隔离实验：刷新字节页 → 基线 → 手动发 COLLECT_SNAPSHOT（带线上 moduleCounts）→ 观察教育行数变化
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

// 字节页 tabId
const wsP = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsP.onopen = res; wsP.onerror = rej; });
let idP = 100;
const pendingP = new Map();
wsP.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pendingP.has(m.id)) { pendingP.get(m.id)(m); pendingP.delete(m.id); }
};
const sendP = (expression, awaitPromise = false) => new Promise((res) => {
  const i = ++idP;
  pendingP.set(i, res);
  wsP.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression, awaitPromise, returnByValue: true } }));
});

const tabIdRes = await sendP(`new Promise(r => chrome.tabs.query({}, ts => { const t = ts.find(x => (x.url||'').includes('${SITE}')); r(t ? t.id : -1); }))`, true);
const tabId = tabIdRes.result?.result?.value;
console.log('tabId:', tabId);

// 刷新
await send('Page.reload', { ignoreCache: false });
await new Promise((r) => setTimeout(r, 8000));

const countEdu = `Array.from(document.querySelectorAll('label')).filter(l => (l.textContent||'').includes('学校')).length`;
const b = await send('Runtime.evaluate', { expression: countEdu, returnByValue: true });
console.log('baseline schoolLabels:', b.result?.result?.value);

const moduleCounts = { certificate: 2, competition: 2, education: 1, language: 1, project: 2, skill: 8, work: 1 };

// 逐帧发 COLLECT_SNAPSHOT（与 collectOnce 相同路径），每次发完数一次教育行
for (let round = 0; round < 3; round++) {
  const r = await sendP(`new Promise(async (res) => {
    const frames = await chrome.webNavigation.getAllFrames({ tabId: ${tabId} });
    const per = [];
    for (const f of (frames && frames.length ? frames : [{ frameId: 0 }])) {
      try {
        const snap = await chrome.tabs.sendMessage(${tabId}, { type: 'COLLECT_SNAPSHOT', moduleCounts: ${JSON.stringify(moduleCounts)} }, { frameId: f.frameId });
        per.push(f.frameId + ':' + (snap && snap.fields ? snap.fields.length : 'null'));
      } catch (e) { per.push(f.frameId + ':ERR ' + String(e && e.message || e).slice(0, 60)); }
    }
    res(JSON.stringify(per));
  })`, true);
  const e = await send('Runtime.evaluate', { expression: countEdu, returnByValue: true });
  console.log('round', round, 'snapshot per-frame:', r.result?.result?.value, '→ schoolLabels:', e.result?.result?.value);
}
ws.close();
wsP.close();
