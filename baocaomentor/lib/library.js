/*
 * Thư viện nguồn lấy từ kho có sẵn của UEHNEST (không bắt người dùng tải lên):
 *  - Ngân hàng đề: artifacts/{appId}/public/data/subjects/{môn} → chapters[{ name, questions[] }]
 *    (câu trắc nghiệm có đáp án + giải thích, câu tự luận/điền có đáp án + lời giải).
 *  - Kho tài liệu: artifacts/{appId}/public/data/documents (tên, môn, loại, giảng viên, mô tả, link).
 * Chữ trong kho được sửa phông (TCVN3/VNI/Symbol) trước khi đưa cho AI.
 */
import { autoDecode, fixPrivateUse, normalizeText } from './vnfont.js';
import { stripDiacritics } from './retrieval.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const clean = s => normalizeText(String(s ?? '').split('\n').map(l => fixPrivateUse(autoDecode(l).text)).join('\n')).trim();
const norm = s => stripDiacritics(String(s || '').toLowerCase()).replace(/[^a-z0-9]+/g, ' ').trim();

/* Một câu hỏi trong ngân hàng đề → đoạn Markdown (câu hỏi, phương án, đáp án, giải thích). */
export function questionToMarkdown(q, n) {
    if (!q || typeof q !== 'object') return '';
    const lines = [`**Câu ${n}.** ${clean(q.question)}`];
    const opts = Array.isArray(q.options) ? q.options : [];
    if (opts.length) {
        let correct = Number.isInteger(q.correctIndex) ? q.correctIndex : -1;
        opts.forEach((o, i) => {
            const text = typeof o === 'string' ? o : o?.text ?? '';
            if (typeof o === 'object' && o?.isCorrect) correct = i;
            if (String(text).trim()) lines.push(`- ${LETTERS[i] || i + 1}. ${clean(String(text).replace(/^[A-F]\.\s*/i, ''))}`);
        });
        if (correct >= opts.length) correct = -1; // dữ liệu hỏng: thà không ghi đáp án còn hơn ghi sai
        if (correct >= 0) lines.push(`Đáp án đúng: ${LETTERS[correct] || correct + 1}`);
        const rs = Array.isArray(q.rationales) ? q.rationales : opts.map(o => (typeof o === 'object' ? o?.rationale : ''));
        const why = clean(rs[correct] || q.rationale || q.explanation || '');
        if (why && !/^Không có giải thích/i.test(why)) lines.push(`Giải thích: ${why}`);
    } else {
        const ans = clean(q.exactAnswer ?? q.answer ?? '');
        if (ans) lines.push(`Đáp án: ${ans}`);
        const why = clean(q.rationale || q.explanation || '');
        if (why && !/^Không có giải thích/i.test(why)) lines.push(`Lời giải: ${why}`);
    }
    return lines.join('\n');
}

/* Mỗi chương của môn → một nguồn. */
export function subjectToSources(subjectName, data) {
    const chapters = Array.isArray(data?.chapters) ? data.chapters : [], used = new Map();
    // Mã theo tên chương, không theo thứ tự: chèn thêm chương thì lựa chọn của mentor không bị lệch sang chương khác.
    const idOf = (name, i) => {
        const key = norm(name || '').replace(/ /g, '-') || `chuong-${i + 1}`, n = (used.get(key) || 0) + 1;
        used.set(key, n);
        return `bank:${key}${n > 1 ? `-${n}` : ''}`;
    };
    return chapters.map((ch, i) => {
        const qs = (Array.isArray(ch?.questions) ? ch.questions : []).filter(q => q && typeof q === 'object');
        return {
            id: idOf(ch?.name, i),
            origin: 'bank',
            title: clean(ch?.name || `Chương ${i + 1}`),
            source: `Ngân hàng đề UEHNEST — ${subjectName}`,
            content: qs.map((q, k) => questionToMarkdown(q, k + 1)).filter(Boolean).join('\n\n'),
            count: qs.length,
            verified: true,
        };
    }).filter(s => s.count);
}

/* Mức khớp tên môn (bỏ dấu): 2 = trùng tên hoặc viết tắt, 1 = tên này nằm trọn trong tên kia (theo từ), 0 = không khớp. */
function subjectFit(a, b) {
    if (!a || !b) return 0;
    if (a === b || a.replace(/\s/g, '') === b.split(' ').map(w => w[0]).join('')) return 2;
    return ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `) ? 1 : 0;
}
/*
 * Tài liệu trong kho có thuộc môn đang chọn không. allSubjects: mọi môn đang có, để "Kế toán" không bị gộp vào
 * "Kế toán tài chính" khi cả hai môn cùng tồn tại (trùng tên thắng; khớp một phần thì chọn tên môn dài nhất nằm trong tên tài liệu).
 */
export function matchesSubject(docSubject, subjectName, allSubjects = []) {
    const a = norm(docSubject), b = norm(subjectName), fit = subjectFit(a, b);
    if (fit !== 1) return fit === 2;
    const others = allSubjects.map(norm).filter(x => x !== b);
    if (others.some(x => subjectFit(a, x) === 2)) return false;
    return !(a.length > b.length && others.some(x => x.length > b.length && a.length > x.length && subjectFit(a, x)));
}

/* Tài liệu trong kho (đã duyệt) → nguồn dạng liên kết: AI chỉ thấy tên + mô tả, trừ khi mentor gắn nội dung. */
export function documentsToSources(docs, subjectName, allSubjects = []) {
    return (docs || [])
        .filter(d => d && d.status === 'approved' && matchesSubject(d.subject, subjectName, allSubjects))
        .map(d => ({
            id: `kho:${d.id}`,
            origin: 'kho',
            title: clean(d.title),
            source: ['Kho tài liệu UEHNEST', d.type, d.teacher].filter(Boolean).join(' — '),
            content: clean([d.title, d.type && `Loại: ${d.type}`, d.teacher && `Giảng viên: ${d.teacher}`, d.note].filter(Boolean).join('\n')),
            url: /^https?:\/\//i.test(d.url || '') ? d.url : '',
            premium: !!d.premium,
            linkOnly: true,
            verified: !!d.verified,
        }));
}

/* Chọn môn mặc định: Tài chính doanh nghiệp nếu có. */
export function defaultSubject(names) {
    return names.find(n => /tai chinh doanh nghiep|tcdn/.test(norm(n))) || names[0] || '';
}
