(async () => {
  const norm = (s) => (s || '').replace(/\s+/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fire = (el, type) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, view: window }));
  const clickSeq = (el) => ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((ty) => fire(el, ty));
  const out = [];
  const it = document.querySelector('#formily-item-education_type');
  if (!it) return 'no education_type item';
  const openDd = async () => {
    for (let i = 0; i < 4; i++) {
      clickSeq(it.querySelector('[class*="select__selector"]'));
      await sleep(700);
      const dd = Array.from(document.querySelectorAll('.ud__select__dropdown')).find((d) => d.getBoundingClientRect().height > 0);
      if (dd) return dd;
    }
    return null;
  };
  const state = () => norm(it.querySelector('[class*="select__selector"]').textContent);
  let dd = await openDd();
  if (!dd) return 'cannot open dropdown synthetically';
  const opt = () => {
    const d = Array.from(document.querySelectorAll('.ud__select__dropdown')).find((x) => x.getBoundingClientRect().height > 0);
    return d && Array.from(d.querySelectorAll('.rc-virtual-list-holder-inner > *')).find((c) => norm(c.textContent) === '统招全日制');
  };
  // react props 检查
  const o0 = opt();
  const keys = o0 ? Object.keys(o0).filter((k) => k.startsWith('__react')) : [];
  out.push('reactKeys: ' + JSON.stringify(keys));
  const propsKey = keys.find((k) => k.startsWith('__reactProps$'));
  if (propsKey) out.push('row handlers: ' + Object.keys(o0[propsKey]).filter((k) => /^on/.test(k)).join(','));
  // 变体A：点内层元素
  const inner = o0.querySelector('[class*="option"], span, div') || o0;
  out.push('inner: ' + inner.tagName + '.' + String(inner.className).slice(0, 50));
  clickSeq(inner);
  await sleep(500);
  out.push('A inner-click: text=' + state());
  if (state()) return out.join('\n') + '\n=> A works';
  // 变体B：键盘
  const inp = it.querySelector('input');
  if (inp) {
    inp.focus();
    await sleep(200);
    const kd = (type, key) => inp.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true }));
    kd('keydown', 'ArrowDown'); kd('keyup', 'ArrowDown');
    await sleep(250);
    kd('keydown', 'Enter'); kd('keyup', 'Enter');
    await sleep(500);
    out.push('B keyboard: text=' + state());
    if (state()) return out.join('\n') + '\n=> B works';
  }
  // 变体C：React props 直调
  const o1 = opt();
  if (o1) {
    const pk = Object.keys(o1).find((k) => k.startsWith('__reactProps$'));
    if (pk && typeof o1[pk].onClick === 'function') {
      o1[pk].onClick({ preventDefault() {}, stopPropagation() {}, target: o1, currentTarget: o1, nativeEvent: {} });
      await sleep(500);
      out.push('C reactProps.onClick: text=' + state());
      if (state()) return out.join('\n') + '\n=> C works';
    } else out.push('C: no onClick on row props');
  } else out.push('C: option gone');
  return out.join('\n') + '\n=> none worked';
})()
