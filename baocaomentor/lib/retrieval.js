/* Bản ES module của mentor-backend/src/retrieval.js (giữ hai bản giống nhau về logic). */
/*
 * Tìm đoạn tài liệu liên quan bằng BM25 (không cần dịch vụ vector, không tốn phí).
 * Tiếng Việt: dùng cả từ đơn, cặp từ liền nhau (vd "dòng tiền") và bản bỏ dấu
 * để câu hỏi gõ không dấu vẫn khớp.
 */

function stripDiacritics(s) {
    return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

/*
 * Từ đệm so theo chữ CÓ DẤU: "tại" là từ đệm nhưng "tài" (tài chính) thì không, "cũng" khác "cung" (cung cầu).
 * Chữ gõ không dấu chỉ bỏ khi gần như chắc chắn là từ đệm; "tai", "co", "do"... được giữ lại.
 */
const STOP = new Set(['và', 'là', 'của', 'cho', 'các', 'một', 'những', 'với', 'trong', 'được', 'thì', 'có', 'không', 'này', 'do', 'để', 'khi', 'nếu', 'theo', 'về', 'từ', 'thế', 'nào', 'gì', 'bao', 'nhiêu', 'hay', 'cũng', 'như', 'tại', 'ra', 'vào',
    'va', 'la', 'cua', 'cac', 'mot', 'nhung', 'voi', 'duoc', 'khong', 'neu', 'nao', 'gi', 'nhieu', 'vao', 'of', 'the', 'is', 'and']);
/* Từ viết tắt chuyên ngành: chỉ cần khớp một từ là đủ liên quan. */
const ACRONYMS = new Set(['npv', 'irr', 'mirr', 'wacc', 'capm', 'apv', 'apt', 'dcf', 'ebit', 'ebitda', 'ebt', 'eat', 'eps', 'dps', 'roe', 'roa', 'roi', 'roic', 'ros', 'fcf', 'fcff', 'fcfe', 'ocf', 'dol', 'dfl', 'dtl', 'nwc', 'eoq', 'eva', 'mva', 'cagr', 'ytm', 'capex']);

function tokenize(text) {
    const words = String(text || '').normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const plain = words.map(stripDiacritics);
    const out = [];
    for (let i = 0; i < words.length; i++) {
        if (STOP.has(words[i])) continue;
        out.push(plain[i]);
        if (words[i] !== plain[i]) out.push(words[i]);
        if (i + 1 < words.length) out.push(plain[i] + '_' + plain[i + 1]);
    }
    return out;
}

/* Đoạn văn quá dài: cắt ở cuối dòng, cuối câu hoặc khoảng trắng (không cắt giữa từ); đoạn sau lặp lại một ít chữ cuối đoạn trước. */
function splitLong(p, maxChars) {
    const out = [], overlap = Math.min(100, Math.floor(maxChars * 0.15));
    for (let i = 0; ;) {
        if (p.length - i <= maxChars) { out.push(p.slice(i).trim()); break; }
        const win = p.slice(i, i + maxChars), half = maxChars / 2;
        const line = win.lastIndexOf('\n'), sentence = Math.max(...['. ', '; ', '? ', '! '].map(s => win.lastIndexOf(s))) + 1, space = win.lastIndexOf(' ');
        const cut = line > half ? line : sentence > half ? sentence : space > half ? space : maxChars;
        let end = i + cut;
        if (/[\uD800-\uDBFF]/.test(p[end - 1])) end--; // không cắt đôi một ký tự ghép (emoji)
        out.push(p.slice(i, end).trim());
        const sp = p.slice(end - overlap, end).search(/\s/);
        i = cut === line || sp < 0 ? end : end - overlap + sp + 1; // cắt ở cuối dòng (hàng bảng) thì không cần lặp
    }
    return out.filter(Boolean);
}

/* Chia tài liệu thành đoạn khoảng maxChars ký tự, cắt theo đoạn văn để giữ ngữ cảnh. */
function chunkText(text, maxChars = 900) {
    const paras = String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    const chunks = [];
    let cur = '';
    for (const p of paras) {
        if (p.length > maxChars) {
            if (cur) { chunks.push(cur); cur = ''; }
            chunks.push(...splitLong(p, maxChars));
            continue;
        }
        if (cur && cur.length + p.length + 2 > maxChars) { chunks.push(cur); cur = p; }
        else cur = cur ? cur + '\n\n' + p : p;
    }
    if (cur) chunks.push(cur);
    return chunks;
}

function buildIndex(docs) {
    const chunks = [], seen = new Set();
    for (const d of docs) {
        chunkText(d.content).forEach((text, idx) => {
            // Cùng một đoạn có ở nhiều nguồn: chỉ lấy lần đầu, để dành chỗ cho đoạn khác.
            const same = text.replace(/\s+/g, ' ');
            if (seen.has(same)) return;
            seen.add(same);
            // Ghép tiêu đề vào khi chấm điểm để câu hỏi nhắc tên chương vẫn khớp.
            const toks = tokenize((d.title || '') + '\n' + text);
            const tf = new Map();
            toks.forEach(t => tf.set(t, (tf.get(t) || 0) + 1));
            chunks.push({ docId: d.id, title: d.title, source: d.source, idx, text, tf, len: toks.length });
        });
    }
    const df = new Map();
    chunks.forEach(c => c.tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1)));
    const avgLen = chunks.reduce((s, c) => s + c.len, 0) / Math.max(1, chunks.length);
    return { chunks, df, avgLen, N: chunks.length };
}

function search(index, query, { k = 6, minScore = 1.0 } = {}) {
    if (!index?.chunks?.length) return [];
    const q = [...new Set(tokenize(String(query || '').slice(0, 8000)))];
    const qWords = q.filter(t => !t.includes('_') && t === stripDiacritics(t)).length;
    const k1 = 1.4, b = 0.75;
    const scored = index.chunks.map(c => {
        let s = 0, uni = 0, bi = 0, acr = false;
        for (const t of q) {
            const f = c.tf.get(t);
            if (!f) continue;
            if (t.includes('_')) bi++; else if (t === stripDiacritics(t)) { uni++; if (ACRONYMS.has(t)) acr = true; }
            const n = index.df.get(t) || 0;
            const idf = Math.log(1 + (index.N - n + 0.5) / (n + 0.5));
            s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * c.len / index.avgLen));
        }
        // Khớp đủ mọi từ của câu hỏi, hoặc khớp từ viết tắt chuyên ngành: chắc chắn liên quan, kể cả khi
        // từ đó có ở mọi đoạn nên điểm IDF rất thấp. Còn lại, khớp một từ đơn lẻ (vd "giá") thì bỏ qua.
        const sure = acr || uni > 0 && uni === qWords;
        return { c, s, ok: sure || (uni >= 2 || bi >= 1) && s >= minScore };
    }).filter(x => x.ok);
    scored.sort((a, b2) => b2.s - a.s);
    return scored.slice(0, k).map(({ c, s }) => ({ docId: c.docId, title: c.title, source: c.source, idx: c.idx, text: c.text, score: Number(s.toFixed(3)) }));
}

export { tokenize, chunkText, buildIndex, search, stripDiacritics };
