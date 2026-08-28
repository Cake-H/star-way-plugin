// 修正版：按 taskId 分组计算计划生成耗时
const fs = await import('node:fs');

function analyzePlan(file) {
  const t = fs.readFileSync(file, 'utf8');
  const chunks = t.split('====NEXT====').filter(Boolean);
  const tasks = new Map(); // taskId -> {created, succeeded, status}
  for (const c of chunks) {
    const i = c.indexOf('{');
    if (i < 0) continue;
    try {
      const p = JSON.parse(c.slice(i));
      const d = p.data || {};
      if (!d.taskId) continue;
      const cur = tasks.get(d.taskId) || {};
      if (d.createdAtEpochMs) cur.created = d.createdAtEpochMs;
      if (d.status === 'SUCCEEDED' && d.updatedAtEpochMs) cur.succeeded = d.updatedAtEpochMs;
      cur.status = d.status || cur.status;
      cur.count = (cur.count || 0) + 1;
      tasks.set(d.taskId, cur);
    } catch {}
  }
  return tasks;
}

for (const [name, file] of [
  ['美团 run9', process.env.TEMP + '/run9-plan.txt'],
  ['字节 run10', process.env.TEMP + '/run10-plan.txt'],
]) {
  try {
    const tasks = analyzePlan(file);
    console.log('=== ' + name + ' ===');
    for (const [tid, v] of tasks) {
      console.log('task ' + tid.slice(0, 8) + ': status=' + v.status + ' chunks=' + v.count +
        (v.created && v.succeeded ? ' 计划耗时=' + ((v.succeeded - v.created) / 1000).toFixed(1) + 's' : ' created=' + v.created + ' succ=' + v.succeeded));
    }
  } catch (e) { console.log(name + ' 失败: ' + e.message); }
}
