// 解析 run10 计划：找工作/项目经历的时间字段赋值
const fs = await import('node:fs');
const t = fs.readFileSync(process.env.TEMP + '/run10-plan.txt', 'utf8');
const chunks = t.split('====NEXT====').filter(Boolean);
const parsed = [];
for (const c of chunks) {
  const i = c.indexOf('{');
  if (i < 0) continue;
  try { parsed.push(JSON.parse(c.slice(i))); } catch {}
}
console.log('chunks:', parsed.length);
const withAsg = parsed.filter((p) => (p.data?.partialResult?.assignments || p.data?.result?.assignments || []).length > 0);
console.log('with assignments:', withAsg.length);
// 看最后一个（终批）和所有增量批次
withAsg.forEach((p, idx) => {
  const d = p.data;
  const asgs = d.partialResult?.assignments || d.result?.assignments;
  console.log('--- chunk', idx, 'status:', d.status, 'assignments:', asgs.length);
});
const last = withAsg[withAsg.length - 1];
const asgs = last.data.partialResult?.assignments || last.data.result?.assignments;
asgs.forEach((a, k) => {
  const lab = a.labelText || a.i18nLabel || a.clientFieldKey || '?';
  const subs = (a.subAssignments || []).map((s) => `${s.targetRole}=${s.value}`).join(',');
  console.log(String(k + 1).padStart(2), '|', lab.padEnd(12), '=>', JSON.stringify(a.value), '| mode:', a.interactionMode || '-', subs ? '| subs: ' + subs : '');
});
