(function(){
  const el = document.querySelector('[data-form-field-id="language"]');
  if (!el) return 'none';
  const out = [];
  out.push('SELF: ' + el.tagName + '.' + String(el.className).slice(0, 70));
  const walk = (x, depth) => {
    if (depth > 5) return;
    const cls = String(x.className || '').slice(0, 60);
    const txt = x.children.length === 0 ? ' <<' + (x.textContent || '').trim().slice(0, 14) + '>>' : '';
    out.push('  '.repeat(depth) + x.tagName + '.' + cls + txt);
    for (const c of x.children) walk(c, depth + 1);
  };
  walk(el, 0);
  return out.join('\n');
})()
