'use strict';
/*
 * UEHNEST — backend cho trang nội bộ /baocaomentor.
 * Một hàm callable duy nhất `mentor_api`, mọi hành động đều kiểm quyền admin ở server.
 * Dữ liệu nằm trong mentorLab/root/{kb,ailog,runs,usage}; trình duyệt không đọc/ghi thẳng.
 */
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret, defineString, defineInt } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue, FieldPath } = require('firebase-admin/firestore');

const { createGen, LlmError } = require('./src/gemini');
const { buildIndex } = require('./src/retrieval');
const { gradeAnswer, finalAnswer } = require('./src/grade');
const { fileProblem } = require('./src/validate');
const { runGeneral, runGrounded, runTranscribe } = require('./src/pipelines');

initializeApp();
const db = getFirestore();

const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
const GEMINI_MODEL = defineString('GEMINI_MODEL', { default: 'gemini-3.5-flash-lite' });
// Dùng khi model chính quá tải hoặc đã đóng, thử lần lượt từ trái sang.
const GEMINI_FALLBACK_MODELS = defineString('GEMINI_FALLBACK_MODELS', { default: 'gemini-3.1-flash-lite,gemini-3.6-flash,gemini-3.8-flash' });
const GEMINI_BASE_URL = defineString('GEMINI_BASE_URL', { default: 'https://generativelanguage.googleapis.com' });
const MENTOR_EMAILS = defineString('MENTOR_EMAILS', { default: '' });
// Tính theo số lần gọi Gemini thật: một lượt so sánh thường tốn 3–6 lần.
const MENTOR_DAILY_LIMIT = defineInt('MENTOR_DAILY_LIMIT', { default: 300 });
const MENTOR_GLOBAL_DAILY_LIMIT = defineInt('MENTOR_GLOBAL_DAILY_LIMIT', { default: 1000 });
const MENTOR_PER_MINUTE = defineInt('MENTOR_PER_MINUTE', { default: 10 });

const IN_EMULATOR = process.env.FUNCTIONS_EMULATOR === 'true';
const ORIGINS = ['https://uehnest.id.vn', ...(IN_EMULATOR ? [/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/] : [])];
// App Check mặc định bật. Chỉ tắt (MENTOR_APP_CHECK=off trong .env) khi trang web chưa gắn App Check.
const APP_CHECK = !IN_EMULATOR && process.env.MENTOR_APP_CHECK !== 'off';

const TIMEOUT_S = 300;
const AI_BUDGET_MS = 240e3; // hạn chung cho mọi lần gọi AI trong một yêu cầu, chừa thời gian lưu kết quả

const INTERNAL_DOMAIN = '@khaidayyhub.com';
const MAIN_ADMIN_EMAIL = defineString('MAIN_ADMIN_EMAIL', { default: 'khaianhxuanai' + INTERNAL_DOMAIN });
const SUBJECT = { id: 'tcdn', name: 'Tài chính doanh nghiệp' };

const root = db.collection('mentorLab').doc('root');
const col = name => root.collection(name);

/* ---------- quyền ---------- */
function requireMentor(auth) {
    if (!auth) throw new HttpsError('unauthenticated', 'Cần đăng nhập');
    const email = String(auth.token.email || '').toLowerCase();
    const list = MENTOR_EMAILS.value().split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    // Tài khoản tạo trên web có email nội bộ dạng <id>@khaidayyhub.com, không nhận được thư nên không thể xác minh.
    // Email thật (Gmail...) thì phải xác minh, để người khác không đăng ký trước bằng email có trong danh sách.
    const trusted = auth.token.email_verified === true || email.endsWith(INTERNAL_DOMAIN);
    const listed = !!email && email === MAIN_ADMIN_EMAIL.value().trim().toLowerCase() || (!!email && list.includes(email));
    if (listed && !trusted && auth.token.admin !== true) throw new HttpsError('permission-denied', 'Email này chưa được xác minh');
    const ok = auth.token.admin === true || listed;
    if (!ok) throw new HttpsError('permission-denied', 'Trang này chỉ dành cho tài khoản admin');
    return { uid: auth.uid, email };
}

