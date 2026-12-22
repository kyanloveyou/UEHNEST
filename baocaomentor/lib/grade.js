/* Bản ES module của mentor-backend/src/grade.js (giữ hai bản giống nhau về logic). */
/*
 * Chấm Đúng/Sai tự động so với đáp án chuẩn, và soát các con số "không rõ nguồn"
 * trong câu trả lời cột UEHNEST (số không có trong câu hỏi, tài liệu hay kết quả công cụ).
 */
import { stripDiacritics } from './retrieval.js';

/* Lấy đáp án cuối: dòng "ĐÁP ÁN CUỐI: ..." cuối cùng; không có thì lấy dòng cuối có chữ. */
function finalAnswer(text) {
    const s = String(text || '').normalize('NFC');
    // Dấu in đậm có thể nằm trước hoặc sau dấu hai chấm: "**ĐÁP ÁN CUỐI**: B", "**ĐÁP ÁN CUỐI:** B".
    const re = /(?:ĐÁP ÁN CUỐI|DAP AN CUOI)(?: CÙNG| CUNG)?[\s*_`]*[:：][\s*_`]*(.+)/gi;
    let m, last = null;
    while ((m = re.exec(s))) last = m[1];
    if (last) return { text: last.replace(/[*_`]+/g, '').trim(), explicit: true };
    const lines = s.split('\n').map(l => l.trim()).filter(Boolean);
    return { text: lines.length ? lines[lines.length - 1] : '', explicit: false };
}

/* Đọc số theo cả kiểu Việt (1.234,5) và kiểu Anh (1,234.5); trả về mọi cách hiểu có thể. */
function parseNumberCandidates(token) {
    const t = token.replace(/\s/g, '');
    const neg = /^[-−]/.test(t);
    const body = t.replace(/^[-−+]/, '');
    const out = new Set();
    const add = v => { if (Number.isFinite(v)) out.add(neg ? -v : v); };
    const hasDot = body.includes('.'), hasComma = body.includes(',');
    if (hasDot && hasComma) {
        const lastDot = body.lastIndexOf('.'), lastComma = body.lastIndexOf(',');
        if (lastComma > lastDot) add(Number(body.replace(/\./g, '').replace(',', '.')));
        else add(Number(body.replace(/,/g, '')));
    } else if (hasComma) {
        if (/^\d{1,3}(,\d{3})+$/.test(body)) add(Number(body.replace(/,/g, '')));
        add(Number(body.replace(/,/g, '.').replace(/\.(?=.*\.)/g, '')));
    } else if (hasDot) {
        if (/^\d{1,3}(\.\d{3})+$/.test(body)) add(Number(body.replace(/\./g, '')));
        if ((body.match(/\./g) || []).length === 1) add(Number(body));
    } else add(Number(body));
    return [...out];
}

/* Một số: nhóm ba chữ số cách nhau bằng dấu cách ("1 234 567") hoặc chữ số nối bằng . , ("1.234,5"). Không vượt qua ", " hay xuống dòng. */
const NUM_RE = /[-−]?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)(?:[.,]\d+)*|\d+(?:[.,]\d+)*)(?:[ \u00a0]?%)?/g;

/* Số có % cho hai cách hiểu: 12 và 0,12 (frac = true). */
function extractNumbers(text) {
    const res = [];
    const s = String(text || '').replace(/\\%/g, '%').replace(/\{,\}/g, ',');
    for (const m of s.matchAll(NUM_RE)) {
        let tok = m[0].trim();
        const pct = /%$/.test(tok);
        tok = tok.replace(/\s?%$/, '');
        if (!/\d/.test(tok)) continue;
        for (const v of parseNumberCandidates(tok)) {
            res.push({ value: v, pct, raw: m[0].trim() });
            if (pct) res.push({ value: v / 100, pct, frac: true, raw: m[0].trim() });
        }
    }
    return res;
}

function close(a, b, tolPct) {
    if (a === b) return true;
    const tol = Math.max(Math.abs(b) * tolPct / 100, 1e-9);
    return Math.abs(a - b) <= tol;
}

/* Cùng một con số? Chỉ quy đổi 100 lần khi có dấu %: "12%" khớp 0,12 và 12, nhưng "1000" không khớp "10". */
function sameNumber(got, want, tolPct) {
    if (got.pct && want.pct && !!got.frac !== !!want.frac) return false;
    return close(got.value, want.value, tolPct);
}

/* Tách từ (bỏ dấu để so), ghi lại từ phủ định và chỗ ngắt câu. */
function textTokens(s) {
    const out = [];
    let brk = true;
    for (const [w] of String(s || '').normalize('NFC').toLowerCase().matchAll(/[\p{L}\p{N}]+|[^\p{L}\p{N}\s]|\n/gu)) {
        if (!/[\p{L}\p{N}]/u.test(w)) { if (/[,.;:!?\n]/.test(w)) brk = true; continue; }
        const prev = out[out.length - 1]?.w;
        const neg = /^(không|khong|ko|chưa|chua|chẳng|đừng)$/.test(w) || w === 'chối' && prev === 'từ' || w === 'bỏ' && (prev === 'bác' || prev === 'loại');
        out.push({ w, plain: stripDiacritics(w), neg, brk });
        brk = false;
    }
    return out;
}

/* Vị trí cụm từ b nằm trọn trong a (so theo từ, không so chuỗi con). */
function phraseAt(a, b) {
    const at = [];
    for (let i = 0; b.length && i + b.length <= a.length; i++) if (b.every((t, k) => t.plain === a[i + k].plain)) at.push(i);
    return at;
}

function gradeText(answer, expected) {
    const a = textTokens(answer), e = textTokens(expected);
    const at = phraseAt(a, e);
    if (at.length) {
        // "Không chấp nhận dự án", "không nên chấp nhận dự án": có phủ định ngay trước cụm đáp án, trong cùng vế câu.
        const negated = i => {
            for (let k = i; k > i - 2 && k > 0 && !a[k].brk; k--) if (a[k - 1].neg) return true;
            return false;
        };
        return at.every(negated) ? { verdict: 'sai', reason: 'Câu trả lời phủ định đáp án' } : { verdict: 'dung', reason: 'Khớp nội dung' };
    }
    if (a.length && phraseAt(e, a).length) {
        if (e.some(t => t.neg) !== a.some(t => t.neg)) return { verdict: 'sai', reason: 'Câu trả lời trái nghĩa đáp án (thiếu từ phủ định)' };
        return { verdict: 'khong_ro', reason: 'Câu trả lời chỉ khớp một phần đáp án, cần chấm tay' };
    }
    return { verdict: 'sai', reason: 'Nội dung khác đáp án' };
}

/* Chữ cái được chọn trong đáp án cuối: { got } hoặc { why } khi không chắc. */
function pickLetter(text) {
    const t = text.normalize('NFC').trim();
    // "b", "(B)", "B. Chi phí vốn", "Chọn đáp án c": chữ cái đứng đầu như một nhãn, viết hoa hay thường đều được.
    const lead = /^(?:(?:em |tôi )?chọn\s+|(?:câu|đáp án|phương án)\s+(?:đúng\s+)?(?:là\s+)?)*\(?([A-D])(?:\)|[.:](?!\p{L})|\s*$)/iu.exec(t);
    if (lead) return { got: lead[1].toUpperCase() };
    // Chữ cái viết hoa đứng riêng, bỏ những chữ bị loại ("không phải A", "loại B").
    const kept = t.replace(/(?:không phải|không chọn|loại|loại trừ)\s+(?:là\s+)?(?:(?:câu|đáp án|phương án)\s+)?\(?[A-D]\)?(?!\p{L})/giu, ' ');
    const all = [...new Set([...kept.matchAll(/(?<![\p{L}\p{N}])[A-D](?![\p{L}\p{N}])/gu)].map(m => m[0]))];
    if (all.length === 1) return { got: all[0] };
    if (!all.length) return { why: 'Không tìm thấy chữ cái A–D trong đáp án cuối' };
    const said = [...new Set([...kept.matchAll(/(?:chọn|đáp án(?: đúng)?(?: là)?|phương án(?: đúng)?(?: là)?)\s+\(?([A-D])(?![\p{L}\p{N}])/giu)].map(m => m[1].toUpperCase()))];
    return said.length === 1 ? { got: said[0] } : { why: 'Đáp án cuối nhắc nhiều phương án (' + all.join(', ') + '), cần chấm tay' };
}

function normText(s) {
    return stripDiacritics(String(s || '').toLowerCase()).replace(/[^a-z0-9]+/g, ' ').trim();
}

/*
 * Kết quả: { verdict: 'dung' | 'sai' | 'khong_ro', mode, got, reason }
 * - Trắc nghiệm (đáp án là A/B/C/D): so chữ cái.
 * - Có số: so số với sai số tolPct %; nhiều số thì phải khớp đủ.
 * - Còn lại: so trọn cụm từ (bỏ dấu), có xét từ phủ định; chỉ khớp một phần thì để chấm tay.
 */
function gradeAnswer(answerText, expected, tolPct = 1) {
    if (!Number.isFinite(tolPct) || tolPct < 0) tolPct = 1;
    const exp = String(expected || '').trim();
    if (!exp) return { verdict: 'khong_ro', mode: 'none', got: '', reason: 'Chưa nhập đáp án chuẩn' };
    const fa = finalAnswer(answerText);
    if (!fa.text) return { verdict: 'khong_ro', mode: 'none', got: '', reason: 'Không có câu trả lời' };

    const letter = /^(?:đáp án|dap an|phương án|phuong an)?\s*\(?([A-Da-d])\)?[.:)]?$/i.exec(exp);
    if (letter) {
        const want = letter[1].toUpperCase();
        const { got, why } = pickLetter(fa.text);
        if (!got) return { verdict: 'khong_ro', mode: 'letter', got: fa.text, reason: why };
        return { verdict: got === want ? 'dung' : 'sai', mode: 'letter', got, reason: `Chọn ${got}, đáp án ${want}` };
    }

    const expNums = extractNumbers(exp);
    if (expNums.length) {
        const gotNums = extractNumbers(fa.text);
        if (!gotNums.length) return { verdict: 'sai', mode: 'number', got: fa.text, reason: 'Đáp án cuối không có số' };
        // Đáp án chuẩn có nhiều số ("NPV = 100; IRR = 12%"): phải khớp đủ; chỉ khớp một phần thì để chấm tay.
        const raws = [...new Set(expNums.map(n => n.raw))];
        const hits = raws.map(raw => gotNums.find(g => expNums.some(t => t.raw === raw && sameNumber(g, t, tolPct))));
        const missing = raws.filter((_, i) => !hits[i]), hit = hits[0];
        if (raws.length > 1 && missing.length < raws.length) {
            return missing.length
                ? { verdict: 'khong_ro', mode: 'number', got: hits.find(Boolean).raw, reason: `Chưa thấy ${missing.join(', ')} trong đáp án cuối, cần chấm tay` }
                : { verdict: 'dung', mode: 'number', got: hits.map(h => h.raw).join('; '), reason: `Khớp đủ ${raws.length} số (sai số ${tolPct}%)` };
        }
        return hit
            ? { verdict: 'dung', mode: 'number', got: hit.raw, reason: `Khớp ${hit.raw} ≈ ${expNums[0].raw} (sai số ${tolPct}%)` }
            : { verdict: 'sai', mode: 'number', got: gotNums[0].raw, reason: `Không có số nào khớp ${expNums[0].raw} trong sai số ${tolPct}%` };
    }

    return { mode: 'text', got: fa.text, ...gradeText(fa.text, exp) };
}

/*
 * Soát số trong câu trả lời: số có ≥ 3 chữ số hoặc có phần thập phân mà không xuất hiện
 * trong câu hỏi, tài liệu nguồn hay kết quả công cụ (cho phép làm tròn) → nghi AI tự nhẩm.
 */
function auditNumbers(answer, { allowedText = '', toolValues = [] } = {}) {
    const allowed = extractNumbers(allowedText).map(n => n.value).concat(toolValues.filter(Number.isFinite));
    const byRaw = new Map();
    for (const n of extractNumbers(answer)) {
        const digits = n.raw.replace(/\D/g, '');
        if (digits.length < 3 && !/[.,]\d/.test(n.raw)) continue;
        if (!byRaw.has(n.raw)) byRaw.set(n.raw, []);
        byRaw.get(n.raw).push(n.value);
    }
    // Bỏ qua dấu: "chi 1000" và dòng tiền -1000 là cùng một số.
    const matches = signed => allowed.some(x => {
        const value = Math.abs(signed), a = Math.abs(x);
        // Chấp nhận làm tròn khi trình bày (vd 0.123456 -> 12,35%) và đổi đơn vị %.
        for (const scale of [1, 100, 0.01]) {
            const v = a * scale;
            if (close(value, v, 0.05)) return true;
            for (let d = 0; d <= 6; d++) if (Math.abs(Number(v.toFixed(d)) - value) < 1e-9) return true;
        }
        return false;
    });
    const suspicious = [];
    for (const [raw, values] of byRaw) if (!values.some(matches)) suspicious.push(raw);
    return suspicious;
}

export { finalAnswer, gradeAnswer, extractNumbers, parseNumberCandidates, auditNumbers, normText };
