// run6b：修正采样器（每轮必记录 ws.length）+ 手动点击 性别 宿主验证弹层是否可被观测
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((t) => (t.url || '').includes('zhaopin.meituan.com'));
const ws = new WebSocket(t.webSocketDebuggerUrl);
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

// popup 侧运行状态
const list2 = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const popup = list2.find((t) => (t.url || '').includes('popup.html'));
if (popup) {
  const ws2 = new WebSocket(popup.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws2.onopen = res; ws2.onerror = rej; });
  let id2 = 100;
  const pending2 = new Map();
  ws2.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending2.has(m.id)) { pending2.get(m.id)(m); pending2.delete(m.id); }
  };
  const r2 = await new Promise((res) => {
    pending2.set(++id2, res);
    ws2.send(JSON.stringify({ id: id2, method: 'Runtime.evaluate', params: { expression: `
      (function(){
        const btn = document.querySelector('#btn-smart-fill');
        const status = document.querySelector('[class*="status"], [class*="progress"], [class*="tip"]');
        return 'btn.disabled=' + (btn && btn.disabled) + ' status=' + (status ? status.textContent.trim().slice(0, 60) : '-');
      })()
    `, returnByValue: true } }));
  });
  console.log('POPUP:', r2.result?.result?.value);
  ws2.close();
}

// 装修正版采样器
await send('Runtime.evaluate', { expression: `
  window.__w2 = [];
  clearInterval(window.__w2Timer);
  window.__w2Timer = setInterval(() => {
    try {
      const ws = Array.from(document.querySelectorAll('.mtd-select-popup-wrapper'));
      const open = ws.filter(w => getComputedStyle(w).display !== 'none');
      const opts = open.length ? Array.from(open[0].querySelectorAll('.mtd-select-item-content')).map(o => (o.textContent||'').trim()).slice(0,4).join('/') : '';
      window.__w2.push(Date.now() + ' n=' + ws.length + ' open=' + open.length + (opts ? ' [' + opts + ']' : ''));
    } catch (e) {}
  }, 100);
  'sampler2 on'
`, returnByValue: true });

// 手动点击 性别 宿主（与 humanClick 同款事件序列）
const r3 = await send('Runtime.evaluate', { expression: `
  (function(){
    const items = Array.from(document.querySelectorAll('.mtd-form-item'));
    const item = items.find(i => i.querySelector('.label') && i.querySelector('.label').textContent.includes('性别'));
    if (!item) return 'no 性别 item';
    const host = item.querySelector('.mtd-select');
    if (!host) return 'no host';
    const r = host.getBoundingClientRect();
    const base = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width/2, clientY: r.top + r.height/2, button: 0 };
    const p = Object.assign({}, base, { pointerId: 1, pointerType: 'mouse', isPrimary: true });
    host.dispatchEvent(new PointerEvent('pointerdown', p));
    host.dispatchEvent(new MouseEvent('mousedown', base));
    host.dispatchEvent(new PointerEvent('pointerup', p));
    host.dispatchEvent(new MouseEvent('mouseup', base));
    host.dispatchEvent(new MouseEvent('click', base));
    return 'clicked 性别 host';
  })()
`, returnByValue: true });
console.log('manual:', r3.result?.result?.value ?? JSON.stringify(r3.result?.exceptionDetails).slice(0,300));

await new Promise((r) => setTimeout(r, 2500));

const r4 = await send('Runtime.evaluate', { expression: `
  (function(){
    clearInterval(window.__w2Timer);
    const w = window.__w2 || [];
    const t0 = w.length ? Number(w[0].split(' ')[0]) : 0;
    return w.map(l => { const ts = Number(l.split(' ')[0]); return '+' + (ts - t0) + 'ms ' + l.slice(String(ts).length + 1); }).join('\\n');
  })()
`, returnByValue: true });
console.log('=== W2 SAMPLES (manual 性别 click window):');
console.log(r4.result?.result?.value ?? JSON.stringify(r4.result?.exceptionDetails).slice(0,300));
ws.close();
