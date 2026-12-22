'use strict';
/*
 * UEHNEST — backend cho trang nội bộ /baocaomentor.
 * Một hàm callable duy nhất `mentor_api`, mọi hành động đều kiểm quyền admin ở server.
 * Dữ liệu nằm trong mentorLab/root/{kb,ailog,runs,usage}; trình duyệt không đọc/ghi thẳng.
 */
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret, defineString, defineInt } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const { generate, LlmError } = require('./src/gemini');
const { buildIndex } = require('./src/retrieval');
const { gradeAnswer } = require('./src/grade');
const { runGeneral, runGrounded, runTranscribe } = require('./src/pipelines');

initializeApp();
const db = getFirestore();

const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
const GEMINI_MODEL = defineString('GEMINI_MODEL', { default: 'gemini-3.5-flash-lite' });
const GEMINI_BASE_URL = defineString('GEMINI_BASE_URL', { default: 'https://generativelanguage.googleapis.com' });
const MENTOR_EMAILS = defineString('MENTOR_EMAILS', { default: '' });
const MENTOR_DAILY_LIMIT = defineInt('MENTOR_DAILY_LIMIT', { default: 300 });

const MAIN_ADMIN_EMAIL = 'khaianhxuanai@khaidayyhub.com';
const SUBJECT = { id: 'tcdn', name: 'Tài chính doanh nghiệp' };

const root = db.collection('mentorLab').doc('root');
const col = name => root.collection(name);

/* ---------- quyền ---------- */
function requireMentor(auth) {
    if (!auth) throw new HttpsError('unauthenticated', 'Cần đăng nhập');
    const email = String(auth.token.email || '').toLowerCase();
    const list = MENTOR_EMAILS.value().split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    const ok = auth.token.admin === true || email === MAIN_ADMIN_EMAIL || (email && list.includes(email));
    if (!ok) throw new HttpsError('permission-denied', 'Trang này chỉ dành cho tài khoản admin');
    return { uid: auth.uid, email };
}

async function chargeUsage(uid, units = 1) {
    const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const ref = col('usage').doc(`${uid}_${day}`);
    const limit = MENTOR_DAILY_LIMIT.value();
    await db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        const used = snap.exists ? snap.data().count || 0 : 0;
        if (used + units > limit) throw new HttpsError('resource-exhausted', `Đã dùng hết ${limit} lượt AI hôm nay`);
        tx.set(ref, { uid, day, count: used + units, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    });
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
    return body => generate({ apiKey, model: GEMINI_MODEL.value(), baseUrl: GEMINI_BASE_URL.value(), body });
}
function llmFail(e) {
    if (e instanceof HttpsError) return e;
    if (e instanceof LlmError) return new HttpsError(e.status === 429 ? 'resource-exhausted' : 'unavailable', `Gemini: ${e.message}`);
    console.error(e);
    return new HttpsError('internal', 'Lỗi server');
}

/* ---------- kho tài liệu đã kiểm (cache ngắn để đỡ đọc lại) ---------- */
let indexCache = { at: 0, index: null, count: 0 };
function invalidateIndex() { indexCache = { at: 0, index: null, count: 0 }; }
async function getIndex() {
    if (indexCache.index && Date.now() - indexCache.at < 60e3) return indexCache;
    const snap = await col('kb').where('verified', '==', true).get();
    const docs = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(d => d.subject === SUBJECT.id);
    indexCache = { at: Date.now(), index: buildIndex(docs), count: docs.length };
    return indexCache;
}

/* ---------- các hành động ---------- */
const MIME_OK = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const AI_TOOLS = ['NotebookLM', 'ChatGPT', 'Gemini', 'Claude', 'Copilot', 'Perplexity', 'Khác'];
const ERROR_TYPES = ['Sai công thức', 'Tính toán sai', 'Bịa nguồn / ảo giác', 'Đọc sai file / OCR', 'Sai ký hiệu toán', 'Trả lời ngoài tài liệu', 'Thiếu bước giải', 'Khác'];
const SEVERITY = ['Nhẹ', 'Vừa', 'Nặng'];

