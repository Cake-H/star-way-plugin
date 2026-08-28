(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fire = (el, type) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, view: window }));
  const clickSeq = (el) => { fire(el, 'pointerdown'); fire(el, 'mousedown'); fire(el, 'pointerup'); fire(el, 'mouseup'); fire(el, 'click'); };
  const degreeItem = document.querySelector('#formily-item-degree');
  degreeItem.scrollIntoView({ block: 'center' });
  await sleep(300);
  clickSeq(degreeItem.querySelector('[class*="select__selector"]'));
  await sleep(1000);
  const out = [];
  const dds = Array.from(document.querySelectorAll('.ud__select__dropdown'));
  out.push('total dropdowns: ' + dds.length);
  dds.forEach((d, i) => {
    const r = d.getBoundingClientRect();
    const inner = d.querySelector('.rc-virtual-list-holder-inner');
    const kids = inner ? inner.children.length : -1;
    const texts = inner ? Array.from(inner.children).map((c) => (c.textContent || '').trim().slice(0, 12)).join('|') : '';
    out.push(`dd${i}: vis=${r.height > 0} h=${Math.round(r.height)} kids=${kids} texts=${texts.slice(0, 80)} cls=${String(d.className).slice(0, 60)}`);
  });
  // 等更久再看一次（虚拟列表可能延迟渲染）
  await sleep(2000);
  const dds2 = Array.from(document.querySelectorAll('.ud__select__dropdown'));
  dds2.forEach((d, i) => {
    const inner = d.querySelector('.rc-virtual-list-holder-inner');
    const texts = inner ? Array.from(inner.children).map((c) => (c.textContent || '').trim().slice(0, 12)).join('|') : '';
    out.push(`dd${i} @3s: kids=${inner ? inner.children.length : -1} texts=${texts.slice(0, 80)}`);
  });
  return out.join('\n');
})()
