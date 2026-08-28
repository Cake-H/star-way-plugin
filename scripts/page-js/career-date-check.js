(() => {
  const sel = '#formily-item-career_list > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(3) > div:nth-of-type(2) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > label:nth-of-type(1) > div:nth-of-type(1) > input.ud__native-input:nth-of-type(1)';
  const el = document.querySelector(sel);
  const out = [];
  out.push('selector命中: ' + !!el);
  if (el) {
    out.push('tag=' + el.tagName + ' cls=' + String(el.className).slice(0, 60));
    out.push('wrapper(throne): ' + !!el.closest('.throne-biz-date-range-picker-wrapper'));
    out.push('wrapper(any range-picker): ' + !!el.closest('[class*="range-picker"]'));
    let n = el;
    for (let i = 0; i < 8 && n; i++) {
      out.push('up' + i + ': ' + n.tagName + '.' + String(n.className || '').slice(0, 70));
      n = n.parentElement;
    }
  }
  // 项目1 的起止时间（value=null, 仅 date_start 子项）
  const psel = '#formily-item-project_list > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(3) > div:nth-of-type(2) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > label:nth-of-type(1) > div:nth-of-type(1) > input.ud__native-input:nth-of-type(1)';
  const pel = document.querySelector(psel);
  out.push('项目1 selector命中: ' + !!pel + (pel ? ' wrapper=' + !!pel.closest('.throne-biz-date-range-picker-wrapper') : ''));
  return out.join('\n');
})()
