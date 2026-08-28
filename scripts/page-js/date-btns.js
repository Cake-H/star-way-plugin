(async () => {
  const edu = document.querySelector('#formily-item-education_list');
  const inp = edu && edu.querySelector('input.ud__native-input');
  if (!inp) return 'no date input';
  inp.scrollIntoView({ block: 'center' });
  const fire = (el) => ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(type =>
    el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true })));
  let panel = null;
  for (let i = 0; i < 4 && !panel; i++) {
    fire(inp); inp.focus();
    await new Promise(r => setTimeout(r, 1000));
    panel = document.querySelector('.throne-biz-date-range-picker-panel');
  }
  if (!panel) return 'panel not open';
  const btns = Array.from(panel.querySelectorAll('.ud__picker-panel-header button'));
  const yearSpan = panel.querySelector('.ud__picker-panel-header-btn');
  const before = yearSpan ? yearSpan.textContent.trim() : '?';
  const info = btns.map((b, i) => 'btn' + i + ': aria=' + b.getAttribute('aria-label') + ' html=' + b.innerHTML.slice(0, 200));
  // 试点击最后一个按钮看年份变化
  if (btns.length) {
    btns[btns.length - 1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise(r => setTimeout(r, 600));
  }
  const after = (panel.querySelector('.ud__picker-panel-header-btn') || {}).textContent || '?';
  return 'year before=' + before + ' afterLastBtnClick=' + after.trim() + '\n' + info.join('\n');
})()
