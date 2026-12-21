# C1 Speaking Lab – Hướng dẫn cài đặt (cho giảng viên)

Web gồm 2 phần: **trang web tĩnh** (thư mục này, đặt trên GitHub Pages) và **Google Sheets + Apps Script** (nơi lưu nhật ký). Có thể chạy thử ngay mà chưa cần phần 2.

## 0. Chạy thử ngay trên máy
Mở `index.html` bằng Chrome. Đây là **chế độ thử**: đăng nhập bằng mã SV bất kỳ, dữ liệu chỉ lưu trong trình duyệt. Nếu Chrome chặn micro hoặc không hiện transcript khi mở file trực tiếp, hãy chạy thử sau khi đưa lên GitHub Pages (bước 2), vì micro và nhận dạng giọng nói cần trang chạy qua `https`.

## 1. Tạo Google Sheets lưu nhật ký (khoảng 10 phút)
1. Tạo một Google Sheet mới, đặt tên ví dụ `C1 Speaking Lab – Data`.
2. Vào **Extensions → Apps Script**, xoá code mẫu, dán toàn bộ nội dung file `apps-script/Code.gs`, bấm Save.
3. Quay lại Sheet, tải lại trang. Trên thanh menu sẽ có **Speaking Lab**. Chọn **1. Tạo các tab** (lần đầu Google sẽ hỏi quyền, chọn tài khoản của cô → Advanced → Go to … → Allow).
4. Tab `classes`: mỗi lớp một dòng: mã lớp, tên lớp, ngày bắt đầu (yyyy-mm-dd, ví dụ 2026-12-21), số tuần (10), số lượt/tuần (2). Thêm lớp thì thêm dòng, không giới hạn số lớp.
5. Tab `roster`: dán danh sách SV: mã SV, họ tên, mã lớp (cột D để trống). Chọn menu **2. Tạo PIN** để tạo PIN 4 số, rồi gửi PIN riêng cho từng SV.
6. Trong Apps Script: **Deploy → New deployment → Web app**. Execute as: **Me**. Who has access: **Anyone**. Bấm Deploy, copy **Web app URL** (kết thúc bằng `/exec`).

## 2. Đưa web lên GitHub Pages (khoảng 10 phút)
1. Mở file `config.js`, dán Web app URL vào `APPS_SCRIPT_URL: "..."`. Khi có link Google Form khảo sát, dán vào `SURVEY_PRE_URL` (đầu kỳ) và `SURVEY_POST_URL` (cuối kỳ). Để trống thì web không hiện nút khảo sát.
2. Tạo tài khoản/đăng nhập github.com → **New repository** (ví dụ `c1-speaking-lab`, chọn Public) → **uploading an existing file** → kéo thả toàn bộ nội dung thư mục này (trừ thư mục `apps-script` nếu muốn) → Commit.
3. Repository → **Settings → Pages** → Source: *Deploy from a branch*, Branch: `main`, thư mục `/root` → Save. Sau 1–2 phút, link web có dạng `https://<tên-tài-khoản>.github.io/c1-speaking-lab/`.
4. Muốn sửa link khảo sát sau này: sửa `config.js` trên GitHub (biểu tượng bút chì) → Commit. Không cần sửa gì khác.

## 3. Theo dõi và chấm
- Tab `sessions`: mỗi lượt luyện một dòng (tuần được xếp, trễ hay không, số liệu, tự đánh giá, transcript). Cột `lecturerNote` để cô ghi chú.
- Tab `reflections`: phản tư hằng tuần (4 câu + độ tự tin).
- Tab `consent`: lựa chọn tham gia nghiên cứu (lấy dòng mới nhất của mỗi SV).
- Menu **3. Cập nhật tab summary**: mỗi SV một dòng gồm số lượt hợp lệ, **điểm /10 (0,5 điểm/lượt, tối đa 10)**, số tuần trễ, số phản tư… Dùng bộ lọc cột `classCode` để xem từng lớp. Có thể đặt trigger chạy hàm `refreshSummary` mỗi giờ (Apps Script → Triggers).

## 4. Cập nhật đề, gợi ý, bài mẫu
Đề, gợi ý và bài mẫu nằm trong `data/bank.js` (tạo từ file Excel `NganHangDe_Web_NgheNoiC1.xlsx`). Khi cô sửa file Excel, gửi lại để tạo lại `bank.js`.

## Lưu ý
- SV nên dùng **Chrome hoặc Edge**. Firefox không có nhận dạng giọng nói; web vẫn ghi âm và tính lượt.
- File ghi âm không tải lên đâu cả, SV tự tải về nếu cần nộp.
- Nếu SV đổi máy, đăng nhập lại bằng mã SV + PIN sẽ lấy lại nhật ký từ Google Sheets.
