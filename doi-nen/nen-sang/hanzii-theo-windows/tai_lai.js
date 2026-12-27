// Mọi trang khác: tải lại khi nền Windows đổi so với lúc trang được mở.
// Tab đang ẩn chỉ tải lại khi người dùng mở lại tab đó, tránh tải hàng loạt.
(() => {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const loaded = mq.matches;
  const typed = new Set();
  addEventListener('input', (e) => typed.add(e.composedPath()[0]), true);

  const hasDraft = () => [...typed].some((el) => {
    if (!el.isConnected) return false;
    if (el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT') return true;
    return ((el.value ?? el.textContent) || '').trim() !== '';
  });
  const isPlaying = () => [...document.querySelectorAll('video, audio')].some((m) => !m.paused && !m.ended);

  function check() {
    if (document.hidden || mq.matches === loaded) return;
    if (hasDraft() || isPlaying()) return; // không làm mất nội dung đang gõ/đang phát
    location.reload();
  }
  mq.addEventListener('change', () => setTimeout(check, 300));
  document.addEventListener('visibilitychange', check);
})();
