# Đổi nền sáng / tối

Hai skill Claude Code `/nen-sang` và `/nen-toi`: đổi nền Windows, VS Code và hình nền desktop.

## Cài trên máy mới

1. Chép `nen-sang` và `nen-toi` vào `~/.claude/skills/`.
2. Chép 2 ảnh PNG vào thư mục Pictures của Windows (`[Environment]::GetFolderPath('MyPictures')`), giữ nguyên tên file.
3. Cài 2 extension VS Code: `mvllow.rose-pine`, `sainnhe.everforest`.
4. `settings.json` của VS Code phải có sẵn dòng `workbench.colorTheme` (script chỉ thay giá trị, không tự thêm).
5. Mở phiên Claude Code mới, chạy thử `/nen-sang`.
6. Nếu dùng Hanzii trên Cốc Cốc: `coccoc://extensions` → bật Chế độ nhà phát triển → Tải tiện ích đã giải nén → chọn `~/.claude/skills/nen-sang/hanzii-theo-windows`. Tiện ích cũng tô màu Google, Google Dịch, Google Trang tính, Excalidraw, GitHub và làm rõ màu bôi đen trên ChatGPT, bỏ popup ở chữ gạch chân chấm trên ChatGPT và Google (giữ Alt để hiện lại), tự đóng thông báo đòi tắt chặn quảng cáo trên Hanzii. Màu nằm trong các file `mau*`; sửa xong phải bấm tải lại tiện ích.
7. Màu cho Claude Desktop (phiên Claude Code trong app): chép `mau-rose-everforest` vào `~/.claude/skills/`, trong app để Settings > Appearance là System, rồi mở phiên mới. Bản Claude Code mới có thể đổi công cụ tạo màu; khi màu bị mất thì nhờ Claude chép lại `make-colors.js` và chạy `claude plugin test`.
8. Màu cho Anki: chép `nen-sang/anki-addon/mau_nen` vào `%APPDATA%\Anki2\addons21\` rồi khởi động lại Anki; trong Preferences để theme theo hệ thống. Bảng màu nằm trong `__init__.py`. Màu mặt thẻ nằm riêng trong CSS của từng loại thẻ (khối `mau-nen`), tự đồng bộ theo bộ sưu tập.

Đây là bản sao. Khi sửa skill trong `~/.claude/skills/` thì chép lại vào đây.
