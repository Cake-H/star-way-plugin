(function(){
  const root = document.querySelector('[data-form-field-id="language"]');
  if (!root) return 'none';
  const inputs = Array.from(root.querySelectorAll('input'));
  const info = inputs.map((inp, i) => {
    const host = inp.closest('.ud__select');
    return {
      i,
      cls: String(inp.className).slice(0, 55),
      value: inp.value,
      readOnly: inp.readOnly,
      hostCls: host ? String(host.className).slice(0, 60) : null,
      hostText: host ? (host.textContent || '').replace(/\s+/g, '').slice(0, 24) : null,
      selText: (() => { const s = host && host.querySelector('[class*="select__selector"]'); return s ? (s.textContent || '').replace(/\s+/g, '').slice(0, 24) : null; })(),
    };
  });
  return JSON.stringify(info, null, 1);
})()
