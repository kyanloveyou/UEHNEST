# mentor-backend — server cho trang nội bộ `/baocaomentor`

> **Hiện chưa dùng.** Project đang ở gói Spark nên trang `/baocaomentor` chạy không cần server
> (xem `baocaomentor/README.md`). Thư mục này để dành cho khi lên gói Blaze: deploy hàm này rồi
> thay hàm `gen` trong `baocaomentor/app.js` bằng lệnh gọi Cloud Function để dùng key chung ở server.

Một Cloud Function duy nhất: `mentor_api` (callable, Gen 2, vùng `asia-southeast1`).

- **Quyền:** mọi lệnh đều kiểm ở server. Chỉ được gọi khi đăng nhập Firebase **và** thuộc một trong ba nhóm:
  tài khoản admin chính (`khaianhxuanai@khaidayyhub.com`), tài khoản có custom claim `admin=true`,
  hoặc email nằm trong biến `MENTOR_EMAILS`. Tài khoản thường nhận lỗi `permission-denied`.
  Email nội bộ `<id>@khaidayyhub.com` không nhận được thư nên không cần xác minh; email thật (Gmail...) phải đã xác minh.
- **Nguồn gọi:** chỉ nhận yêu cầu từ `https://uehnest.id.vn` và bắt buộc Firebase App Check. Trang web **chưa gắn App Check**:
  gắn trước khi nối trang với hàm này, hoặc tạm đặt `MENTOR_APP_CHECK=off` trong `.env`.
- **API key:** Gemini API key lưu ở Secret Manager (`GEMINI_API_KEY`), chỉ hàm đọc được.
  Trình duyệt không bao giờ thấy key; trang `/baocaomentor` chỉ chứa cấu hình web công khai của Firebase.
- **Dữ liệu:** `mentorLab/root/{kb,runs,ailog,usage}` trong Firestore, chỉ hàm (Admin SDK) đọc/ghi.
  Ảnh chụp ở phần nhật ký được nén và lưu trong Firestore, **không** dùng Cloud Storage.
- **Giới hạn:** tính theo số lần gọi Gemini thật (một lượt so sánh thường tốn 3–6 lần, gọi lỗi không tính): mỗi tài khoản
  `MENTOR_DAILY_LIMIT`/ngày (300), cả nhóm `MENTOR_GLOBAL_DAILY_LIMIT`/ngày (1000), và `MENTOR_PER_MINUTE` yêu cầu/phút (10).
- **Thời gian:** một yêu cầu gọi AI tối đa 240 giây. Khi gọi từ trình duyệt phải đặt `httpsCallable(fn, tên, { timeout: 300000 })`,
  vì mặc định của Firebase chỉ chờ 70 giây.
- **Model dự phòng:** `GEMINI_FALLBACK_MODELS`, dùng khi model chính quá tải hoặc đã đóng. Model thật đã trả lời được ghi ở từng cột.
- **Không đụng trang chính:** codebase riêng (`mentor`), không sửa `ueh-dashboard.html`, không deploy rules.

## Cột A và cột B (phần 2)

| | Cột A — AI phổ thông | Cột B — UEHNEST |
|---|---|---|
| Model | cùng model (`GEMINI_MODEL`), trừ khi phải dùng model dự phòng | cùng model |
| Tài liệu | không | chỉ tài liệu đánh dấu “Đã kiểm” trong kho (tìm bằng BM25, top 6 đoạn) |
| Ghi nguồn | không | bắt buộc `[S1]`, `[S2]`…; kho không có thì từ chối, không gọi AI |
| Phép tính | AI tự làm | AI phải gọi hàm `npv`, `irr`, `pv`, `fv`, `pmt`, `payback`, `calc` (code trong `src/finance.js`) |
| Soát số | — | đánh dấu số không đến từ câu hỏi, tài liệu hay kết quả hàm (nghi AI tự nhẩm) |

Chấm Đúng/Sai (`src/grade.js`): đáp án chuẩn là A–D thì so chữ cái; có số thì so số (hiểu cả `1.234,5` và `1,234.5`,
đổi qua lại %), sai số mặc định 1%; còn lại so chữ bỏ dấu. Bấm “Chấm Đúng/Sai” trên trang để chấm tay.

## Triển khai

> **Cần gói Blaze.** Firebase chỉ cho deploy Cloud Functions và Secret Manager khi project ở gói Blaze
> (vẫn có hạn mức miễn phí hằng tháng, nhưng phải gắn thẻ thanh toán). Nên đặt cảnh báo ngân sách (Budget alert) ~1 USD.
> Gemini API key lấy miễn phí ở Google AI Studio (gói free có giới hạn số lượt/phút).

Cần Node 22 (`firebase.json`, `package.json`).

```bash
cd mentor-backend
npm install
firebase functions:secrets:set GEMINI_API_KEY        # dán key Gemini khi được hỏi
cp .env.example .env                                  # chỉ lần đầu; .env không được commit
# Thêm email thành viên nhóm kiểm thử (nếu có) vào MENTOR_EMAILS trong file .env
firebase deploy --only functions:mentor:mentor_api
```

Codebase `mentor` tách riêng nên lệnh trên **không** đụng tới các hàm khác của project.
Nếu CLI hỏi có xoá hàm nào không thuộc codebase này, chọn **No**.

Sau đó merge PR để file `baocaomentor/index.html` lên web, mở `https://uehnest.id.vn/baocaomentor/`.

### Firestore rules

Không cần thêm rule: trình duyệt không đọc/ghi `mentorLab` trực tiếp. Chỉ cần chắc rằng rules hiện tại
**không** có khối mở toàn bộ kiểu `match /{document=**} { allow read, write: if request.auth != null; }`.
Nếu có, thêm điều kiện loại trừ `mentorLab` hoặc thu hẹp khối đó, vì một rule `allow` ở bất kỳ đâu cũng mở quyền.

## Kiểm thử cục bộ

```bash
npm test                                   # hàm tài chính, tìm tài liệu, chấm điểm, vòng gọi công cụ
firebase emulators:start --only auth,firestore,functions
python3 -m http.server 8099      # chạy ở thư mục gốc repo, rồi mở http://localhost:8099/baocaomentor/?emu=1
# (trang chỉ nối emulator khi chạy ở localhost và có ?emu)
```

Trong emulator có thể trỏ `GEMINI_BASE_URL` (file `.env.local`, không commit) tới một server giả để chạy không cần key.

## Thư viện bên thứ ba (đều có license mở, nạp từ CDN, không chép code)

firebase-functions, firebase-admin (Apache-2.0) · Firebase JS SDK (Apache-2.0) · KaTeX (MIT) ·
pdf.js (Apache-2.0) · mammoth (BSD-2-Clause) · JSZip (MIT/GPLv3 dual, dùng theo MIT) · tesseract.js (Apache-2.0).
Phần còn lại (BM25, hàm tài chính, máy tính biểu thức, trình hiển thị Markdown, các quy tắc dò lỗi) tự viết.
