// ===== C1 Speaking Lab – cấu hình (cô chỉ cần sửa file này) =====
window.APP_CONFIG = {
  // Dán URL Web App của Google Apps Script vào đây. Để trống = chế độ thử (dữ liệu chỉ lưu trên máy).
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbz_Qf2jNOz9aEjFJOsLXtV4GzTNU4HIu34FnSkEL-PYS3kXATCTjW97a_-TfxGlcpIGHg/exec",
  // Link khảo sát (Google Form). Để trống thì web không hiện nút khảo sát.
  SURVEY_PRE_URL: "https://docs.google.com/forms/d/e/1FAIpQLSe6mxUFgx2E_d12X1fhcEwYpJ2S3YsaoRamlNw_fmdQxAH9HA/viewform",   // khảo sát đầu kỳ
  SURVEY_POST_URL: "https://docs.google.com/forms/d/e/1FAIpQLSeSGCdtvBQ8uUqiTS8jFA8DO0JyY1W7I9BYPr_W97k8Y-xt2Q/viewform",  // khảo sát cuối kỳ
  SURVEY_POST_FROM_WEEK: 10, // từ tuần này trở đi mới hiện khảo sát cuối kỳ
  // Mặc định khi chạy thử (khi có Apps Script, ngày bắt đầu lấy theo từng lớp trong tab classes)
  DEFAULT_START: "2026-12-21",
  WEEKS: 10,
  PER_WEEK: 2,          // số lượt mỗi tuần
  GRACE_WEEKS: 2,       // số tuần được làm trước khi tính trễ (2 = hết Chủ nhật của tuần kế tiếp)
  TARGET: 20,           // 20 lượt = 10 điểm
  MIN_RATIO: 0.6,       // lượt hợp lệ khi nói được ít nhất 60% thời lượng yêu cầu
  DEMO_CLASSES: ["NNC1-01", "NNC1-02", "NNC1-03"]
};
