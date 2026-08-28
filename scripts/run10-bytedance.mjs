// run10：字节页面验收 —— 前台保持 → 刷新 → 等表单 → popup 钩子 → tap(通用) → 触发 → 等结束 → 落盘
const fs = await import('node:fs');
const SITE = 'jobs.bytedance.com';
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find((x) => (x.url || '').includes(SITE) && x.type === 'page');
if (!page) { console.log('bytedance page not found'); process.exit(1); }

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
    if (!/BfePki|SDK|instance/i.test(text)) consoleLines.push(new Date().toISOString().slice(11, 19) + ' ' + m.params.type + ' ' + text);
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
const keeper = setInterval(() => { sendB('Target.activateTarget', { targetId: page.id }).catch(() => {}); }, 10000);
await sendB('Target.activateTarget', { targetId: page.id });

// 刷新前快照现有 popup target：之后出现的才算本页新面板
const popupIdsBefore = new Set(
  (await (await fetch('http://127.0.0.1:9222/json/list')).json())
    .filter((x) => (x.url || '').includes('popup.html'))
    .map((x) => x.id)
);
console.log('popup targets before reload:', popupIdsBefore.size);

// 刷新 + 等表单（需连续两次 READY，避免命中刷新前的旧文档）
await send('Page.reload', { ignoreCache: false });
console.log('reloading...');
let ready = false;
let readyStreak = 0;
for (let i = 0; i < 45; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const r = await send('Runtime.evaluate', { expression: `
    (function(){
      const n = document.querySelectorAll('input, textarea, select').length;
      const txt = document.body ? document.body.innerText : '';
      return n + '|' + txt.includes('教育经历') + '|' + txt.includes('姓名') + '|' + document.visibilityState;
    })()
  `, returnByValue: true });
  const v = String(r.result?.result?.value || '');
  if (i % 5 === 0) console.log('poll', i * 2 + 's:', v);
  const p = v.split('|');
  if (p[1] === 'true' && p[2] === 'true' && Number(p[0]) >= 10) {
    readyStreak++;
    if (readyStreak >= 2) { ready = true; console.log('FORM READY:', v); break; }
  } else readyStreak = 0;
}
if (!ready) { console.log('ABORT: form not ready'); clearInterval(keeper); process.exit(1); }
await new Promise((r) => setTimeout(r, 2500));

// 教育块基线
const eduBase = await send('Runtime.evaluate', { expression: `
  (function(){
    const labels = Array.from(document.querySelectorAll('label'));
    const schoolLabels = labels.filter(l => (l.textContent||'').includes('学校'));
    return JSON.stringify({ schoolLabels: schoolLabels.length, inputs: document.querySelectorAll('input').length });
  })()
`, returnByValue: true });
console.log('edu baseline:', eduBase.result?.result?.value);

