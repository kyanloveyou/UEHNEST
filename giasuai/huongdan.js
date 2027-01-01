const hub = s => `#main-hub-section ${s}`;
const level = s => `#level-selection-section ${s}`;

export const TOURS = {
    hub: {
        section: 'main-hub-section',
        steps: [
            { title: 'Chào {ten}!', say: 'Mình là Học bá mũ xanh. Mình dẫn bạn đi một vòng quanh đây nhé, khoảng một phút thôi.', ok: 'Đi thôi' },
            { at: hub('button[onclick="window.openQuestCenter()"]'), title: 'KD Credit', say: 'Điểm thưởng học tập, không phải tiền. Bạn nhận credit khi điểm danh, làm nhiệm vụ và làm bài, rồi dùng để mở khóa tài liệu.' },
            { at: '#hub-va > button:nth-child(1)', title: 'Ôn thi', say: 'Nhập ngày thi, làm vài câu và chọn độ chắc. Mình tìm ra câu bạn chắc mà vẫn sai, rồi chia việc ôn cho từng ngày.' },
            { at: '#hub-va > button:nth-child(2)', title: 'Giảng lại cho linh vật', say: 'Ở đây mình mắc đúng lỗi của bạn. Bạn giảng cho mình hiểu là bạn tự vá được chỗ đó.' },
            { at: hub('button[onclick="window.openQuizDashboard()"]'), title: 'Khu Vực Huấn Luyện', say: 'Chọn môn, luyện câu hỏi theo từng chương và làm đề thi thử có đồng hồ.' },
            { at: hub('button[onclick="window.openDocumentArchive()"]'), title: 'Kho Tài Liệu', say: 'Tìm đề cương, slide, tóm tắt. Một số tài liệu cần KD Credit để mở.' },
            { at: hub('button[onclick="window.openScheduleDashboard()"]'), title: 'Lịch Trình', say: 'Ghi ngày thi và hạn nộp bài để không quên. AI có thể lên lịch học giúp bạn.' },
            { at: '[data-kdx-tile="checkin"]', title: 'Điểm danh', say: 'Mỗi ngày bấm một lần để nhận credit và giữ chuỗi ngày học.' },
            { at: '[data-kdx-tile="progress"]', title: 'Tiến độ ôn tập', say: 'Xem bạn đã sẵn sàng tới đâu và chương nào còn yếu.' },
            { at: '[data-kdx-tile="docs"]', title: 'Chia sẻ tài liệu', say: 'Gửi tài liệu của bạn lên kho. Được duyệt thì bạn nhận KD Credit.' },
            { at: '[data-kdx-tile="reviewer"]', title: 'Người bảo chứng', say: 'Học tốt một môn? Nộp đơn ở đây để giúp kiểm tra tài liệu môn đó.' },
            { at: '[data-kdx-tile="wrapped"]', title: 'Tổng kết của tôi', say: 'Xem lại thành tích ôn tập của bạn.' },
            { at: '[data-kdx-tile="privacy"]', title: 'Quyền riêng tư', say: 'Tải về hoặc xóa dữ liệu học tập của bạn.' },
            { at: 'button[aria-label="Tra cứu nhanh"]', title: 'Tra cứu nhanh', say: 'Gõ vài chữ để tìm câu hỏi trong ngân hàng đề, đang ở trang nào cũng dùng được.' },
            { at: '#theme-toggle-btn', title: 'Nền sáng, nền tối', say: 'Học buổi tối thì gạt sang nền tối cho đỡ mỏi mắt.' },
            { title: 'Hết Sảnh rồi!', say: 'Mình đứng nép ở góc dưới nhé. Cần gì cứ bấm vào mình để hỏi. Lần đầu bạn mở mục nào, mình sẽ ra chỉ tiếp.', ok: 'Bắt đầu học' },
        ],
    },
    dashboard: {
        section: 'dashboard-section',
        steps: [
            { at: '#dashboard-grid > div', title: 'Chọn môn ở đây', say: 'Mỗi thẻ là một môn. Bấm vào để xem các chương và đề thi thử.' },
            { at: '#dashboard-section button[onclick="window.openGlobalSearch()"]', title: 'Tra cứu câu hỏi', say: 'Nhớ mang máng một câu? Gõ vài chữ để tìm lại.' },
            { at: '#dashboard-section button[onclick="window.openAIConfigModal()"]', title: 'API Key AI', say: 'Gắn Gemini API key của bạn để dùng các phần có AI. UEHNEST không nhận được key này, nó chỉ nằm trên trình duyệt của bạn.' },
        ],
    },
    level: {
        section: 'level-selection-section',
        steps: [
            { at: level(`.lms-row[onclick*="'onthi'"]`), title: 'Ôn theo số ngày còn lại', say: 'Nên bắt đầu từ đây. Bạn sẽ biết điểm mù của mình và nhận việc ôn mỗi ngày.' },
            { at: level(`.lms-row[onclick*="'giang'"]`), title: 'Giảng lại', say: 'Giảng cho mình nghe chỗ bạn vừa hiểu ra. Giảng được là nhớ lâu.' },
            { at: level('.lms-row[onclick*="startMistakesRoom"]'), title: 'Ôn lại câu hay sai', say: 'Những câu bạn từng làm sai được gom về đây.' },
            { at: '#exam-block .lms-row', title: 'Thi thử', say: 'Đề bốc ngẫu nhiên, có đồng hồ. Bấm “Vào thi” là tính giờ luôn, nên chuẩn bị xong hãy bấm.' },
            { at: '#chapters-container', title: 'Luyện theo chương', say: 'Không tính giờ, làm xong câu nào có giải thích câu đó.' },
            { at: level('button[onclick="window.openSubjectForum()"]'), title: 'Thảo luận', say: 'Hỏi và trao đổi với các bạn học cùng môn.' },
        ],
    },
    docs: {
        section: 'document-section',
        steps: [
            { at: '#kdx-docs-root > div:first-child', title: 'Lọc tài liệu', say: 'Chọn môn, giảng viên hoặc gõ tên để tìm nhanh.' },
            { at: '#kdx-docs-list', title: 'Danh sách tài liệu', say: 'Nhãn “Đã xác thực” là có người kiểm tra. Ổ khóa nghĩa là cần KD Credit để mở. Thấy tài liệu sai thì báo ngay trên thẻ.' },
            { at: '#kdx-docs-root [data-kdx-act="share"]', title: 'Chia sẻ', say: 'Đăng liên kết tài liệu của bạn. Được duyệt thì bạn nhận KD Credit.' },
        ],
    },
    schedule: {
        section: 'schedule-section',
        steps: [
            { at: '#schedule-section button[onclick="window.openAddScheduleModal()"]', title: 'Thêm sự kiện', say: 'Ghi ngày thi, hạn nộp bài hoặc buổi học.' },
            { at: '#schedule-section button[onclick="window.openAIScheduleModal()"]', title: 'AI lên lịch', say: 'Kể bạn cần ôn gì, AI xếp lịch giúp. Phần này cần gắn API key.' },
            { at: '#schedule-list', title: 'Lịch của bạn', say: 'Sự kiện hiện ở đây. Xong việc nào thì đánh dấu việc đó.' },
        ],
    },
    onthi: {
        section: 'onthi-section',
        steps: [
            { at: '#onthi-root label:has([data-x="subject"])', title: 'Chọn môn', say: 'Mình chỉ lấy câu hỏi của môn bạn chọn.' },
            { at: '#onthi-root label:has([data-x="exam"])', title: 'Ngày thi', say: 'Mình dựa vào số ngày còn lại để chia việc. Chưa biết ngày chính xác thì chọn ngày gần đúng, sau này đổi được.' },
            { at: '#onthi-root label:has([data-x="min"])', title: 'Thời gian rảnh', say: 'Chọn mức bạn làm được thật. Ít mà đều vẫn hơn.' },
            { at: '#onthi-root [data-x="ok"]', title: 'Bắt đầu thôi', say: 'Ở mỗi câu, bạn chọn thêm Chắc, Hơi ngờ hoặc Đoán. Cứ chọn thật lòng, nhờ vậy mình mới tìm ra điểm mù.', ok: 'Mình hiểu rồi' },
        ],
    },
    giang: {
        section: 'onthi-section',
        steps: [
            { at: '#onthi-root .pet', title: 'Mình ở đây nè', say: 'Trong phần này mình đóng vai bạn cùng lớp đang hiểu nhầm. Bạn giải thích cho mình nhé.' },
            { at: '#onthi-root label:has([data-x="ch"])', title: 'Chọn chương', say: 'Chọn chương bạn muốn giảng lại.' },
            { at: '#onthi-root [data-x="ai"]', title: 'Giảng có AI', say: 'Mình hỏi lại theo lời bạn giảng. Cần gắn API key.' },
            { at: '#onthi-root [data-x="self"]', title: 'Không dùng AI', say: 'Bạn tự giảng rồi tự so với lời giải, không cần API key.' },
        ],
    },
};

