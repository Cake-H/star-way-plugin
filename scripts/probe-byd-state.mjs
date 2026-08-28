// 探测字节页当前状态 + 扩展 isolated world + 面板宿主
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find((x) => (x.url || '').includes('jobs.bytedance.com') && x.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
const contexts = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.executionContextCreated') {
    contexts.push({ id: m.params.context.id, name: m.params.context.name, origin: m.params.context.origin, aux: m.params.context.auxData?.type });
  }
};
const send = (method, params) => new Promise((res) => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
await send('Runtime.enable', {});
await new Promise((r) => setTimeout(r, 800));
const r = await send('Runtime.evaluate', { expression: `
  (function(){
    return JSON.stringify({
      url: location.href,
      ready: document.readyState,
      vis: document.visibilityState,
      inputs: document.querySelectorAll('input, textarea, select').length,
      labels: Array.from(document.querySelectorAll('label')).map(l => (l.textContent||'').trim().slice(0,8)).filter(Boolean).slice(0,30),
      eduText: (document.body?.innerText || '').includes('教育经历'),
      hasPanel: !!document.querySelector('iframe[src*="popup.html"]'),
      bodyTextHead: (document.body?.innerText || '').replace(/\\s+/g,' ').slice(0, 120),
    });
  })()
`, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails).slice(0,300));
console.log('contexts:', JSON.stringify(contexts, null, 1));
ws.close();
