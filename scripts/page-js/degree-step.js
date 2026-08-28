(async () => {
  const norm = (s) => (s || '').replace(/\s+/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fire = (el, type) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, view: window }));
  const clickSeq = (el) => { fire(el, 'pointerdown'); fire(el, 'mousedown'); fire(el, 'pointerup'); fire(el, 'mouseup'); fire(el, 'click'); };
  const out = [];
  // 1. 找「学历」表单项（排除学历类型）
  const items = Array.from(document.querySelectorAll('[class*="formily-item"], [data-form-field-id]'));
  const degreeItem = items.find((it) => {
    const id = it.getAttribute('data-form-field-id') || '';
    if (id === 'degree') return true;
    return false;
  });
  if (!degreeItem) return 'degree item not found';
  out.push('item id=' + degreeItem.id + ' fid=' + degreeItem.getAttribute('data-form-field-id'));
  const sel = degreeItem.querySelector('[class*="select__selector"]');
  const inp = degreeItem.querySelector('input');
  out.push('selector=' + !!sel + ' input=' + (inp ? inp.className.slice(0, 50) + ' readonly=' + inp.readOnly : 'none'));
  // 2. 点击打开
  degreeItem.scrollIntoView({ block: 'center' });
  await sleep(300);
  clickSeq(sel || inp);
  await sleep(800);
  let dd = Array.from(document.querySelectorAll('.ud__select__dropdown')).find((d) => d.getBoundingClientRect().height > 0);
  if (!dd) { clickSeq(sel || inp); await sleep(800); dd = Array.from(document.querySelectorAll('.ud__select__dropdown')).find((d) => d.getBoundingClientRect().height > 0); }
  if (!dd) return out.join('\n') + '\nDROPDOWN NOT OPEN; shell class=' + degreeItem.querySelector('.ud__select')?.className;
  const opts = Array.from(dd.querySelectorAll('[class*="option"], li')).map((o) => norm(o.textContent)).filter(Boolean);
  out.push('dropdown open, options: ' + JSON.stringify(opts.slice(0, 12)));
  // 3. 点击「本科」
  const target = Array.from(dd.querySelectorAll('[class*="option"], li')).find((o) => norm(o.textContent) === '本科');
  if (!target) return out.join('\n') + '\nNO 本科 option';
  out.push('clicking option: tag=' + target.tagName + ' cls=' + String(target.className).slice(0, 60) + ' rect=' + JSON.stringify(target.getBoundingClientRect()));
  clickSeq(target);
  await sleep(600);
  // 4. 读状态
  const shellNow = degreeItem.querySelector('.ud__select');
  const ddStill = Array.from(document.querySelectorAll('.ud__select__dropdown')).find((d) => d.getBoundingClientRect().height > 0);
  out.push('after click: shellClass=' + String(shellNow?.className).slice(0, 80));
  out.push('after click: selectorText=' + norm(degreeItem.querySelector('[class*="select__selector"]')?.textContent));
  out.push('after click: inputValue=' + JSON.stringify(degreeItem.querySelector('input')?.value));
  out.push('after click: dropdownStillOpen=' + !!ddStill);
  out.push('after click: optionConnected=' + target.isConnected);
  return out.join('\n');
})()
