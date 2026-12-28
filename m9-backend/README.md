# Module 9 — hướng dẫn triển khai
1. `firebase deploy --only functions` (cần gói Blaze — điểm chặn B01), `firestore:rules`, `storage`, `firestore:indexes`.
2. Cập nhật Storage bucket đang dùng: `khaidayy-hub.firebasestorage.app`.
3. Bật khóa kdCoins CHỈ sau cùng: đặt `lockCoins()` = true trong firestore.rules và
   `window.KDX_M9_FLAGS = { interceptLegacyReward: true }` trước khối Module 9 trong HTML.
4. Rollback: xóa khối `(window.KDX_MOD || …)('reviewer', function (K) { … });` trong HTML (không module nào khác phụ thuộc); `firebase functions:delete` các hàm m9_*.
5. `firestore.rules` ở đây chỉ bổ sung cho Module 9: gộp vào rules Module 1–8 đang chạy, không dán đè. Nếu rules cũ đã có `match` cho `documents` thì chỉ chép các điều kiện `m9Badge`/`contentVersion`/`targetSemester`.
6. Bật `lockCoins()` khi chưa deploy Functions và chưa bật `interceptLegacyReward` thì điểm danh, mở khóa và quà tặng cũ sẽ bị PERMISSION_DENIED.
