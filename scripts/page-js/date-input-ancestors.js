(function(){
  const edu = document.querySelector('#formily-item-education_list');
  const inp = edu && edu.querySelector('input.ud__native-input');
  if (!inp) return 'no input';
  const chain = [];
  let n = inp;
  for (let i = 0; i < 10 && n; i++) {
    chain.push(n.tagName + '.' + String(n.className || '').slice(0, 60));
    n = n.parentElement;
  }
  // 区间壳内的所有输入框
  const host = inp.closest('[class*="picker"]');
  const inputs = host ? Array.from(host.querySelectorAll('input')).map(i => i.className.slice(0, 40) + ' placeholder=' + i.placeholder) : [];
  return chain.join('\n') + '\nHOST=' + (host ? String(host.className).slice(0, 60) : 'none') + '\nINPUTS:\n' + inputs.join('\n');
})()
