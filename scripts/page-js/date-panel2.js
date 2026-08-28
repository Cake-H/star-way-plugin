(async () => {
  const edu = document.querySelector('#formily-item-education_list');
  const inp = edu && edu.querySelector('input.ud__native-input');
  if (!inp) return 'no date input';
  inp.scrollIntoView({ block: 'center' });
  const fire = (el) => ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(type =>
    el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true })));
  const findPanel = () => document.querySelector('.ud__picker-panel-body-content');
  let panel = null;
  for (let attempt = 0; attempt < 3 && !panel; attempt++) {
    fire(inp);
    inp.focus();
    await new Promise(r => setTimeout(r, 900));
    panel = findPanel();
    if (!panel) {
      // 试点外壳
      const host = inp.closest('[class*="picker"]') || inp.parentElement.parentElement;
      fire(host);
      await new Promise(r => setTimeout(r, 900));
      panel = findPanel();
    }
  }
  if (!panel) {
    const anyPicker = Array.from(document.querySelectorAll('[class*="picker"]')).filter(d => d.getBoundingClientRect().height > 50).map(d => String(d.className).slice(0, 60));
    return 'PANEL NEVER OPENED; visible picker els: ' + anyPicker.join(' | ') + ' ; active=' + String(document.activeElement && document.activeElement.className).slice(0, 50);
  }
  const out = [];
  let n = panel;
  for (let i = 0; i < 7 && n; i++) {
    out.push('UP' + i + ': ' + n.tagName + '.' + String(n.className || '').slice(0, 80));
    n = n.parentElement;
  }
  const wrap = panel.closest('[class*="picker-panel"]') || panel;
  const header = wrap.querySelector('[class*="header"]');
  if (header) {
    const walk = (x, depth) => {
      if (depth > 4) return;
      const cls = String(x.className || '').slice(0, 70);
      const txt = x.children.length === 0 ? ' <<' + (x.textContent || '').trim().slice(0, 16) + '>>' : '';
      out.push('  '.repeat(depth) + x.tagName + '.' + cls + txt);
      for (const c of x.children) walk(c, depth + 1);
    };
    walk(header, 0);
  } else out.push('no header');
  return out.join('\n');
})()
