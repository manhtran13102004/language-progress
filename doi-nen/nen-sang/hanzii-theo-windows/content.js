// Chỉ can thiệp khi nền Windows vừa đổi, nên bật/tắt bằng tay trong Hanzii vẫn được giữ.
(() => {
  const KEY = 'nenWindowsDaApDung';
  const mq = matchMedia('(prefers-color-scheme: dark)');
  function sync(reload) {
    const want = mq.matches ? 'dark' : 'light';
    if (localStorage.getItem(KEY) === want) return;
    let s;
    try { s = JSON.parse(localStorage.getItem('setting')); } catch { return; }
    if (!s || typeof s !== 'object') return; // Hanzii chưa lưu cài đặt: trang tự theo Windows
    localStorage.setItem(KEY, want);
    if (!!s.darkMode === mq.matches) return;
    s.darkMode = mq.matches;
    localStorage.setItem('setting', JSON.stringify(s));
    if (reload) location.reload();
  }
  sync(false); // document_start: chạy trước khi Hanzii đọc cài đặt
  mq.addEventListener('change', () => sync(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(true); });
})();
