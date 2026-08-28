(async () => {
  const norm = (s) => (s || '').replace(/\s+/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fire = (el, type) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, view: window }));
  const clickSeq = (el) => ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((ty) => fire(el, ty));
  const out = [];
  const it = document.querySelector('#formily-item-degree');
  if (!it) return 'no degree item';
  const state = () => norm(it.querySelector('[class*="select__selector"]').textContent);
  const findDd = () => Array.from(document.querySelectorAll('.ud__select__dropdown')).find((d) => d.getBoundingClientRect().height > 8);
  const cur = state();
  out.push('initial state=' + cur);
  // 已选中则先换个字段测：直接报告
  const inp = it.querySelector('input[class*="select__selector"]');
  // 变体X：模拟扩展——点击外壳里的搜索 input 打开（搜索态）
  it.scrollIntoView({ block: 'center' });
  await sleep(300);
  clickSeq(inp);
  inp.focus();
  await sleep(800);
  let dd = findDd();
  if (!dd) { clickSeq(inp); await sleep(700); dd = findDd(); }
  if (!dd) return out.join('\n') + '\nX: dropdown not open';
  const optX = Array.from(dd.querySelectorAll('.ud__select__list__item')).find((c) => norm(c.textContent) === '硕士');
  if (!optX) return out.join('\n') + '\nX: no 硕士 item; items=' + Array.from(dd.querySelectorAll('.ud__select__list__item')).map((c) => norm(c.textContent)).join('|');
  clickSeq(optX);
  await sleep(600);
  out.push('X 点搜索态打开的选项: state=' + state() + ' ddOpen=' + !!findDd());
  return out.join('\n');
})()
