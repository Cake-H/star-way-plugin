(async () => {
  const edu = document.querySelector('#formily-item-education_list');
  if (!edu) return 'no education_list';
  const inp = edu.querySelector('input.ud__native-input');
  if (!inp) return 'no date input';
  inp.scrollIntoView({ block: 'center' });
  ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(type =>
    inp.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true })));
  inp.focus();
  await new Promise(r => setTimeout(r, 1000));
  const cands = Array.from(document.querySelectorAll('div')).filter(d => {
    const cls = String(d.className || '');
    if (!/picker|date|calendar/i.test(cls)) return false;
    const r = d.getBoundingClientRect();
    const st = getComputedStyle(d);
    return r.height > 100 && st.display !== 'none' && st.visibility !== 'hidden';
  });
  if (!cands.length) return 'no panel found';
  const p = cands[cands.length - 1];
  const heads = Array.from(p.querySelectorAll('*')).filter(n => /header|title|year|month/i.test(String(n.className)) && n.children.length <= 3).slice(0, 8)
    .map(n => n.tagName + '.' + String(n.className).slice(0, 60) + ' <<' + (n.textContent || '').trim().slice(0, 20) + '>>');
  const btns = Array.from(p.querySelectorAll('button, [role="button"], span')).filter(n => /prev|next|arrow/i.test(String(n.className) + (n.getAttribute('aria-label') || ''))).slice(0, 10)
    .map(n => n.tagName + '.' + String(n.className).slice(0, 60) + ' aria=' + n.getAttribute('aria-label'));
  return 'PANEL cls=' + String(p.className).slice(0, 100) + '\nHEADS:\n' + heads.join('\n') + '\nBTNS:\n' + btns.join('\n');
})()
