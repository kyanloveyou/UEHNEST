# Module 9 — hướng dẫn triển khai
1. `firebase deploy --only functions` (cần gói Blaze — điểm chặn B01), `firestore:rules`, `storage`, `firestore:indexes`.
2. Cập nhật Storage bucket đang dùng: `khaidayy-hub.firebasestorage.app`.
3. Bật khóa kdCoins CHỈ sau cùng: đặt `lockCoins()` = true trong firestore.rules và
   `window.KDX_M9_FLAGS = { interceptLegacyReward: true }` trước khối Module 9 trong HTML.
4. Rollback: xóa khối `(window.KDX_MOD || …)('reviewer', function (K) { … });` trong HTML (không module nào khác phụ thuộc); `firebase functions:delete` các hàm m9_*.
5. `firestore.rules` là một file duy nhất cho toàn bộ web (Module 1–9, bể đề, khu mentor). Làm đúng thứ tự ở mục "Đưa rules lên Firebase", không dán khi chưa so với bản đang chạy.
6. Bật `lockCoins()` khi chưa deploy Functions và chưa bật `interceptLegacyReward` thì điểm danh, mở khóa và quà tặng cũ sẽ bị PERMISSION_DENIED.

## Đưa rules lên Firebase
1. Vào Firebase Console, mục Firestore, Rules. Chép bản đang chạy ra một file để dự phòng và so với `firestore.rules`. Bản đang chạy có collection nào mà file này chưa có thì bổ sung trước.
2. Đưa code web mới lên trước. Web mới ghi `uid` vào `registeredUsers` khi người dùng đăng nhập.
3. Nhờ mọi mod và admin đăng xuất rồi đăng nhập lại một lần.
4. Publish rules. Từ lúc này quyền cũ trong `tempAdmins` không có `uid` sẽ hết tác dụng, admin chính cấp lại trong trang quản trị.
5. Thử ngay: đăng nhập, lưu điểm, chấm sao, tặng quà, duyệt tài liệu. Lỗi thì dán lại bản dự phòng.
6. `storage.rules` đưa lên cùng lúc với Module 9.

Tài khoản Google không gửi kèm email vẫn được vào như người dùng thường, không có quyền quản trị.

## App Check
Các hàm `m9_*` mặc định bắt buộc App Check. Web chưa gắn App Check, nên trước khi gắn phải đặt biến `M9_APP_CHECK=off` thì mới gọi được. Gắn xong thì bỏ biến này.

## Kiểm thử
`npm install`, rồi `npm test` (cần Java 21 cho Firestore Emulator). Bộ test giả lập các cách tấn công và cả thao tác thường ngày của người dùng.
