// ChatGPT + Google Tìm kiếm: chữ gạch chân chấm (rê chuột hiện popup) hoạt động như chữ thường,
// nháy đúp là chọn cả cụm để copy. Giữ Alt khi rê/bấm thì popup vẫn hiện như cũ.
// Nhận diện bằng kiểu gạch chân, không dùng tên class vì các trang hay đổi.
(() => {
  const dotted = (el, pseudo) => {
    const s = getComputedStyle(el, pseudo);
    return (s.textDecorationLine.includes('underline') && s.textDecorationStyle === 'dotted') ||
      (s.borderBottomStyle === 'dotted' && parseFloat(s.borderBottomWidth) > 0);
  };
  function term(e) {
    let el = e.target;
    if (el && el.nodeType === 3) el = el.parentElement;
    if (!(el instanceof Element) || el.closest('a[href], input, textarea, [contenteditable="true"]')) return null;
    for (let i = 0; el && i < 4; i++, el = el.parentElement) {
      const text = el.textContent.trim();
      if (text.length > 80) return null; // khối lớn, không phải một cụm từ
      if (text && (dotted(el) || dotted(el, '::after') ||
        (el.childElementCount === 1 && dotted(el.firstElementChild)))) return el;
    }
    return null;
  }
  function block(e) {
    if (e.altKey) return;
    const el = term(e);
    if (!el) return;
    e.stopImmediatePropagation(); // không preventDefault: vẫn bôi đen bằng chuột được
    for (const x of [el, ...el.querySelectorAll('*')]) {
      x.style.setProperty('user-select', 'text', 'important');
      x.style.setProperty('cursor', 'text', 'important');
    }
    if (e.type === 'dblclick') getSelection().selectAllChildren(el);
  }
  for (const t of ['pointerover', 'pointerenter', 'pointermove', 'mouseover', 'mouseenter', 'mousemove',
    'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'focusin', 'focus'])
    addEventListener(t, block, true);
})();