const actions = {
    async whoami({ user }) {
        const { count } = await getIndex();
        return { email: user.email, subject: SUBJECT, model: GEMINI_MODEL.value(), kbVerified: count, aiTools: AI_TOOLS, errorTypes: ERROR_TYPES, severity: SEVERITY };
    },

    async transcribe({ user, data }) {
        const fileName = str(data.fileName, 'fileName', 200);
        const docxXml = data.docxXml ? str(data.docxXml, 'docxXml', 400000) : '';
        let mimeType = '', dataBase64 = '';
        if (!docxXml) {
            mimeType = str(data.mimeType, 'mimeType', 60, { required: true });
            if (!MIME_OK.has(mimeType)) throw new HttpsError('invalid-argument', 'Chỉ nhận PDF, PNG, JPEG, WEBP hoặc DOCX');
            dataBase64 = str(data.dataBase64, 'dataBase64', 14 * 1024 * 1024, { required: true });
            if (!/^[A-Za-z0-9+/=]+$/.test(dataBase64)) throw new HttpsError('invalid-argument', 'Dữ liệu file không hợp lệ');
        }
        await chargeUsage(user.uid, 1);
        try {
            const out = await runTranscribe({ gen: makeGen(), mimeType, dataBase64, docxXml });
            return { fileName, ...out };
        } catch (e) { throw llmFail(e); }
    },

    async compare({ user, data }) {
        const question = str(data.question, 'Câu hỏi', 6000, { required: true });
        const expected = str(data.expected, 'Đáp án chuẩn', 1000);
        const tol = Number(data.tolPct);
        const tolPct = Number.isFinite(tol) && tol >= 0 && tol <= 20 ? tol : 1;
        await chargeUsage(user.uid, 2);
        const gen = makeGen();
        const { index } = await getIndex();
        const [a, b] = await Promise.allSettled([
            runGeneral({ gen, question }),
            runGrounded({ gen, question, index, subjectName: SUBJECT.name }),
        ]);
        const pack = r => (r.status === 'fulfilled' ? r.value : { error: llmFail(r.reason).message, answer: '' });
        const A = pack(a), B = pack(b);
        A.grade = A.error ? { verdict: 'khong_ro', reason: 'Lỗi khi gọi AI' } : gradeAnswer(A.answer, expected, tolPct);
        B.grade = B.error ? { verdict: 'khong_ro', reason: 'Lỗi khi gọi AI' } : gradeAnswer(B.answer, expected, tolPct);
        const ref = col('runs').doc();
        await ref.set({
            question, expected, tolPct, model: GEMINI_MODEL.value(), subject: SUBJECT.id,
            a: { answer: A.answer.slice(0, 20000), error: A.error || null, verdict: A.grade.verdict, reason: A.grade.reason || '' },
            b: {
                answer: (B.answer || '').slice(0, 20000), error: B.error || null, verdict: B.grade.verdict, reason: B.grade.reason || '',
                sources: (B.sources || []).map(s => ({ tag: s.tag, title: s.title, source: s.source || '' })),
                toolCalls: (B.toolCalls || []).length, suspiciousNumbers: B.suspiciousNumbers || [],
            },
            createdBy: user.email, createdAt: FieldValue.serverTimestamp(),
        });
        return { id: ref.id, a: A, b: B };
    },

    async 'runs.list'() {
        const snap = await col('runs').orderBy('createdAt', 'desc').limit(200).get();
        return {
            items: snap.docs.map(d => {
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

    async 'kb.list'() {
        const snap = await col('kb').orderBy('updatedAt', 'desc').limit(500).get();
        return { items: snap.docs.map(d => { const x = d.data(); return { id: d.id, title: x.title, source: x.source, verified: !!x.verified, chars: (x.content || '').length, updatedBy: x.updatedBy, updatedAt: ts(x.updatedAt) }; }) };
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
        const ref = data.id ? col('kb').doc(docId(data.id)) : col('kb').doc();
        await ref.set(doc, { merge: true });
        invalidateIndex();
        return { id: ref.id };
    },

    async 'kb.delete'({ data }) {
        await col('kb').doc(docId(data.id)).delete();
        invalidateIndex();
        return { ok: true };
    },

    async 'ailog.add'({ user, data }) {
        const tool = str(data.tool, 'Công cụ', 40, { required: true });
        if (!AI_TOOLS.includes(tool)) throw new HttpsError('invalid-argument', 'Công cụ không hợp lệ');
        const errorTypes = strList(data.errorTypes, 'Loại lỗi', ERROR_TYPES.length, 60);
        if (!errorTypes.length || errorTypes.some(t => !ERROR_TYPES.includes(t))) throw new HttpsError('invalid-argument', 'Chọn ít nhất một loại lỗi hợp lệ');
        const severity = SEVERITY.includes(data.severity) ? data.severity : 'Vừa';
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

    async 'ailog.list'() {
        const snap = await col('ailog').orderBy('createdAt', 'desc').limit(1000).get();
        return { items: snap.docs.map(d => { const x = d.data(); return { id: d.id, ...x, createdAt: ts(x.createdAt) }; }) };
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
    const m = String(answer || '').match(/ĐÁP ÁN CUỐI\s*[:：]\s*(.+)/gi);
    return m ? m[m.length - 1].replace(/^ĐÁP ÁN CUỐI\s*[:：]\s*/i, '').slice(0, 300) : '';
}

exports.mentor_api = onCall(
    { region: 'asia-southeast1', secrets: [GEMINI_API_KEY], timeoutSeconds: 300, memory: '512MiB', maxInstances: 3 },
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
