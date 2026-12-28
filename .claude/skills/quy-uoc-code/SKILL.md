---
name: quy-uoc-code
description: Quy ước bắt buộc của chủ repo UEHNEST khi viết hoặc sửa code. Dùng mỗi khi thêm, sửa, dọn hoặc gỡ code trong repo này.
---

# Quy ước code UEHNEST

## 1. Không comment trong code
- Code mới không kèm comment, dù là HTML, CSS, JS hay test.
- Đặt tên biến và hàm đủ rõ để tự giải thích. Điều cần giải thích thì nói trong chat hoặc nội dung commit.
- Toàn bộ comment cũ trong file .js, .html, .css, .rules đã được dọn. Không thêm lại.
- Lưu ý triển khai cần giữ lâu dài thì ghi vào README của thư mục đó.

## 2. Không xóa thứ đang hoạt động khi chưa được phép
- Áp dụng cho tính năng, nút, trang, hàm đang dùng, dữ liệu, file và nhánh.
- Cần gỡ hoặc thay thế thì nói rõ sẽ mất gì, hỏi chủ repo và chờ câu trả lời đồng ý rõ ràng.
- Tính năng mới thêm vào bên cạnh tính năng cũ, giữ nguyên cách chạy cũ và dữ liệu người dùng.
- Trước khi commit, xem `git diff` và kiểm tra từng dòng bị xóa: chức năng cũ vẫn phải còn.
