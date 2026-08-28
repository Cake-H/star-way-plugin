(async () => {
  const norm = (s) => (s || '').replace(/\s+/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const it = document.querySelector('#formily-item-degree');
  if (!it) return 'no degree item';
  const state = () => norm(it.querySelector('[class*="select__selector"]').textContent);
  const hostEl = it.querySelector('.ud__select');
  const ctrl = it.querySelector('input');
  const humanClick = (el) => {
    try { el.scrollIntoView({ block: 'nearest', behavior: 'instant' }); } catch {}
    const r = el.getBoundingClientRect();
    const base = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    const pInit = { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointerdown', pInit));
    el.dispatchEvent(new MouseEvent('mousedown', base));
    el.dispatchEvent(new PointerEvent('pointerup', pInit));
    el.dispatchEvent(new MouseEvent('mouseup', base));
    el.dispatchEvent(new MouseEvent('click', base));
  };
  out.push('initial=' + state());
  // === 完全镜像 fast path ===
  ctrl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  try { ctrl.blur(); } catch {}
  await sleep(200);
  const selectorEl = hostEl.querySelector('[class*="select__selector"]') || hostEl;
  let dd = null;
  for (let i = 0; i < 3 && !dd; i++) {
    humanClick(selectorEl);
    const t0 = Date.now();
    while (Date.now() - t0 < 1200) {
      await sleep(120);
      dd = Array.from(document.querySelectorAll('.ud__select__dropdown')).find((d) => { const r = d.getBoundingClientRect(); return r.height >= 8 && r.width >= 8; }) || null;
      if (dd) break;
    }
  }
  if (!dd) return out.join('\n') + '\ndd not open';
  const opts = Array.from(dd.querySelectorAll('.ud__select__list__item')).filter((o) => norm(o.textContent));
  out.push('opts=' + opts.map((o) => norm(o.textContent)).join('|'));
  const pick = opts.find((o) => norm(o.textContent) === "硕士");
  if (!pick) return out.join('\n') + '\nno pick';
  humanClick(pick);
  await sleep(250);
  out.push('after click: state=' + state() + ' ddOpen=' + !!Array.from(document.querySelectorAll('.ud__select__dropdown')).find((d) => d.getBoundingClientRect().height >= 8));
  return out.join('\n');
})()
