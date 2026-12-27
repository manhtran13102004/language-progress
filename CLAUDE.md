# CLAUDE.md

## Bối cảnh người học
- Người dùng đang học **song song tiếng Trung và tiếng Nhật**.
- Tiếng Trung: hiện chỉ tập trung **giản thể**.

## Quy tắc: Hán tự liên quan tiếng Nhật
**Chỉ áp dụng khi người dùng hỏi trực tiếp về một Hán tự/từ trong chat.**
**KHÔNG** thay đổi cách tạo/ghi flashcard Anki — giữ nguyên quy trình hiện có, không thêm các thông tin dưới đây vào thẻ.

Khi người dùng hỏi về một Hán tự (hoặc từ Hán) mà chữ đó **quan trọng/thông dụng trong tiếng Nhật**, trong câu trả lời hãy bổ sung ngắn gọn:

1. **Nghĩa trong tiếng Nhật** (nêu rõ nếu khác nghĩa so với tiếng Trung).
2. **Cách đọc** chính (on'yomi / kun'yomi nếu cần).
3. **1–2 ví dụ ngắn** (từ hoặc câu) kèm nghĩa tiếng Việt, để thấy chữ đó dùng trong **ngữ cảnh** nào.
4. **Dạng chữ**: nếu tiếng Nhật dùng dạng **khác giản thể** thì phải báo rõ:
   - Nhật dùng **phồn thể** (vd: 愛 vs 爱, 書 vs 书) → ghi chú "⚠ Nhật dùng phồn thể: X".
   - Nhật dùng **shinjitai** (dạng giản hoá riêng của Nhật, khác cả giản thể Trung lẫn phồn thể) (vd: 駅 vs 驿/驛, 気 vs 气/氣) → ghi rõ cả ba dạng.
   - Nếu giống hệt giản thể thì không cần ghi chú.

Giữ phần này **ngắn gọn**, không dài dòng.

Ví dụ định dạng:
> **学** (học) — JP: 学 (giống giản thể) · đọc: がく / まなぶ
> - 学生（がくせい）: học sinh, sinh viên
> - 日本語を学ぶ: học tiếng Nhật
>
> **书** (sách) — ⚠ JP dùng phồn thể **書** · đọc: しょ / かく (viết)
> - 書く（かく）: viết — *lưu ý: tiếng Nhật 書 thiên về nghĩa "viết"*
> - 図書館（としょかん）: thư viện.


## Quy tắc: Từ ghép phải có `/` khi từ đơn có Kanji cần học
Áp dụng cho từ vựng trong `chinese/chinese.txt` và thẻ Anki tiếng Trung (khi thêm từ, gợi ý từ ghép, kiểm tra trước khi nạp).

**Khi một từ đơn mới học có Kanji tiếng Nhật cần học thêm** (dạng khác giản thể, vd `沉/沈`), **mọi từ ghép chứa từ đó** cũng phải ghi `/` kèm biến thể/dị thể tương ứng, giản thể đứng trước. Dạng sau `/` phải khớp với dạng đã ghi ở từ đơn.
- Đúng: `沉思/沈思`, `深沉/深沈`. Thiếu: `沉思`, `深沉`.

**Được phép không ghi `/`** nếu thuộc một trong hai trường hợp:
1. Kanji đó **hiếm** trong tiếng Nhật.
2. **Tất cả** từ đơn cấu thành đã học từ **ngày trước đó**, không phải ngày từ ghép xuất hiện. Chỉ cần một từ đơn học cùng ngày với từ ghép thì không được miễn theo mục này.

Khi kiểm tra trước lúc nạp Anki, từ ghép nào thiếu thì liệt kê kèm dạng đề xuất và hỏi người dùng, không tự bỏ qua.


## Quy tắc: Bỏ dạng phồn thể ít giá trị
Phạm vi giống quy tắc trên. Mục đích: dành sức học những từ quan trọng hơn.

**Bỏ dạng phồn thể** của một chữ (chỉ bỏ dạng đó, vẫn giữ từ và dạng giản thể) khi thỏa **cả hai** điều kiện:
1. Tiếng Nhật **không dùng** dạng đó.
2. Dạng đó **không giúp học chữ khác**: không có từ đơn/từ ghép nào khác đáng học chứa nó làm thành phần.

Chỉ thỏa một điều kiện thì giữ. Vd giữ `龙/龍` vì 龍 là thành phần của 襲, 籠.

Sau khi bỏ, phần sau `/` ghi thế nào:
- Dạng Nhật **khác** giản thể → thay bằng dạng Nhật: `灵/靈` → `灵/霊`.
- Dạng Nhật **giống** giản thể → bỏ luôn `/`: `号召/號召` → `号召`.
- Từ ghép: xét **từng chữ**, chữ nào còn dạng cần học thì vẫn giữ `/`: `号码/號碼` → `号码/号碼`.


## Quy tắc: Chuyển nền sáng trước khi tắt máy buổi tối
**Khi người dùng nhờ tắt máy** và giờ hiện tại trong khoảng **20:00–22:00** (kiểm tra bằng `Get-Date`), gọi skill `nen-sang` **trước** khi tắt, để sáng hôm sau không phải chuyển lại. Ngoài khung giờ này thì không đổi theme (trừ khi người dùng yêu cầu).

Muốn đổi vào lúc khác, người dùng tự gọi `/nen-sang` hoặc `/nen-toi` (chạy ngay, bất kể giờ nào).

Skill chạy ngầm, chuyển:
1. **Windows** → nền sáng.
2. **VS Code** → Rosé Pine Dawn (nen-toi: Everforest Dark).
3. **Hanzii** trên Cốc Cốc → tự theo Windows nhờ tiện ích "Hanzii theo nền Windows" (người dùng cài một lần). **Không** điều khiển cửa sổ Cốc Cốc vì sẽ cướp focus khi người dùng đang làm việc.

Báo ngắn gọn kết quả rồi mới tắt máy. Mục nào `LỖI` thì nói rõ, không báo là đã xong. **Không** sửa trực tiếp file dữ liệu của Cốc Cốc.
