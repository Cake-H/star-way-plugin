(function(){
  const root = document.querySelector('[data-form-field-id="preferred_city_list"]');
  if (!root) return 'none';
  const inp = root.querySelector('input');
  const host = inp && inp.closest('.ud__select');
  return JSON.stringify({
    inpCls: inp ? String(inp.className).slice(0, 70) : null,
    hostCls: host ? String(host.className) : null,
    ariaMulti: inp ? inp.getAttribute('aria-multiselectable') : null,
  });
})()
