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
        if (correct >= 0) lines.push(`Đáp án đúng: ${LETTERS[correct]}`);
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
    const chapters = Array.isArray(data?.chapters) ? data.chapters : [];
    return chapters.map((ch, i) => {
        const qs = Array.isArray(ch?.questions) ? ch.questions : [];
        return {
            id: `bank:${i}`,
            origin: 'bank',
            title: clean(ch?.name || `Chương ${i + 1}`),
            source: `Ngân hàng đề UEHNEST — ${subjectName}`,
            content: qs.map((q, k) => questionToMarkdown(q, k + 1)).filter(Boolean).join('\n\n'),
            count: qs.length,
            verified: true,
        };
    }).filter(s => s.count);
}

/* Tài liệu trong kho có thuộc môn đang chọn không (so tên môn bỏ dấu, chấp nhận viết tắt). */
export function matchesSubject(docSubject, subjectName) {
    const a = norm(docSubject), b = norm(subjectName);
    if (!a || !b) return false;
    if (a === b || a.includes(b) || b.includes(a)) return true;
    const abbr = b.split(' ').map(w => w[0]).join('');
    return a.replace(/\s/g, '') === abbr;
}

/* Tài liệu trong kho (đã duyệt) → nguồn dạng liên kết: AI chỉ thấy tên + mô tả, trừ khi mentor gắn nội dung. */
export function documentsToSources(docs, subjectName) {
    return (docs || [])
        .filter(d => d && d.status === 'approved' && matchesSubject(d.subject, subjectName))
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
