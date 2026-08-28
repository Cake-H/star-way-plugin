// 从 run9/run10 落盘数据计算各阶段耗时
// 阶段1: 点击→计划生成（plan createdAtEpochMs → SUCCEEDED updatedAtEpochMs）
// 阶段2: 计划→填入完成（console 首条填入日志 → 末条填入日志）
const fs = await import('node:fs');

function analyzePlan(file) {
  const t = fs.readFileSync(file, 'utf8');
  const chunks = t.split('====NEXT====').filter(Boolean);
  let created = null, succeeded = null;
  for (const c of chunks) {
    const i = c.indexOf('{');
    if (i < 0) continue;
    try {
      const p = JSON.parse(c.slice(i));
      const d = p.data || {};
      if (d.createdAtEpochMs && !created) created = d.createdAtEpochMs;
      if (d.status === 'SUCCEEDED' && d.updatedAtEpochMs) succeeded = d.updatedAtEpochMs;
    } catch {}
  }
  return { created, succeeded, planMs: created && succeeded ? succeeded - created : null };
}

function analyzeConsole(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  // 时间戳格式 HH:MM:SS (UTC)
  const ts = (l) => {
    const m = l.match(/^(\d{2}):(\d{2}):(\d{2})/);
    return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : null;
  };
  let first = null, last = null, firstLine = '', lastLine = '';
  for (const l of lines) {
    const t = ts(l);
    if (t === null) continue;
    if (first === null) { first = t; firstLine = l.slice(0, 100); }
    last = t; lastLine = l.slice(0, 100);
  }
  return { first, last, spanSec: first !== null && last !== null ? last - first : null, firstLine, lastLine, total: lines.length };
}

for (const [name, plan, cons] of [
  ['美团 run9', process.env.TEMP + '/run9-plan.txt', process.env.TEMP + '/run9-console.txt'],
  ['字节 run10', process.env.TEMP + '/run10-plan.txt', process.env.TEMP + '/run10-console.txt'],
]) {
  try {
    const p = analyzePlan(plan);
    const c = analyzeConsole(cons);
    console.log('=== ' + name + ' ===');
    console.log('计划生成耗时: ' + (p.planMs !== null ? (p.planMs / 1000).toFixed(1) + 's' : '未知(created=' + p.created + ' succ=' + p.succeeded + ')'));
    console.log('页面填入跨度: ' + (c.spanSec !== null ? c.spanSec + 's' : '未知') + ' (日志 ' + c.total + ' 行)');
    console.log('  首条: ' + c.firstLine);
    console.log('  末条: ' + c.lastLine);
  } catch (e) { console.log(name + ' 读取失败: ' + e.message); }
}
