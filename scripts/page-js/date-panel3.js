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
  if (!panel) return 'panel not open after retries; input val=' + JSON.stringify(inp.value);
  const out = [];
  const walk = (x, depth) => {
    if (depth > 6) return;
    const cls = String(x.className || '').slice(0, 66);
    const txt = x.children.length === 0 ? ' <<' + (x.textContent || '').trim().slice(0, 14) + '>>' : '';
    out.push('  '.repeat(depth) + x.tagName + '.' + cls + txt);
    for (const c of x.children) walk(c, depth + 1);
  };
  walk(panel, 0);
  return out.join('\n');
})()
