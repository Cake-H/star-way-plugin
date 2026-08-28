(function(){
  const dump = (fid) => {
    const els = Array.from(document.querySelectorAll('[data-form-field-id="' + fid + '"]'));
    return els.map((el, i) => {
      const r = el.getBoundingClientRect();
      const host = el.closest('.ud__select');
      const inp = el.matches('input') ? el : el.querySelector('input');
      return {
        i, tag: el.tagName, visible: r.height > 0,
        y: Math.round(r.y),
        hostText: host ? (host.textContent || '').replace(/\s+/g, '').slice(0, 20) : null,
        inpConnected: !!(inp && inp.isConnected),
      };
    });
  };
  return JSON.stringify({ language: dump('language'), degree: dump('degree'), city: dump('preferred_city_list') }, null, 1);
})()
