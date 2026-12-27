// Hanzii: tự bấm "Đóng" ở thông báo "Vui lòng tắt chặn quảng cáo".
// Nhận diện bằng chữ, không dùng tên class vì trang hay đổi.
(() => {
  const TITLE = 'vui lòng tắt chặn quảng cáo', CLOSE = 'đóng';
  const norm = (s) => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

  function closeButton() {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      if (norm(w.currentNode.data) !== TITLE) continue;
      const title = w.currentNode.parentElement;
      if (!visible(title)) continue;
      // đi lên tới khung thông báo; khối nhiều chữ là đã ra ngoài khung
      for (let box = title.parentElement; box && box !== document.body; box = box.parentElement) {
        if (norm(box.textContent).length > 400) break;
        const hit = [...box.querySelectorAll('*')].filter((el) => norm(el.textContent) === CLOSE && visible(el));
        if (hit.length) return hit[hit.length - 1]; // phần tử trong cùng, click sẽ lan lên nút
      }
    }
    return null;
  }

  let timer = 0;
  const later = (ms) => { if (!timer) timer = setTimeout(check, ms); };
  function check() {
    timer = 0;
    const btn = document.body && closeButton();
    if (!btn) return;
    btn.click();
    later(500); // chưa đóng được (trang chưa sẵn sàng) thì thử lại
  }
  new MutationObserver(() => later(100)).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  later(100);
})();
