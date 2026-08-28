const fs = require('fs');
const txt = fs.readFileSync(process.env.TEMP + '/run10-feedback.txt', 'utf8');
const idx = txt.indexOf('====MSG====AUTOFILL_APPLY_ASYNC_RESULT');
const line = txt.slice(idx).split('\n')[1];
const json = JSON.parse(line);
for (const a of json.result.assignments) {
  const sel = a.selector.length > 60 ? a.selector.slice(0, 34) + '…' + a.selector.slice(-20) : a.selector;
  console.log(String(a.order).padStart(2), (a.i18nLabel || a.labelText || '?').padEnd(6), '|', (a.value || '(null)').slice(0, 30).replace(/\n/g, ' '), '|', sel);
}
console.log('blocked:', json.result.blockedFields.map(b => b.i18nLabel).join(', '));
