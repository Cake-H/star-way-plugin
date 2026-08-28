(async () => {
  const norm = (s) => (s || '').replace(/\s+/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const it = document.querySelector('#formily-item-degree');
  if (!it) return 'no degree item';
  const state = () => norm(it.querySelector('[class*="select__selector"]').textContent);
  const firePlain = (el, type) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, view: window }));
  const clickSeqPlain = (el) => ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((ty) => firePlain(el, ty));
  const humanClickLike = (el) => {
    el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const base = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    const pInit = { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointerdown', pInit));
    el.dispatchEvent(new MouseEvent('mousedown', base));
    el.dispatchEvent(new PointerEvent('pointerup', pInit));
    el.dispatchEvent(new MouseEvent('mouseup', base));
    el.dispatchEvent(new MouseEvent('click', base));
  };
  const openDd = async () => {
    for (let i = 0; i < 4; i++) {
      clickSeqPlain(it.querySelector('[class*="select__selector"]'));
      await sleep(700);
      const dd = Array.from(document.querySelectorAll('.ud__select__dropdown')).find((d) => d.getBoundingClientRect().height > 8);
      if (dd) return dd;
    }
    return null;
  };
  // 变体1：humanClick 同款（带坐标+scrollIntoView）
  let dd = await openDd();
  if (!dd) return 'cannot open';
  const ddTexts = Array.from(dd.querySelectorAll('.ud__select__list__item')).map((c) => norm(c.textContent));
  out.push('visible dd items: ' + JSON.stringify(ddTexts));
  let opt = Array.from(dd.querySelectorAll('.ud__select__list__item')).find((c) => norm(c.textContent) === '本科');
  if (!opt) return out.join('\n') + '\nno 本科 item in visible dd';
  const connected0 = opt.isConnected;
  humanClickLike(opt);
  await sleep(600);
  out.push('V1 humanClickLike: text=' + state() + ' connectedBefore=' + connected0 + ' connectedAfter=' + opt.isConnected);
  if (state()) return out.join('\n') + '\n=> V1 works';
  // 变体2：无坐标纯事件（对照，应成功）
  dd = await openDd();
  if (!dd) return out.join('\n') + '\ncannot reopen for V2';
  opt = Array.from(dd.querySelectorAll('.ud__select__list__item')).find((c) => norm(c.textContent) === '本科');
  clickSeqPlain(opt);
  await sleep(600);
  out.push('V2 plain clickSeq: text=' + state());
  return out.join('\n');
})()