// popup 钩子：扩展重载后旧面板 iframe 已死。改走：
// 1) 枚举页面执行上下文，找到 content script 隔离世界
// 2) 在隔离世界里发 chrome.runtime 消息唤醒 SW
// 3) SW 向字节页 content 发 TOGGLE_FLOAT_PANEL 开新面板
const contexts = [];
{
  const h = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.executionContextCreated') contexts.push(m.params.context);
  };
  ws.addEventListener('message', h);
  await send('Runtime.disable', {});
  await send('Runtime.enable', {});
  await new Promise((r) => setTimeout(r, 1500));
  ws.removeEventListener('message', h);
}
const iso = contexts.find((c) => c.auxData?.isDefault === false && (c.auxData?.frameId || c.auxData));
console.log('contexts:', contexts.length, 'isolated:', iso ? iso.id : 'NONE');
if (iso) {
  const wake = await send('Runtime.evaluate', {
    expression: `(function(){ try { chrome.runtime.sendMessage({type:'AUTOFILL_BADGE_IDLE'}, () => void chrome.runtime.lastError); return 'sent'; } catch (e) { return 'err ' + e.message; } })()`,
    contextId: iso.id, returnByValue: true });
  console.log('sw wake:', wake.result?.result?.value);
}
let popup = null;
// 1) 页面刷新后悬浮窗按 tab 状态自动恢复：先等新面板自动出现（最多 12s）
for (let i = 0; i < 12 && !popup; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const l = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const fresh = l.filter((x) => (x.url || '').includes('popup.html') && !popupIdsBefore.has(x.id));
  if (fresh.length) popup = fresh[fresh.length - 1];
}
if (popup) {
  console.log('panel auto-restored, skip toggle');
} else {
  // 2) 没自动恢复：唤醒 SW 后只发一次 TOGGLE，再等
  const iso = contexts.find((c) => c.auxData?.isDefault === false && (c.auxData?.frameId || c.auxData));
  if (iso) {
    const wake = await send('Runtime.evaluate', {
      expression: `(function(){ try { chrome.runtime.sendMessage({type:'AUTOFILL_BADGE_IDLE'}, () => void chrome.runtime.lastError); return 'sent'; } catch (e) { return 'err ' + e.message; } })()`,
      contextId: iso.id, returnByValue: true });
    console.log('sw wake:', wake.result?.result?.value);
  }
  const l0 = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const sw = l0.find((x) => x.type === 'service_worker' && (x.url || '').includes('chrome-extension://'));
  if (sw) {
    const wsS = new WebSocket(sw.webSocketDebuggerUrl);
    try {
      await new Promise((res, rej) => { wsS.onopen = res; wsS.onerror = rej; });
      const tr = await new Promise((res) => {
        const to = setTimeout(() => res({ timeout: true }), 5000);
        wsS.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) { clearTimeout(to); res(m); } };
        wsS.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: {
          expression: `chrome.tabs.query({}, ts => { const t = ts.find(x => (x.url||'').includes('${SITE}')); if (t) chrome.tabs.sendMessage(t.id, {type:'TOGGLE_FLOAT_PANEL'}, () => void chrome.runtime.lastError); }); 'sent'`,
          returnByValue: true } }));
      });
      console.log('toggle via sw:', tr.result?.result?.value ?? 'timeout');
    } catch (e) { console.log('sw connect failed:', e.message); }
    wsS.close();
  }
  for (let i = 0; i < 20 && !popup; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const l2 = await (await fetch('http://127.0.0.1:9222/json/list')).json();
    const fresh = l2.filter((x) => (x.url || '').includes('popup.html') && !popupIdsBefore.has(x.id));
    if (fresh.length) popup = fresh[fresh.length - 1];
  }
}
if (!popup) { console.log('NO NEW POPUP on bytedance'); clearInterval(keeper); process.exit(1); }
const wsP = new WebSocket(popup.webSocketDebuggerUrl);
await new Promise((res, rej) => { wsP.onopen = res; wsP.onerror = rej; });
let idP = 3000;
const pendingP = new Map();
const popupConsole = [];
wsP.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pendingP.has(m.id)) { pendingP.get(m.id)(m); pendingP.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled') {
    const text = (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
    popupConsole.push(m.params.type + ' ' + text);
  }
  if (m.method === 'Runtime.exceptionThrown') {
    popupConsole.push('EXCEPTION ' + JSON.stringify(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text).slice(0, 300));
  }
};
const sendP = (params) => new Promise((res) => {
  const i = ++idP;
  pendingP.set(i, res);
  wsP.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params }));
});
await new Promise((res) => {
  const i = ++idP;
  pendingP.set(i, res);
  wsP.send(JSON.stringify({ id: i, method: 'Runtime.enable', params: {} }));
});
await sendP({ expression: `
  (function(){
    window.__planHooked = true;
    window.__planLog = [];
    const of = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const resp = await of(...args);
      try {
        const url = String(args[0] && args[0].url || args[0]);
        if (/autofill|tasks/.test(url)) {
          const clone = resp.clone();
          clone.text().then(t => { window.__planLog.push('====NEXT====' + url.slice(-60) + '\\n' + t); });
        }
      } catch (e) {}
      return resp;
    };
    // 捕获逐字段反馈（popup → SW 的 SEND_FEEDBACK / APPLY 消息）
    window.__msgLog = [];
    try {
      const osm = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = (msg, ...rest) => {
        try {
          if (msg && /AUTOFILL/.test(String(msg.type))) {
            window.__msgLog.push('====MSG====' + msg.type + '\\n' + JSON.stringify(msg).slice(0, 20000));
          }
        } catch (e) {}
        return osm(msg, ...rest);
      };
    } catch (e) { window.__msgLog.push('hook err ' + e.message); }
    return 'hooked';
  })()
`, returnByValue: true }).then(r => console.log('popup hook:', r.result?.result?.value));