/*
 * Giữ chỗ trước `units` lượt AI, trả về hàm chỉnh lại theo số lần gọi thật (lỗi thì hoàn, gọi nhiều thì tính thêm).
 * Ba giới hạn: mỗi tài khoản/ngày, cả nhóm/ngày, và số yêu cầu mỗi phút của một tài khoản.
 */
async function reserveUsage(uid, units) {
    const now = Date.now();
    const day = new Date(now + 7 * 3600e3).toISOString().slice(0, 10);
    const mine = col('usage').doc(`${uid}_${day}`), all = col('usage').doc(`_all_${day}`);
    const limit = MENTOR_DAILY_LIMIT.value(), minute = Math.floor(now / 60e3);
    await db.runTransaction(async tx => {
        const [m, a] = (await Promise.all([tx.get(mine), tx.get(all)])).map(s => (s.exists ? s.data() : {}));
        const burst = m.minute === minute ? m.minuteCount || 0 : 0;
        if (burst >= MENTOR_PER_MINUTE.value()) throw new HttpsError('resource-exhausted', 'Bạn gửi quá nhanh, hãy chờ một phút rồi thử lại');
        if ((m.count || 0) + units > limit) throw new HttpsError('resource-exhausted', `Đã dùng hết ${limit} lượt AI hôm nay`);
        if ((a.count || 0) + units > MENTOR_GLOBAL_DAILY_LIMIT.value()) throw new HttpsError('resource-exhausted', 'Cả nhóm đã dùng hết lượt AI hôm nay');
        const updatedAt = FieldValue.serverTimestamp();
        tx.set(mine, { uid, day, count: (m.count || 0) + units, minute, minuteCount: burst + 1, updatedAt }, { merge: true });
        tx.set(all, { day, count: (a.count || 0) + units, updatedAt }, { merge: true });
    });
    return async actual => {
        if (actual === units) return;
        try {
            const batch = db.batch(), count = FieldValue.increment(actual - units);
            batch.set(mine, { count }, { merge: true });
            batch.set(all, { count }, { merge: true });
            await batch.commit();
        } catch (e) { console.error('Không chỉnh được số lượt AI', e.message); } // đã có câu trả lời thì vẫn trả về
    };
}

/* ---------- kiểm tra đầu vào ---------- */
function str(v, name, max, { required = false } = {}) {
    if (v === undefined || v === null) v = '';
    if (typeof v !== 'string') throw new HttpsError('invalid-argument', `${name} phải là chuỗi`);
    const s = v.trim();
    if (required && !s) throw new HttpsError('invalid-argument', `Thiếu ${name}`);
    if (s.length > max) throw new HttpsError('invalid-argument', `${name} dài quá ${max} ký tự`);
    return s;
}
function strList(v, name, maxItems, maxLen) {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.length > maxItems) throw new HttpsError('invalid-argument', `${name} không hợp lệ`);
    return v.map((x, i) => str(x, `${name}[${i}]`, maxLen)).filter(Boolean);
}
function docId(v) {
    const s = str(v, 'id', 64, { required: true });
    if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new HttpsError('invalid-argument', 'id không hợp lệ');
    return s;
}
const ts = v => (v && typeof v.toMillis === 'function' ? v.toMillis() : null);

