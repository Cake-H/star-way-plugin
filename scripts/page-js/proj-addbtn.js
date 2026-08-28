(async () => {
  const container = document.querySelector('#formily-item-project_list');
  if (!container) return 'no project_list';
  const count = () => container.querySelectorAll('[class*="apply-form-array-card-content"]').length;
  const cands = Array.from(container.querySelectorAll('button, [role="button"], a, span, div'))
    .filter(n => {
      const t = (n.textContent || '').replace(/\s+/g, '');
      return /^(\+?添加|\+\s*新增|添加.{0,8}|新增.{0,8})$/.test(t) && t.length <= 12;
    })
    .map(n => {
      const r = n.getBoundingClientRect();
      return n.tagName + '.' + String(n.className).slice(0, 50) + ' «' + (n.textContent || '').replace(/\s+/g, '').slice(0, 14) + '» y=' + Math.round(r.y) + ' h=' + Math.round(r.height);
    });
  const before = count();
  // 点击最后一个候选（通常列表级添加在底部）
  const all = Array.from(container.querySelectorAll('button, [role="button"], a, span, div'))
    .filter(n => {
      const t = (n.textContent || '').replace(/\s+/g, '');
      return /^(\+?添加|\+\s*新增|添加.{0,8}|新增.{0,8})$/.test(t) && t.length <= 12;
    });
  const btn = all[all.length - 1];
  let clickResult = 'no btn';
  if (btn) {
    const target = btn.closest('button, [role="button"], a') || btn;
    ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(type =>
      target.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true })));
    await new Promise(r => setTimeout(r, 1500));
    clickResult = 'clicked ' + target.tagName + '.' + String(target.className).slice(0, 40) + ' → cards ' + before + '→' + count();
  }
  return 'cards before=' + before + '\nCANDS:\n' + cands.join('\n') + '\n' + clickResult;
})()
