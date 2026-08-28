// run8：完整验收 —— 前置台 → 刷新 → 等表单完整渲染（工作类型 label 出现）→ popup 挂计划钩子
// → 装 tap+采样器 → 订阅页面 console（含 content script）→ 触发填入 → 等结束 → 落盘
const fs = await import('node:fs');
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find((x) => (x.url || '').includes('zhaopin.meituan.com'));

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
const consoleLines = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled') {
    const text = (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
    consoleLines.push(new Date().toISOString().slice(11, 19) + ' ' + m.params.type + ' ' + text);
  }
  if (m.method === 'Runtime.exceptionThrown') {
    consoleLines.push(new Date().toISOString().slice(11, 19) + ' EXCEPTION ' + JSON.stringify(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text).slice(0, 300));
  }
};
const send = (method, params) => new Promise((res) => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});

await send('Runtime.enable', {});
await send('Page.enable', {});

// 1) 前台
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
await sendB('Target.activateTarget', { targetId: page.id });
wsB.close();

// 2) 刷新并等表单完整渲染
await send('Page.reload', { ignoreCache: false });
console.log('reloading, waiting for full form...');
let ready = false;
for (let i = 0; i < 90; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const r = await send('Runtime.evaluate', { expression: `
    (function(){
      const items = document.querySelectorAll('.mtd-form-item');
      const hasGz = Array.from(items).some(it => { const l = it.querySelector('.label'); return l && l.textContent.includes('工作类型'); });
      return items.length + '|' + hasGz + '|' + document.visibilityState;
    })()
  `, returnByValue: true });
  const v = String(r.result?.result?.value || '');
  if (i % 5 === 0) console.log('poll', i * 2 + 's:', v);
  if (v.split('|')[1] === 'true') { ready = true; console.log('FORM READY:', v); break; }
}
if (!ready) { console.log('FORM NOT READY — abort'); process.exit(1); }
// 再稳 3s 让剩余异步渲染完成
await new Promise((r) => setTimeout(r, 3000));

// 3) popup 挂计划钩子（面板此时应已打开；若没有则先开面板）
const list2 = await (await fetch('http://127.0.0.1:9222/json/list')).json();
let popup = list2.find((x) => (x.url || '').includes('popup.html'));
if (!popup) {
  const sw0 = list2.find((x) => (x.url || '').startsWith('chrome-extension://') && (x.url || '').includes('service-worker'));
  const ws0 = new WebSocket(sw0.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws0.onopen = res; ws0.onerror = rej; });
  await new Promise((res) => {
    const i = 1;
    const h = (ev) => { const m = JSON.parse(ev.data); if (m.id === i) { ws0.offmessage = null; res(m); } };
    ws0.onmessage = h;
    ws0.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: `chrome.tabs.query({active:true,currentWindow:true}, t => t[0] && chrome.tabs.sendMessage(t[0].id, {type:'TOGGLE_FLOAT_PANEL'})); 'sent'` } }));
  });
  ws0.close();
  await new Promise((r) => setTimeout(r, 2000));
  popup = (await (await fetch('http://127.0.0.1:9222/json/list')).json()).find((x) => (x.url || '').includes('popup.html'));
}
const wsP = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsP.onopen = res; wsP.onerror = rej; });
let idP = 3000;
const pendingP = new Map();
wsP.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pendingP.has(m.id)) { pendingP.get(m.id)(m); pendingP.delete(m.id); }
};
const sendP = (params) => new Promise((res) => {
  const i = ++idP;
  pendingP.set(i, res);
  wsP.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params }));
});
await sendP({ expression: `
  (function(){
    if (window.__planHooked) return 'already';
    window.__planHooked = true;
    window.__planLog = [];
    const of = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const resp = await of(...args);
      try {
        const url = String(args[0] && args[0].url || args[0]);
        if (/autofill.*tasks|tasks\\//.test(url)) {
          const clone = resp.clone();
          clone.text().then(t => { window.__planLog.push('====NEXT====' + t); });
        }
      } catch (e) {}
      return resp;
    };
    return 'hooked';
  })()
`, returnByValue: true }).then(r => console.log('popup hook:', r.result?.result?.value));

