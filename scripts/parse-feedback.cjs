const fs = require('fs');
const txt = fs.readFileSync(process.env.TEMP + '/run10-feedback.txt', 'utf8');
const idx = txt.lastIndexOf('====MSG====AUTOFILL_SEND_FEEDBACK');
const line = txt.slice(idx).split('\n')[1];
const json = JSON.parse(line);
for (const f of json.fields) {
  const sel = f.selector.length > 44 ? f.selector.slice(0, 26) + '…' + f.selector.slice(-14) : f.selector;
  const mark = f.status === 'filled' ? '✓' : f.status === 'skipped' ? '–' : '✗';
  console.log(mark, f.status.padEnd(8), (f.failReason || '').padEnd(18), '|', (f.actualValue || '').slice(0, 26).replace(/\n/g, ' ').padEnd(26), '|', sel);
}
console.log('total', json.fields.length, 'filled', json.fields.filter(f => f.status === 'filled').length, 'error', json.fields.filter(f => f.status === 'error').length, 'skipped', json.fields.filter(f => f.status === 'skipped').length);
