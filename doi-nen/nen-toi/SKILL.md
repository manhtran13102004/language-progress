---
name: nen-toi
description: Đổi Windows, VS Code, hình nền desktop và Hanzii (Cốc Cốc) sang nền tối ngay lập tức, bất kể giờ nào. Dùng khi người dùng gọi /nen-toi hoặc nói "đổi nền tối", "chuyển nền tối", "dark mode".
---

# Đổi sang nền tối

Chạy ngay, không cần hỏi lại và không kiểm tra giờ:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.claude\skills\nen-sang\scripts\doi_nen.ps1" -Mode toi
```

Script đổi Windows và đặt VS Code thành `Everforest Dark`, đổi hình nền desktop sang `tiem-long-vat-dung.png` (thư mục Pictures), in `OK`/`LỖI` cho từng mục. Hanzii tự đổi theo Windows nhờ tiện ích Cốc Cốc trong `~/.claude/skills/nen-sang/hanzii-theo-windows` (người dùng cài một lần); tiện ích này cũng tự tải lại các trang web khác, trừ trang đang gõ dở hoặc đang phát video/nhạc. Tab ẩn chỉ tải lại khi được mở lại.

Claude Desktop cũng tự theo Windows (Settings > Appearance để System); màu Rosé Pine Dawn / Everforest Dark của phiên Claude Code trong app do plugin `~/.claude/skills/mau-rose-everforest` đặt, script không đụng tới.

- Báo ngắn gọn kết quả. Mục nào `LỖI` thì nói rõ. Script không kiểm tra Hanzii, nên không khẳng định Hanzii đã đổi.
- **Không** tắt máy, **không** sửa trực tiếp file dữ liệu của Cốc Cốc.
- **Không** điều khiển cửa sổ Cốc Cốc (UI Automation, đưa cửa sổ lên trên): nó cướp focus khi người dùng đang làm việc.