// tap：记录所有下拉相关事件（ud__/listbox/option/任意弹层）
await send('Runtime.evaluate', { expression: `
  window.__clicks = [];
  const desc = (el) => {
    if (!el || !el.tagName) return String(el);
    const cls = (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').toString().split(' ').slice(0,3).join('.');
    const txt = (el.textContent || '').trim().slice(0, 16);
    return el.tagName + (cls ? '.' + cls : '') + (txt ? '«' + txt + '»' : '');
  };
  ['pointerdown','mousedown','click'].forEach((type) => {
    document.addEventListener(type, (e) => {
      try {
        const path = e.composedPath();
        const hit = path.some(n => n instanceof Element && (
          /ud__select|ud__option|select__|dropdown|listbox|option/i.test(String(n.className || '')) ||
          n.getAttribute && (n.getAttribute('role') === 'option' || n.getAttribute('role') === 'listbox' || n.getAttribute('role') === 'combobox')
        ));
        if (hit) window.__clicks.push(Date.now() + ' ' + type + ' tgt=' + desc(e.target));
      } catch (err) {}
    }, true);
  });
  window.__pops = [];
  window.__popTimer = setInterval(() => {
    try {
      const lbs = Array.from(document.querySelectorAll('[role="listbox"], [class*="select-dropdown"], [class*="select__dropdown"], [class*="option-list"]'));
      const vis = lbs.filter(el => { const st = getComputedStyle(el); return st.display !== 'none' && st.visibility !== 'hidden'; });
      const opts = vis.length ? Array.from(vis[0].querySelectorAll('[role="option"], [class*="option"]')).map(o => (o.textContent||'').trim()).filter(Boolean).slice(0,5).join('/') : '';
      window.__pops.push(Date.now() + ' lbs=' + vis.length + (opts ? ' [' + opts + ']' : '') + ' vis=' + document.visibilityState);
    } catch (e) {}
  }, 250);
  'tap on'
`, returnByValue: true }).then(r => console.log('tap:', r.result?.result?.value));

// 触发前先确保简历已同步（扩展重载会清空 session 状态）
await new Promise((r) => setTimeout(r, 4000));
const needSync = await sendP({ expression: `document.body.innerText.includes('尚未同步')`, returnByValue: true });
if (needSync.result?.result?.value) {
  console.log('panel needs 同步简历, clicking...');
  await sendP({ expression: `
    (function(){
      const btns = Array.from(document.querySelectorAll('button'));
      const b = btns.find(x => (x.textContent || '').trim() === '同步简历');
      if (b) { b.click(); return 'clicked'; }
      return 'no sync button: ' + btns.map(x => (x.textContent||'').trim()).join('|');
    })()
  `, returnByValue: true }).then(r => console.log('sync click:', r.result?.result?.value));
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const done = await sendP({ expression: `!document.body.innerText.includes('尚未同步')`, returnByValue: true });
    if (done.result?.result?.value) { console.log('resume synced after', i * 2 + 2, 's'); break; }
    if (i % 5 === 4) {
      const msg = await sendP({ expression: `(function(){ const m = document.querySelector('#msg'); return m && !m.hidden ? m.textContent : ''; })()`, returnByValue: true });
      console.log('waiting sync...', i * 2 + 2, 's; msg=', JSON.stringify(msg.result?.result?.value || ''));
    }
  }
}

