// 解析 run10-feedback.txt：按消息逐条提取 APPLY_ASSIGNMENTS 的赋值（含日期字段详情）
const fs = await import('node:fs');
const t = fs.readFileSync(process.env.TEMP + '/run10-feedback.txt', 'utf8');
// 提取所有 JSON 消息体（括号配对）
function extractJsons(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] !== '{') { i++; continue; }
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (esc) { esc = false; continue; }
      if (c === '\\') { esc = true; continue; }
      if (c === '"') { inStr = !inStr; continue; }
      if (inStr) continue;
      if (c === '{') depth++;
      if (c === '}') { depth--; if (depth === 0) { end = j; break; } }
    }
    if (end < 0) break;
    try { out.push(JSON.parse(s.slice(i, end + 1))); } catch {}
    i = end + 1;
  }
  return out;
}
const msgs = extractJsons(t);
console.log('json msgs:', msgs.length);
msgs.forEach((m, k) => {
  const asgs = m.assignments || m.result?.assignments;
  if (!asgs) { console.log(k, m.type || '?', '(no assignments)'); return; }
  console.log('=== msg', k, m.type, 'assignments:', asgs.length, m.dateFieldPrecision ? 'precision=' + JSON.stringify(m.dateFieldPrecision) : '');
  asgs.forEach((a, n) => {
    const lab = a.labelText || a.i18nLabel || '?';
    const subs = (a.subAssignments || []).map((s) => `${s.targetRole}=${s.value}`).join(', ');
    const isDate = /时间|date/i.test(lab) || (a.subAssignments || []).some((s) => /date/.test(s.targetRole || '')) || /^\d{4}-\d{2}/.test(a.value || '');
    console.log(' ', String(n + 1).padStart(2), lab.slice(0, 12), '=>', JSON.stringify((a.value || '').slice(0, 30)), 'role=' + (a.targetRole || '-') + (subs ? ' subs[' + subs.slice(0, 60) + ']' : '') + (isDate ? '  <== DATE' : ''));
  });
});
