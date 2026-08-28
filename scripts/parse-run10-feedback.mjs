// 从 run10-feedback.txt 提取 AUTOFILL_APPLY_ASYNC_RESULT 的完整赋值明细
const fs = await import('node:fs');
const t = fs.readFileSync(process.env.TEMP + '/run10-feedback.txt', 'utf8');
const i = t.indexOf('APPLY_ASYNC_RESULT');
const start = t.indexOf('{', i);
let depth = 0, end = -1, inStr = false, esc = false;
for (let j = start; j < t.length; j++) {
  const c = t[j];
  if (esc) { esc = false; continue; }
  if (c === '\\') { esc = true; continue; }
  if (c === '"') { inStr = !inStr; continue; }
  if (inStr) continue;
  if (c === '{') depth++;
  if (c === '}') { depth--; if (depth === 0) { end = j; break; } }
}
if (end < 0) { console.log('unclosed json'); process.exit(0); }
const msg = JSON.parse(t.slice(start, end + 1));
const asgs = msg.result.assignments || [];
console.log('taskId:', msg.taskId, 'assignments:', asgs.length);
asgs.forEach((a, k) => console.log(String(k + 1).padStart(2), '|', (a.labelText || a.i18nLabel || '?').padEnd(10), '=>', JSON.stringify(a.value), '|', a.interactionMode || ''));
console.log('---blocked:', JSON.stringify((msg.result.blockedFields || []).map((b) => b.userHint || b.reason)));