/* ---------- Gemini ---------- */
function makeGen() {
    const apiKey = GEMINI_API_KEY.value();
    if (!apiKey) throw new HttpsError('failed-precondition', 'Chưa cấu hình GEMINI_API_KEY trên server');
    const baseUrl = GEMINI_BASE_URL.value();
    if (!IN_EMULATOR && !/^https:\/\//i.test(baseUrl)) throw new HttpsError('failed-precondition', 'GEMINI_BASE_URL phải bắt đầu bằng https://');
    return ({ deadline, timeoutMs }) => createGen({
        apiKey, baseUrl, deadline, timeoutMs,
        models: [GEMINI_MODEL.value(), ...GEMINI_FALLBACK_MODELS.value().split(',')],
    });
}
/* Chạy fn với `n` hàm gọi AI độc lập, dùng chung một hạn thời gian; số lượt được tính theo số lần gọi thật. */
async function withAi(user, n, fn, { timeoutMs = 60e3 } = {}) {
    const make = makeGen(); // thiếu key thì báo ngay, chưa trừ lượt
    const deadline = Date.now() + AI_BUDGET_MS;
    const settle = await reserveUsage(user.uid, n);
    const gens = Array.from({ length: n }, () => make({ deadline, timeoutMs }));
    try { return await fn(...gens); } finally { await settle(gens.reduce((s, g) => s + g.state.calls, 0)); }
}
function llmFail(e) {
    if (e instanceof HttpsError) return e;
    if (e instanceof LlmError) {
        if (e.detail) console.warn('Gemini', e.status, e.detail); // nguyên văn lỗi chỉ nằm trong log, không gửi về trình duyệt
        return new HttpsError(e.status === 429 ? 'resource-exhausted' : e.status === 504 ? 'deadline-exceeded' : 'unavailable', e.message);
    }
    console.error(e);
    return new HttpsError('internal', 'Lỗi server');
}

/*
 * ---------- kho tài liệu đã kiểm ----------
 * Chỉ mục giữ trong RAM của từng instance. Mỗi lần thêm/sửa/xoá tài liệu, số `rev` trong meta/kb tăng (cùng một batch),
 * nên instance nào cũng biết chỉ mục của mình đã cũ. Nạp từng phần và dừng ở KB_MAX_CHARS để không tràn RAM.
 */
const KB_MAX_CHARS = 8e6, KB_PAGE = 20;
const kbMeta = () => col('meta').doc('kb');
const bumpKb = batch => batch.set(kbMeta(), { rev: FieldValue.increment(1) }, { merge: true });
let indexCache = null; // { rev, promise }
async function getIndex() {
    const rev = (await kbMeta().get()).data()?.rev || 0;
    if (indexCache?.rev === rev) return indexCache.promise;
    const entry = { rev, promise: loadIndex() };
    indexCache = entry;
    entry.promise.catch(() => { if (indexCache === entry) indexCache = null; });
    return entry.promise;
}
async function loadIndex() {
    const docs = [];
    let chars = 0, last = null;
    for (;;) {
        let q = col('kb').where('verified', '==', true).where('subject', '==', SUBJECT.id).orderBy(FieldPath.documentId()).select('title', 'source', 'content').limit(KB_PAGE);
        if (last) q = q.startAfter(last);
        const snap = await q.get();
        for (const d of snap.docs) {
            const x = d.data();
            if (chars + (x.content || '').length > KB_MAX_CHARS) {
                console.warn(`Kho tài liệu quá lớn: chỉ tìm trong ${docs.length} tài liệu đầu`);
                return { index: buildIndex(docs), count: docs.length, truncated: true };
            }
            chars += (x.content || '').length;
            docs.push({ id: d.id, ...x });
        }
        if (snap.docs.length < KB_PAGE) return { index: buildIndex(docs), count: docs.length, truncated: false };
        last = snap.docs[snap.docs.length - 1].id;
    }
}

/* Đọc danh sách theo trang, mới nhất trước. Trang sau: gửi lại cursor = nextCursor. fields: chỉ đọc các cột này. */
async function listPage(name, { orderBy, size, cursor, fields }) {
    let q = col(name).orderBy(orderBy, 'desc').limit(size);
    if (fields) q = q.select(...fields);
    if (cursor) {
        const from = await col(name).doc(docId(cursor)).get();
        if (!from.exists) throw new HttpsError('failed-precondition', 'Danh sách vừa thay đổi, hãy tải lại từ đầu');
        q = q.startAfter(from);
    }
    const { docs } = await q.get();
    return { docs, nextCursor: docs.length === size ? docs[size - 1].id : null };
}

/* ---------- các hành động ---------- */
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const AI_TOOLS = ['NotebookLM', 'ChatGPT', 'Gemini', 'Claude', 'Copilot', 'Perplexity', 'Khác'];
const ERROR_TYPES = ['Sai công thức', 'Tính toán sai', 'Bịa nguồn / ảo giác', 'Đọc sai file / OCR', 'Sai ký hiệu toán', 'Trả lời ngoài tài liệu', 'Thiếu bước giải', 'Khác'];
const SEVERITY = ['Nhẹ', 'Vừa', 'Nặng'];

const actions = {
    async whoami({ user }) {
        const { count, truncated } = await getIndex();
        return { email: user.email, subject: SUBJECT, model: GEMINI_MODEL.value(), kbVerified: count, kbTruncated: truncated, aiTools: AI_TOOLS, errorTypes: ERROR_TYPES, severity: SEVERITY };
    },

    async transcribe({ user, data }) {
        const fileName = str(data.fileName, 'fileName', 200);
        const docxXml = data.docxXml ? str(data.docxXml, 'docxXml', 400000) : '';
        let mimeType = '', dataBase64 = '';
        if (!docxXml) {
            mimeType = str(data.mimeType, 'mimeType', 60, { required: true });
            dataBase64 = str(data.dataBase64, 'File', 30 * 1024 * 1024, { required: true });
            const problem = fileProblem(mimeType, dataBase64, MAX_FILE_BYTES);
            if (problem) throw new HttpsError('invalid-argument', problem);
        }
        // Chép cả file là một lần gọi dài: cho phép dùng gần hết hạn chung.
        const out = await withAi(user, 1, gen => runTranscribe({ gen, mimeType, dataBase64, docxXml }), { timeoutMs: 200e3 });
        return { fileName, ...out };
    },

    async compare({ user, data }) {
        const question = str(data.question, 'Câu hỏi', 6000, { required: true });
        const expected = str(data.expected, 'Đáp án chuẩn', 1000);
        const tol = Number(data.tolPct);
        const tolPct = Number.isFinite(tol) && tol >= 0 && tol <= 20 ? tol : 1;
        const { index, truncated: kbTruncated } = await getIndex();
        const [A, B] = await withAi(user, 2, async (genA, genB) => {
            const [a, b] = await Promise.allSettled([
                runGeneral({ gen: genA, question }),
                runGrounded({ gen: genB, question, index, subjectName: SUBJECT.name }),
            ]);
            // Ghi model thật đã trả lời: khi phải dùng model dự phòng, hai cột có thể khác model.
            const pack = (r, gen) => ({ ...(r.status === 'fulfilled' ? r.value : { error: llmFail(r.reason).message, answer: '' }), model: gen.state.model });
            return [pack(a, genA), pack(b, genB)];
        });
        B.kbTruncated = kbTruncated;
        A.grade = A.error ? { verdict: 'khong_ro', reason: 'Lỗi khi gọi AI' } : gradeAnswer(A.answer, expected, tolPct);
        B.grade = B.error ? { verdict: 'khong_ro', reason: 'Lỗi khi gọi AI' } : gradeAnswer(B.answer, expected, tolPct);
        const ref = col('runs').doc();
        await ref.set({
            question, expected, tolPct, model: GEMINI_MODEL.value(), subject: SUBJECT.id,
            a: { answer: A.answer.slice(0, 20000), model: A.model, truncated: !!A.truncated, error: A.error || null, verdict: A.grade.verdict, reason: A.grade.reason || '' },
            b: {
                answer: (B.answer || '').slice(0, 20000), model: B.model, truncated: !!B.truncated, error: B.error || null, verdict: B.grade.verdict, reason: B.grade.reason || '',
                sources: (B.sources || []).map(s => ({ tag: s.tag, title: s.title, source: s.source || '' })),
                toolCalls: (B.toolCalls || []).length, suspiciousNumbers: B.suspiciousNumbers || [],
            },
            createdBy: user.email, createdAt: FieldValue.serverTimestamp(),
        });
        return { id: ref.id, a: A, b: B };
    },

    async 'runs.list'({ data }) {
        const { docs, nextCursor } = await listPage('runs', { orderBy: 'createdAt', size: 200, cursor: data.cursor });
        return {
            nextCursor,
            items: docs.map(d => {
                const x = d.data();
                return {
                    id: d.id, question: x.question, expected: x.expected, model: x.model, createdBy: x.createdBy, createdAt: ts(x.createdAt),
                    a: { verdict: x.a?.verdict, reason: x.a?.reason, final: tail(x.a?.answer), manual: !!x.a?.manual },
                    b: { verdict: x.b?.verdict, reason: x.b?.reason, final: tail(x.b?.answer), manual: !!x.b?.manual, sources: x.b?.sources || [], suspiciousNumbers: x.b?.suspiciousNumbers || [] },
                };
            }),
        };
    },

    async 'runs.grade'({ user, data }) {
        const id = docId(data.id);
        const column = data.column === 'a' || data.column === 'b' ? data.column : null;
        if (!column || !['dung', 'sai', 'khong_ro'].includes(data.verdict)) throw new HttpsError('invalid-argument', 'Tham số không hợp lệ');
        const ref = col('runs').doc(id);
        if (!(await ref.get()).exists) throw new HttpsError('not-found', 'Không thấy lượt so sánh');
        await ref.update({ [`${column}.verdict`]: data.verdict, [`${column}.manual`]: true, [`${column}.reason`]: `Chấm tay bởi ${user.email}` });
        return { ok: true };
    },

    /* Không đọc cột content (tới 900 KB mỗi tài liệu). */
    async 'kb.list'({ data }) {
        const { docs, nextCursor } = await listPage('kb', { orderBy: 'updatedAt', size: 100, cursor: data.cursor, fields: ['title', 'source', 'verified', 'chars', 'updatedBy', 'updatedAt'] });
        return {
            // chars là null với tài liệu lưu từ trước khi có cột này; lưu lại là có.
            items: docs.map(d => { const x = d.data(); return { id: d.id, title: x.title, source: x.source, verified: !!x.verified, chars: x.chars ?? null, updatedBy: x.updatedBy, updatedAt: ts(x.updatedAt) }; }),
            nextCursor,
        };
    },

    async 'kb.get'({ data }) {
        const snap = await col('kb').doc(docId(data.id)).get();
        if (!snap.exists) throw new HttpsError('not-found', 'Không thấy tài liệu');
        const x = snap.data();
        return { id: snap.id, title: x.title, source: x.source, content: x.content, verified: !!x.verified };
    },

    async 'kb.save'({ user, data }) {
        // Firestore tính theo byte UTF-8 (tối đa 1.048.576 mỗi document), chữ Việt có dấu chiếm 2–3 byte.
        if (Buffer.byteLength(String(data.content ?? ''), 'utf8') > 900000) throw new HttpsError('invalid-argument', 'Nội dung quá dài (tối đa 900 KB). Hãy tách theo chương.');
        const doc = {
            title: str(data.title, 'Tiêu đề', 200, { required: true }),
            source: str(data.source, 'Nguồn', 300, { required: true }),
            content: str(data.content, 'Nội dung', 900000, { required: true }),
            verified: data.verified === true,
            subject: SUBJECT.id,
            updatedBy: user.email,
            updatedAt: FieldValue.serverTimestamp(),
        };
        doc.chars = doc.content.length;
        const ref = data.id ? col('kb').doc(docId(data.id)) : col('kb').doc();
        if (data.id && !(await ref.get()).exists) throw new HttpsError('not-found', 'Tài liệu này đã bị xoá, hãy lưu thành tài liệu mới');
        const batch = db.batch();
        batch.set(ref, doc, { merge: true });
        bumpKb(batch);
        await batch.commit();
        return { id: ref.id };
    },

    async 'kb.delete'({ data }) {
        const batch = db.batch();
        batch.delete(col('kb').doc(docId(data.id)));
        bumpKb(batch);
        await batch.commit();
        return { ok: true };
    },

    async 'ailog.add'({ user, data }) {
        const tool = str(data.tool, 'Công cụ', 40, { required: true });
        if (!AI_TOOLS.includes(tool)) throw new HttpsError('invalid-argument', 'Công cụ không hợp lệ');
        const errorTypes = [...new Set(strList(data.errorTypes, 'Loại lỗi', ERROR_TYPES.length, 60))];
        if (!errorTypes.length || errorTypes.some(t => !ERROR_TYPES.includes(t))) throw new HttpsError('invalid-argument', 'Chọn ít nhất một loại lỗi hợp lệ');
        const severity = str(data.severity, 'Mức độ', 20) || 'Vừa';
        if (!SEVERITY.includes(severity)) throw new HttpsError('invalid-argument', 'Mức độ không hợp lệ');
        const shots = Array.isArray(data.screenshots) ? data.screenshots : [];
        if (shots.length > 3) throw new HttpsError('invalid-argument', 'Tối đa 3 ảnh');
        shots.forEach(s => {
            if (typeof s !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) || s.length > 900000) {
                throw new HttpsError('invalid-argument', 'Ảnh chụp không hợp lệ hoặc quá lớn (tối đa ~650KB mỗi ảnh sau nén)');
            }
        });
        const ref = col('ailog').doc();
        const batch = db.batch();
        batch.set(ref, {
            tool,
            toolOther: str(data.toolOther, 'Tên công cụ khác', 80),
            modelVersion: str(data.modelVersion, 'Phiên bản', 80),
            files: strList(data.files, 'File đã up', 20, 200),
            prompt: str(data.prompt, 'Câu hỏi', 6000),
            aiOutput: str(data.aiOutput, 'Kết quả AI', 20000),
            expected: str(data.expected, 'Đáp án đúng', 6000),
            errorTypes, severity,
            note: str(data.note, 'Ghi chú', 4000),
            shotCount: shots.length,
            createdBy: user.email, createdAt: FieldValue.serverTimestamp(),
        });
        shots.forEach((s, i) => batch.set(ref.collection('shots').doc(String(i)), { dataUrl: s }));
        await batch.commit();
        return { id: ref.id };
    },

    async 'ailog.list'({ data }) {
        const { docs, nextCursor } = await listPage('ailog', { orderBy: 'createdAt', size: 200, cursor: data.cursor });
        return { nextCursor, items: docs.map(d => { const x = d.data(); return { id: d.id, ...x, createdAt: ts(x.createdAt) }; }) };
    },

    async 'ailog.shots'({ data }) {
        const snap = await col('ailog').doc(docId(data.id)).collection('shots').get();
        return { shots: snap.docs.sort((a, b) => Number(a.id) - Number(b.id)).map(d => d.data().dataUrl) };
    },

    async 'ailog.delete'({ data }) {
        const ref = col('ailog').doc(docId(data.id));
        const shots = await ref.collection('shots').get();
        const batch = db.batch();
        shots.docs.forEach(d => batch.delete(d.ref));
        batch.delete(ref);
        await batch.commit();
        return { ok: true };
    },
};

function tail(answer) {
    const f = finalAnswer(answer);
    return f.explicit ? f.text.slice(0, 300) : '';
}

exports.mentor_api = onCall(
    {
        region: 'asia-southeast1', secrets: [GEMINI_API_KEY], timeoutSeconds: TIMEOUT_S,
        // Mỗi yêu cầu có thể mang file 10 MB: ít yêu cầu cùng lúc trên một instance để không tràn RAM.
        memory: '1GiB', concurrency: 4, maxInstances: 3,
        cors: ORIGINS, enforceAppCheck: APP_CHECK,
    },
    async request => {
        const user = requireMentor(request.auth);
        const data = request.data && typeof request.data === 'object' ? request.data : {};
        const fn = Object.prototype.hasOwnProperty.call(actions, data.action) ? actions[data.action] : null;
        if (!fn) throw new HttpsError('invalid-argument', 'Hành động không hợp lệ');
        try {
            return await fn({ user, data });
        } catch (e) {
            throw llmFail(e);
        }
    },
);
