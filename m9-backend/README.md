# UEHNEST backend — hướng dẫn triển khai (bản vá bảo mật)

Mọi quyền được kiểm tra ở **Firestore Rules** và **Cloud Functions**. Client (`ueh-dashboard.html`) chỉ là giao diện:
ai mở DevTools cũng gọi thẳng Firebase được, nên không được dựa vào `if (isAdmin)` phía client.

## Thứ tự triển khai (làm đúng thứ tự)

1. **Deploy Functions** (cần gói Blaze — điểm chặn B01):
   `npm install` trong `m9-backend/`, rồi `firebase deploy --only functions`.
   Có hàm mới `kd_economy` (mọi giao dịch KD Credit) — client mới gọi hàm này.
   Hàm cũ `m9_claimLegacyReward` đã bỏ: `firebase functions:delete m9_claimLegacyReward`.
2. **Chạy script dọn dữ liệu** (chạy thử trước, rồi ghi thật):
   ```
   GOOGLE_APPLICATION_CREDENTIALS=/duong/dan/service-account.json npm run migrate
   GOOGLE_APPLICATION_CREDENTIALS=/duong/dan/service-account.json npm run migrate:apply
   ```
   Script xóa `geminiApiKey` còn sót trong mọi hồ sơ, xóa trường thừa trong `registeredUsers` (vd. mật khẩu thô cũ),
   gắn `uid` cho `registeredUsers`/`tempAdmins`, chuyển link Premium vào `documents/{id}/secret/main`, băm `urlKey`,
   và gắn custom claim `admin=true` cho Admin chính.
3. **Deploy rules + index**: `firebase deploy --only firestore:rules,firestore:indexes,storage`.
   `firestore.rules` giờ là bộ rules **đầy đủ** — thay thế toàn bộ rules cũ, không gộp.
4. **Đăng tải `ueh-dashboard.html` mới.**

## Sau khi triển khai

- Người dùng đang dùng Gemini key cũ (từng lưu trên Firestore) nên **thu hồi key đó** ở Google AI Studio — key đã từng đọc được bởi mọi tài khoản.
- Quyền tạm (Mod/Phó Tướng) nào script không gắn được `uid` sẽ mất hiệu lực → cấp lại.
- Đơn bảo chứng đã đánh dấu "đạt" trước bản vá cần bấm **"Đạt" lần nữa** trước khi duyệt (server giờ chốt điểm & file tại lúc kiểm tra).

## Rollback
Deploy lại rules cũ và HTML cũ; `firebase functions:delete kd_economy`. KD đã ghi vẫn nằm trong sổ cái `m5_kd_ledger`.