export const FAQ = [
    { q: 'KD Credit là gì?', has: ['kd credit', 'credit', 'điểm thưởng', 'diem thuong'], a: 'KD Credit là điểm thưởng học tập, không phải tiền.\n\n- **Kiếm:** điểm danh mỗi ngày, làm nhiệm vụ, làm bài, chia sẻ tài liệu được duyệt.\n- **Dùng:** mở khóa một số tài liệu trong Kho Tài Liệu.\n\nBấm vào ô KD ở Sảnh để xem nhiệm vụ.' },
    { q: 'Bắt đầu ôn từ đâu?', has: ['bắt đầu', 'bat dau', 'ôn từ đâu', 'on tu dau'], a: 'Ở Sảnh, bấm **Ôn thi**:\n\n1. Chọn môn, ngày thi và số phút rảnh mỗi ngày.\n2. Làm phần chẩn đoán, nhớ chọn độ chắc ở từng câu.\n3. Xem điểm mù, tức là câu bạn chắc mà vẫn sai, rồi làm gói ôn mỗi ngày.' },
    { q: 'Dùng lịch thế nào?', has: ['lịch trình', 'lich trinh', 'dùng lịch', 'dung lich', 'lên lịch', 'len lich', 'thêm sự kiện'], a: 'Ở Sảnh, mở **Lịch Trình**:\n\n- **Thêm sự kiện:** ghi ngày thi, hạn nộp bài, buổi học.\n- **AI Lên Lịch:** kể bạn cần ôn gì, AI xếp lịch giúp. Phần này cần API key.' },
    { q: 'Kho tài liệu có gì?', has: ['kho tài liệu', 'kho tai lieu', 'thư viện', 'thu vien'], a: 'Kho Tài Liệu có đề cương, slide, tóm tắt do mọi người chia sẻ.\n\n- Lọc theo môn hoặc giảng viên.\n- Nhãn **Đã xác thực** là có người kiểm tra.\n- Tài liệu có ổ khóa cần KD Credit để mở.' },
    { q: 'Gắn API key ở đâu?', has: ['api key', 'apikey', 'gemini', 'gắn key', 'gan key'], a: 'Vào **Khu Vực Huấn Luyện**, bấm **API Key AI** rồi dán Gemini API key của bạn. Key chỉ nằm trên trình duyệt này, UEHNEST không nhận được. Đặt thêm mật khẩu cho key thì lần sau khỏi dán lại.' },
];

export const SUGGEST_AFTER = 2;
const NEW_WITHIN = 30 * 60000;

export function isNewAccount(metadata) {
    const made = Date.parse(metadata?.creationTime), signed = Date.parse(metadata?.lastSignInTime);
    return Number.isFinite(made) && Number.isFinite(signed) && signed - made < NEW_WITHIN;
}

export function mergeState(...states) {
    const real = states.filter(s => s && typeof s === 'object');
    if (!real.length) return null;
    return { on: real.every(s => s.on !== false), seen: [...new Set(real.flatMap(s => Array.isArray(s.seen) ? s.seen : []))].filter(k => Object.hasOwn(TOURS, k)) };
}

export const shouldTour = (state, name) => !!state?.on && Object.hasOwn(TOURS, name) && !state.seen.includes(name);

export function faqFor(question) {
    const text = ` ${String(question || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
    return FAQ.find(f => f.has.some(k => text.includes(` ${k} `))) || null;
}