// 4) 页面 tap + 采样器
await send('Runtime.evaluate', { expression: `
  window.__clicks = [];
  const desc = (el) => {
    if (!el || !el.tagName) return String(el);
    const cls = (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').toString().split(' ').slice(0,3).join('.');
    const txt = (el.textContent || '').trim().slice(0, 14);
    return el.tagName + (cls ? '.' + cls : '') + (txt ? '«' + txt + '»' : '');
  };
  ['pointerdown','mousedown','click'].forEach((type) => {
    document.addEventListener(type, (e) => {
      try {
        const inPopup = e.composedPath().some(n => n instanceof Element && n.classList && n.classList.contains('mtd-select-popup-wrapper'));
        const inOption = e.composedPath().some(n => n instanceof Element && n.classList && n.classList.contains('mtd-select-item-content'));
        if (inPopup || inOption || /mtd-select/.test(String(e.target.className))) {
          window.__clicks.push(Date.now() + ' ' + type + ' tgt=' + desc(e.target) + (inOption ? ' [OPTION]' : '') + (inPopup ? ' [POPUP]' : ''));
        }
      } catch (err) {}
    }, true);
  });
  window.__wrap3 = [];
  window.__wrap3Timer = setInterval(() => {
    try {
      const ws = Array.from(document.querySelectorAll('.mtd-select-popup-wrapper'));
      const open = ws.filter(w => getComputedStyle(w).display !== 'none');
      const opts = open.length ? Array.from(open[0].querySelectorAll('.mtd-select-item-content')).map(o => (o.textContent||'').trim()).slice(0,4).join('/') : '';
      const items = Array.from(document.querySelectorAll('.mtd-form-item'));
      const gi = items.find(i => i.querySelector('.label') && i.querySelector('.label').textContent.includes('工作类型'));
      const gl = gi && gi.querySelector('.mtd-select-filter-label');
      const glab = gl && !gl.classList.contains('mtd-select-filter-hint') ? gl.textContent.trim() : '(hint)';
      const ginp = gi && gi.querySelector('.mtd-select input');
      window.__wrap3.push(Date.now() + ' open=' + open.length + (opts ? ' [' + opts + ']' : '') + ' gzLab=' + glab + ' gzIn=' + JSON.stringify(ginp ? ginp.value : '?'));
    } catch (e) {}
  }, 150);
  'tap3 on'
`, returnByValue: true }).then(r => console.log('tap:', r.result?.result?.value));

// 5) 触发
const rc = await sendP({ expression: `
  (function(){
    const btn = document.querySelector('#btn-smart-fill');
    if (!btn) return 'no button';
    if (btn.disabled) return 'busy';
    btn.click();
    return 'clicked disabled=' + btn.disabled;
  })()
`, returnByValue: true });
console.log('fill:', rc.result?.result?.value);

// 6) 等结束（最长 10 分钟）
let finished = false;
for (let i = 0; i < 120; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const r = await sendP({ expression: `(function(){ const b = document.querySelector('#btn-smart-fill'); const err = document.body.innerText.match(/通信异常|写回页面失败|填表上下文已失效/); return (b ? 'disabled=' + b.disabled : 'gone') + (err ? ' ERR:' + err[0] : ''); })()`, returnByValue: true });
  const v = String(r.result?.result?.value || '');
  if (i % 6 === 0 || v.includes('ERR')) console.log('wait', i * 5 + 's:', v);
  if (v.startsWith('disabled=false') || v === 'gone') { finished = true; console.log('RUN8 ENDED at +' + i * 5 + 's →', v); break; }
}
if (!finished) console.log('TIMEOUT waiting');

// 7) 落盘
const plan = await sendP({ expression: `(window.__planLog || []).join('')`, returnByValue: true });
fs.writeFileSync(process.env.TEMP + '/run8-plan.txt', String(plan.result?.result?.value || ''));
const dump = await send('Runtime.evaluate', { expression: `
  (function(){
    clearInterval(window.__wrap3Timer);
    const w = window.__wrap3 || [];
    const clicks = window.__clicks || [];
    const t0 = clicks.length ? Number(clicks[0].split(' ')[0]) : (w.length ? Number(w[0].split(' ')[0]) : 0);
    const rel = (l) => { const ts = Number(l.split(' ')[0]); return '+' + (ts - t0) + 'ms ' + l.slice(String(ts).length + 1); };
    const items = Array.from(document.querySelectorAll('.mtd-form-item'));
    const fields = items.map(it => {
      const lab = it.querySelector('.label');
      const name = lab ? lab.textContent.trim().replace(/[\\s*]/g, '').slice(0, 12) : '?';
      const err = it.querySelector('[data-sa-af-ring]') ? 'ERR' : '';
      const marked = it.querySelector('[data-sa-filled]') ? 'OK' : '';
      const inp = it.querySelector('input, textarea');
      const fl = it.querySelector('.mtd-select-filter-label');
      const sel = fl && !fl.classList.contains('mtd-select-filter-hint') ? fl.textContent.trim().slice(0, 22) : '';
      const v = inp && inp.value ? String(inp.value).slice(0, 24) : sel;
      return [name, v, marked, err].filter(Boolean).join(' | ');
    });
    return '=== FIELDS:\\n' + fields.join('\\n') + '\\n=== WRAP3 (' + w.length + '):\\n' + w.map(rel).join('\\n') + '\\n=== CLICKS (' + clicks.length + '):\\n' + clicks.map(rel).join('\\n');
  })()
`, returnByValue: true });
fs.writeFileSync(process.env.TEMP + '/run8-dump.txt', String(dump.result?.result?.value || ''));
fs.writeFileSync(process.env.TEMP + '/run8-console.txt', consoleLines.join('\n'));
console.log('dumped: run8-plan.txt run8-dump.txt run8-console.txt (console lines: ' + consoleLines.length + ')');
console.log(String(dump.result?.result?.value || '').split('=== WRAP3')[0]);
ws.close();
wsP.close();
