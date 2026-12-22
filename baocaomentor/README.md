# baocaomentor — khu riêng cho mentor

Địa chỉ trên web: `https://uehnest.id.vn/ef22f1y62zcs777r/` (đặt ở `functions/_middleware.js`). Mở thẳng `/baocaomentor/` trên web sẽ ra 404.

Middleware tự gắn mã phiên bản vào địa chỉ file JS (`v-<mã>/app.js`) theo nội dung file, nên sau khi cập nhật chỉ cần tải lại trang, không cần Ctrl + F5.
Để việc này chạy đúng: giữ nguyên dòng `<script type="module" src="./app.js">` trong `index.html` và luôn import bằng đường dẫn tương đối.

Chạy hoàn toàn trên trình duyệt + Firebase **gói Spark (miễn phí)**, không cần Cloud Functions.

| Phần | Làm gì | Cần AI? |
| --- | --- | --- |
| 1. Nạp file & sửa lỗi hiển thị | Đọc PDF/DOCX/TXT, sửa chữ phông cũ (TCVN3 `.VnTime`, VNI), ký hiệu phông Symbol, đổi công thức Word (Equation) sang LaTeX, giữ chỉ số trên/dưới, dựng lại bảng đúng cột. Tải bản sạch `.md` (LaTeX) hoặc `.txt` (chữ thường Σ, √, x²) để nạp vào NotebookLM, ChatGPT, Gemini… | Không. Chỉ bản scan/ảnh/MathType mới cần “Nhờ AI đọc lại”. |
| 2. Giải thích chuyên sâu | Kiểu notebook: thư viện nguồn **tự lấy từ kho có sẵn của UEHNEST** (ngân hàng đề của môn + kho tài liệu đã duyệt, xem `lib/library.js`), người dùng không phải tải gì lên → tìm đoạn liên quan → gửi AI kèm **prompt chuyên gia ẩn** (`lib/prompts.js`) theo nhu cầu (giải chi tiết / giải thích khái niệm / gợi ý / chấm bài). AI ghi nguồn [S1], mọi phép tính (NPV, IRR, PV, FV, PMT…) do code tính. Có so với AI thường và chấm Đúng/Sai. | Có — Gemini API key riêng của từng mentor. |
| 3. Nhật ký lỗi AI khác | Ghi lỗi của NotebookLM, ChatGPT, Astro AI, Uni Network…, kèm ảnh, xuất CSV. | Không. |

## Bật lưu chung cho cả nhóm

Mặc định nếu Firestore chưa cho phép, dữ liệu lưu trong trình duyệt (IndexedDB) của từng người.
Để dùng chung: Firebase Console → Firestore → Rules, dán đoạn trong `lib/store.js` (`RULES_SNIPPET`, trang cũng có nút “Cách bật lưu chung”) vào trong khối `match /databases/{database}/documents { … }`, xoá khối `mentorLab` cũ nếu có, bấm Publish. Không cần Blaze.

### Ai được vào

Trang (`isMentor()` trong `app.js`), dashboard và `RULES_SNIPPET` dùng chung một luật:

1. tài khoản admin chính `khaianhxuanai@khaidayyhub.com`, hoặc
2. tài khoản có custom claim `admin=true`, hoặc
3. tài khoản nội bộ `<id>@khaidayyhub.com` được cấp quyền `mod`/`admin`/`main_admin` ở dashboard (`tempAdmins/<id>`) và **còn hạn**. Bản ghi không có hạn coi như hết hạn.

- Email nội bộ không nhận được thư nên không đòi xác minh email. Đừng thêm `email_verified` vào rules, sẽ khoá luôn mentor.
- `tempAdmins` **phải chỉ admin chính ghi được**. Nếu rules cho tài khoản thường ghi vào đó thì ai cũng tự cấp quyền được.
- Rules chỉ mở `sources`, `chats`, `ailog`, `shots`; phần của `mentor-backend` (`kb`, `runs`, `usage`, `meta`) vẫn đóng với trình duyệt.
- Đổi luật thì sửa cả ba nơi.

## AI và API key

- Mỗi mentor dán Gemini API key của mình (Google AI Studio, miễn phí) ở “Cài đặt AI”. Key nằm trong `sessionStorage` (hoặc `localStorage` nếu tick “Ghi nhớ”), gửi thẳng tới Google qua header `x-goog-api-key`, không lưu lên Firestore.
- Nếu đã nhập key ở trang chính trong cùng tab thì trang dùng lại key đó.
- Repo đang công khai nên nội dung prompt trong `lib/prompts.js` ai cũng đọc được trên GitHub (trang không hiển thị nó).

## Chuyển sang server (chưa làm)

`mentor-backend/` là một server riêng, **không thay thẳng vào `gen` được**: nó không có lệnh "gọi Gemini hộ", mà nhận cả việc
(`transcribe`, `compare`…) rồi tự tìm tài liệu, gọi AI, chấm và lưu. Muốn dùng phải sửa trang để gọi các lệnh đó và chuyển dữ liệu:

| | Trang này (đang chạy) | `mentor-backend` |
| --- | --- | --- |
| Nguồn tài liệu | `mentorLab/root/sources`, cùng ngân hàng đề và kho của UEHNEST | `mentorLab/root/kb` (không đọc ngân hàng đề) |
| Lượt hỏi | `chats`, có hỏi nối tiếp và chọn nhu cầu | `runs`, mỗi câu độc lập |
| Nhật ký | `ailog` | `ailog` (cùng chỗ, khác cách lưu ảnh) |
| Ảnh nhật ký | `shots/<mã mục>_<số>`, trường `data` | `ailog/<mã mục>/shots/<số>`, trường `dataUrl` |
| Quyền | như mục "Ai được vào" | admin chính, claim `admin`, hoặc biến `MENTOR_EMAILS` (chưa đọc `tempAdmins`) |

Trước khi nối: gắn Firebase App Check vào trang và lên gói Blaze (xem `mentor-backend/README.md`).

## Kiểm thử

```bash
cd baocaomentor && npm test
```

Mã tự viết; thư viện ngoài chỉ tải từ CDN: KaTeX (MIT), pdf.js (Apache-2.0), JSZip (MIT), Firebase JS SDK (Apache-2.0).

## Thư viện nguồn lấy từ đâu

- **Ngân hàng đề** (`artifacts/{appId}/public/data/subjects/{môn}`): mỗi chương thành một nguồn gồm câu hỏi, phương án, đáp án đúng và giải thích. Được chọn sẵn.
- **Kho tài liệu** (`.../public/data/documents`, chỉ tài liệu `approved` đúng môn): kho chỉ lưu link (Drive/OneDrive…), nên AI chỉ thấy tên + mô tả. Mặc định không chọn; mentor có thể bấm “Gắn nội dung” để dán chữ đã sửa lỗi (từ phần 1) vào tài liệu đó.
- **Mentor bổ sung**: tuỳ chọn, cho tài liệu ngoài kho.
- Chọn môn ở đầu cột; mặc định Tài chính doanh nghiệp.
