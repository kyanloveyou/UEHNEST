# mentor-backend — server cho trang mentor (thư mục `baocaomentor/`)

> **Hiện chưa dùng.** Project đang ở gói Spark nên trang mentor chạy không cần server
> (xem `baocaomentor/README.md`). Thư mục này để dành cho khi lên gói Blaze. Bộ lệnh và chỗ lưu dữ liệu khác trang hiện tại,
> nên deploy xong còn phải sửa trang; bảng đối chiếu ở `baocaomentor/README.md`, mục "Chuyển sang server".

Một Cloud Function duy nhất: `mentor_api` (callable, Gen 2, vùng `asia-southeast1`).

- **Quyền:** mọi lệnh đều kiểm ở server. Chỉ được gọi khi đăng nhập Firebase **và** thuộc một trong ba nhóm:
  tài khoản admin chính (biến `MAIN_ADMIN_EMAIL`, mặc định `khaianhxuanai@khaidayyhub.com`), tài khoản có custom claim `admin=true`,
  hoặc email nằm trong biến `MENTOR_EMAILS`. Tài khoản thường nhận lỗi `permission-denied`.
  Email nội bộ `<id>@khaidayyhub.com` không nhận được thư nên không cần xác minh; email thật (Gmail...) phải đã xác minh.
- **Nguồn gọi:** chỉ nhận yêu cầu từ `https://uehnest.id.vn` và bắt buộc Firebase App Check. Trang web **chưa gắn App Check**:
  gắn trước khi nối trang với hàm này, hoặc tạm đặt `MENTOR_APP_CHECK=off` trong `.env`.
- **API key:** Gemini API key lưu ở Secret Manager (`GEMINI_API_KEY`), chỉ hàm đọc được.
  Trình duyệt không bao giờ thấy key; trang mentor chỉ chứa cấu hình web công khai của Firebase.
- **Dữ liệu:** `mentorLab/root/{kb,runs,ailog,usage,meta}` trong Firestore, chỉ hàm (Admin SDK) đọc/ghi.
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

Lệnh trên chỉ đưa server lên. Trang mentor (`https://uehnest.id.vn/ef22f1y62zcs777r/`) chưa gọi tới hàm này.

Các lệnh: `whoami`, `transcribe`, `compare`, `runs.list`, `runs.grade`, `kb.list`, `kb.get`, `kb.save`, `kb.delete`, `ailog.add`,
`ailog.list`, `ailog.shots`, `ailog.delete`. Ba lệnh `*.list` trả từng trang: còn `nextCursor` thì gửi lại `cursor` = giá trị đó.

### Firestore rules

Hàm này không cần rule nào (Admin SDK bỏ qua rules). Trang mentor thì có đoạn rules riêng, xem `baocaomentor/README.md`. Chỉ cần chắc rằng rules hiện tại
**không** có khối mở toàn bộ kiểu `match /{document=**} { allow read, write: if request.auth != null; }`.
Nếu có, thêm điều kiện loại trừ `mentorLab` hoặc thu hẹp khối đó, vì một rule `allow` ở bất kỳ đâu cũng mở quyền.

## Kiểm thử cục bộ

```bash
npm test                                   # hàm tài chính, tìm tài liệu, chấm điểm, vòng gọi công cụ
firebase emulators:start --only auth,firestore,functions
```

Trong emulator có thể trỏ `GEMINI_BASE_URL` (file `.env.local`, không commit) tới một server giả để chạy không cần key.

## Thư viện bên thứ ba

firebase-functions, firebase-admin (Apache-2.0), cài qua npm. Phần còn lại (BM25, hàm tài chính, máy tính biểu thức, chấm điểm) tự viết.
