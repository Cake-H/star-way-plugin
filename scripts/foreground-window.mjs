// 把 debug Chrome 窗口恢复为 normal（取消最小化）并置前台，使页面 visibilityState=visible
const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const ws = new WebSocket(ver.webSocketDebuggerUrl);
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
// 找到页面 target 所属窗口
const targets = await send('Target.getTargets', {});
for (const ti of targets.result.targetInfos) {
  console.log('target:', ti.type, (ti.targetId || '').slice(0, 8), (ti.url || '').slice(0, 60));
}
const page = targets.result.targetInfos.find((t) => t.type === 'page' && (t.url || '').includes('zhaopin.meituan.com'));
if (!page) { console.log('no page target'); process.exit(1); }
const win = await send('Browser.getWindowForTarget', { targetId: page.targetId });
console.log('raw win resp:', JSON.stringify(win).slice(0, 300));
if (!win.result) { console.log('getWindowForTarget failed'); process.exit(1); }
console.log('window state:', win.result.bounds.windowState);
await send('Browser.setWindowBounds', { windowId: win.result.windowId, bounds: { windowState: 'normal' } });
await send('Browser.setWindowBounds', { windowId: win.result.windowId, bounds: { left: 100, top: 50, width: 1400, height: 950 } });
// 激活标签页（Page.bringToFront 对已聚焦窗口内的后台标签不可靠，用 Target.activateTarget）
const act = await send('Target.activateTarget', { targetId: page.targetId });
console.log('activateTarget:', JSON.stringify(act.result || act.error));
await new Promise((r) => setTimeout(r, 800));

// 页面侧 bringToFront + 验证
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => (x.url || '').includes('zhaopin.meituan.com'));
const ws2 = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws2.onopen = res; ws2.onerror = rej; });
let id2 = 100;
const pending2 = new Map();
ws2.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending2.has(m.id)) { pending2.get(m.id)(m); pending2.delete(m.id); }
};
const send2 = (method, params) => new Promise((res) => {
  const i = ++id2;
  pending2.set(i, res);
  ws2.send(JSON.stringify({ id: i, method, params }));
});
await send2('Page.enable', {});
await send2('Page.bringToFront', {});
await new Promise((r) => setTimeout(r, 600));
const rv = await send2('Runtime.evaluate', { expression: 'document.visibilityState + " focus=" + document.hasFocus()', returnByValue: true });
console.log('visibility now:', rv.result?.result?.value);
ws2.close();
ws.close();
