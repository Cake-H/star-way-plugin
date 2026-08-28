(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fire = (el, type) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, view: window }));
  const clickSeq = (el) => { fire(el, 'pointerdown'); fire(el, 'mousedown'); fire(el, 'pointerup'); fire(el, 'mouseup'); fire(el, 'click'); };
  const degreeItem = document.querySelector('#formily-item-degree');
  if (!degreeItem) return 'no degree item';
  degreeItem.scrollIntoView({ block: 'center' });
  await sleep(300);
  const sel = degreeItem.querySelector('[class*="select__selector"]');
  clickSeq(sel);
  await sleep(900);
  let dd = Array.from(document.querySelectorAll('.ud__select__dropdown')).find((d) => d.getBoundingClientRect().height > 0);
  if (!dd) { clickSeq(sel); await sleep(900); dd = Array.from(document.querySelectorAll('.ud__select__dropdown')).find((d) => d.getBoundingClientRect().height > 0); }
  if (!dd) return 'dropdown not open';
  const out = [];
  const walk = (x, depth) => {
    if (depth > 7) return;
    const cls = String(x.className || '').slice(0, 60);
    const txt = x.children.length === 0 ? ' <<' + (x.textContent || '').trim().slice(0, 20) + '>>' : '';
    out.push('  '.repeat(depth) + x.tagName + '.' + cls + txt);
    for (const c of x.children) walk(c, depth + 1);
  };
  walk(dd, 0);
  return out.slice(0, 60).join('\n');
})()
