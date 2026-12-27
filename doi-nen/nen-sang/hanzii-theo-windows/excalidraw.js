// Excalidraw: đặt giao diện "theo hệ thống" một lần; sau đó chọn tay trong menu vẫn được giữ.
if (!localStorage.getItem('nenWindowsDaApDung')) {
  localStorage.setItem('nenWindowsDaApDung', '1');
  localStorage.setItem('excalidraw-theme', 'system');
}