// 触发：等面板初始化后再点，按「点击后是否进入 busy」判定，最多重试 3 次
let rc = '';
for (let attempt = 0; attempt < 3; attempt++) {
  await new Promise((r) => setTimeout(r, attempt === 0 ? 5000 : 3000));
  const r0 = await sendP({ expression: `
    (function(){
      const btn = document.querySelector('#btn-smart-fill');
      if (!btn) return 'no button';
      if (btn.disabled) return 'busy';
      btn.click();
      return 'clicked';
    })()
  `, returnByValue: true });
  rc = String(r0.result?.result?.value || '');
  console.log('fill attempt', attempt, ':', rc);
  if (rc === 'clicked') {
    await new Promise((r) => setTimeout(r, 2500));
    const r1 = await sendP({ expression: `(function(){ const b = document.querySelector('#btn-smart-fill'); return b ? 'disabled=' + b.disabled : 'gone'; })()`, returnByValue: true });
    rc = String(r1.result?.result?.value || '');
    console.log('post-click state:', rc);
    if (rc.includes('disabled=true') || rc === 'gone') break;
    const txt = await sendP({ expression: `document.body.innerText.slice(0, 300)`, returnByValue: true });
    console.log('panel text:', String(txt.result?.result?.value || '').replace(/\n+/g, ' | '));
  }
  if (rc === 'busy') { rc = 'disabled=true'; break; }
}
if (!rc.includes('disabled=true') && rc !== 'gone') { console.log('ABORT'); clearInterval(keeper); process.exit(1); }

// 等结束（最长 12 分钟）
let ended = '';
for (let i = 0; i < 144; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const r = await sendP({ expression: `(function(){ const b = document.querySelector('#btn-smart-fill'); const m = document.body.innerText.match(/通信异常|写回页面失败|填表上下文已失效/); return (b ? 'disabled=' + b.disabled : 'gone') + (m ? ' [' + m[0] + ']' : ''); })()`, returnByValue: true });
  const v = String(r.result?.result?.value || '');
  if (i % 6 === 0 || v.includes('[')) console.log('wait', i * 5 + 's:', v);
  if (v.startsWith('disabled=false') || v === 'gone') { ended = v; console.log('RUN10 ENDED at +' + i * 5 + 's →', v); break; }
}
if (!ended) console.log('TIMEOUT');
clearInterval(keeper);

// 落盘
const plan = await sendP({ expression: `(window.__planLog || []).join('')`, returnByValue: true });
fs.writeFileSync(process.env.TEMP + '/run10-plan.txt', String(plan.result?.result?.value || ''));
const msgs = await sendP({ expression: `(window.__msgLog || []).join('\\n')`, returnByValue: true });
fs.writeFileSync(process.env.TEMP + '/run10-feedback.txt', String(msgs.result?.result?.value || ''));
const dump = await send('Runtime.evaluate', { expression: `
  (function(){
    clearInterval(window.__popTimer);
    const pops = window.__pops || [];
    const clicks = window.__clicks || [];
    const t0 = clicks.length ? Number(clicks[0].split(' ')[0]) : (pops.length ? Number(pops[0].split(' ')[0]) : 0);
    const rel = (l) => { const ts = Number(l.split(' ')[0]); return '+' + (ts - t0) + 'ms ' + l.slice(String(ts).length + 1); };
    // 教育块数量（学校 label 计数）
    const schoolLabels = Array.from(document.querySelectorAll('label')).filter(l => (l.textContent||'').includes('学校')).length;
    // 全部字段状态：ring/标记
    const rings = Array.from(document.querySelectorAll('[data-sa-af-ring]')).length;
    const marks = Array.from(document.querySelectorAll('[data-sa-filled]')).length;
    return 'schoolLabels=' + schoolLabels + ' rings=' + rings + ' marks=' + marks + '\\n=== POPS (' + pops.length + '):\\n' + pops.map(rel).join('\\n') + '\\n=== CLICKS (' + clicks.length + '):\\n' + clicks.map(rel).join('\\n');
  })()
`, returnByValue: true });
fs.writeFileSync(process.env.TEMP + '/run10-dump.txt', String(dump.result?.result?.value || ''));
fs.writeFileSync(process.env.TEMP + '/run10-console.txt', consoleLines.join('\n'));
fs.writeFileSync(process.env.TEMP + '/run10-popup-console.txt', popupConsole.join('\n'));
console.log('dumped run10-*.txt; console lines:', consoleLines.length, '; popup console:', popupConsole.length);
if (popupConsole.length) console.log('--- popup console tail ---\n' + popupConsole.slice(-15).join('\n'));
console.log(String(dump.result?.result?.value || '').split('=== POPS')[0]);
ws.close();
wsP.close();
wsB.close();
