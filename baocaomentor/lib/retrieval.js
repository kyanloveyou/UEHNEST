/* Bản ES module của mentor-backend/src/retrieval.js (giữ hai bản giống nhau về logic). */
/*
 * Tìm đoạn tài liệu liên quan bằng BM25 (không cần dịch vụ vector, không tốn phí).
 * Tiếng Việt: dùng cả từ đơn, cặp từ liền nhau (vd "dòng tiền") và bản bỏ dấu
 * để câu hỏi gõ không dấu vẫn khớp.
 */

function stripDiacritics(s) {
    return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

const STOP = new Set(['va', 'la', 'cua', 'cho', 'cac', 'mot', 'nhung', 'voi', 'trong', 'duoc', 'thi', 'co', 'khong', 'nay', 'do', 'de', 'khi', 'neu', 'theo', 've', 'tu', 'the', 'nao', 'gi', 'bao', 'nhieu', 'hay', 'cung', 'nhu', 'tai', 'ra', 'vao', 'the', 'a', 'an', 'of', 'the', 'is', 'and', 'to', 'in']);

function tokenize(text) {
    const words = String(text || '').normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const plain = words.map(stripDiacritics);
    const out = [];
    for (let i = 0; i < words.length; i++) {
        if (STOP.has(plain[i]) && words[i].length < 5) continue;
        out.push(plain[i]);
        if (words[i] !== plain[i]) out.push(words[i]);
        if (i + 1 < words.length) out.push(plain[i] + '_' + plain[i + 1]);
    }
    return out;
}

/* Chia tài liệu thành đoạn khoảng maxChars ký tự, cắt theo đoạn văn để giữ ngữ cảnh. */
function chunkText(text, maxChars = 900) {
    const paras = String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    const chunks = [];
    let cur = '';
    for (const p of paras) {
        if (p.length > maxChars) {
            if (cur) { chunks.push(cur); cur = ''; }
            for (let i = 0; i < p.length; i += maxChars) chunks.push(p.slice(i, i + maxChars));
            continue;
        }
        if (cur && cur.length + p.length + 2 > maxChars) { chunks.push(cur); cur = p; }
        else cur = cur ? cur + '\n\n' + p : p;
    }
    if (cur) chunks.push(cur);
    return chunks;
}

function buildIndex(docs) {
    const chunks = [];
    for (const d of docs) {
        chunkText(d.content).forEach((text, idx) => {
            // Ghép tiêu đề vào khi chấm điểm để câu hỏi nhắc tên chương vẫn khớp.
            const toks = tokenize(d.title + '\n' + text);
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
    const q = [...new Set(tokenize(query))];
    const k1 = 1.4, b = 0.75;
    const scored = index.chunks.map(c => {
        let s = 0, uni = 0, bi = 0;
        for (const t of q) {
            const f = c.tf.get(t);
            if (!f) continue;
            if (t.includes('_')) bi++; else if (t === stripDiacritics(t)) uni++;
            const n = index.df.get(t) || 0;
            const idf = Math.log(1 + (index.N - n + 0.5) / (n + 0.5));
            s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * c.len / index.avgLen));
        }
        // Chỉ khớp một từ đơn lẻ (vd "giá") thì coi như không liên quan.
        return { c, s: uni >= 2 || bi >= 1 ? s : 0 };
    }).filter(x => x.s >= minScore);
    scored.sort((a, b2) => b2.s - a.s);
    return scored.slice(0, k).map(({ c, s }) => ({ docId: c.docId, title: c.title, source: c.source, idx: c.idx, text: c.text, score: Number(s.toFixed(3)) }));
}

export { tokenize, chunkText, buildIndex, search, stripDiacritics };
