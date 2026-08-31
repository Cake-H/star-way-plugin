// 本地分析终批 JSON：selector 完整性 + 三条起止时间的完整内容
const fs = await import('node:fs');
const j = JSON.parse(fs.readFileSync(process.env.TEMP + '/task-final-full.json', 'utf8'));
const asgs = j.data?.result?.assignments || [];
console.log('assignments:', asgs.length);
asgs.forEach((a, k) => {
  const n = k + 1;
  const sel = a.selector || '';
  console.log(String(n).padStart(2), '|', (a.labelText || '?').padEnd(8),
    '| sel=' + (sel ? 'len' + sel.length : 'EMPTY!!'),
    '| fid=' + (a.dataFormFieldId || '-'),
    '| key=' + (a.clientFieldKey || '-'),
    '| match=' + (a.matchType || '-'),
    '| val=' + JSON.stringify((a.value || '').slice(0, 14)));
});
// 三条起止时间的完整结构
console.log('\n=== 起止时间 三条完整 ===');
[20, 21, 23, 25].forEach((i) => {
  const a = asgs[i];
  if (!a) return;
  console.log('--- #' + (i + 1), JSON.stringify(a, null, 1).slice(0, 800));
});
