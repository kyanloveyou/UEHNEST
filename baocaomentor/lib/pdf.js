/*
 * Dựng lại văn bản PDF theo bố cục (dùng toạ độ chữ của pdf.js):
 *  - giải mã chữ phông TCVN3/VNI/Symbol theo tên phông nhúng, hoặc tự nhận diện,
 *  - chữ nhỏ lệch lên/xuống so với dòng → số mũ / chỉ số dưới ($(1+r)^{t}$, $CF_{t}$),
 *  - các dòng có cột cách xa nhau → bảng Markdown, cột được căn theo toạ độ x nên không lệch.
 * Kèm "bản thô" nối chữ theo thứ tự như các công cụ khác vẫn làm, để so sánh.
 */
import { fontKind, decodeByFont, fixPrivateUse, autoDecode, vnScore, normalizeText } from './vnfont.js';
import { attachScript, mergeAdjacentMath } from './textfix.js';

const median = arr => { const a = [...arr].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };

/* Gom các item (đã có x, y, w, size, text) của một trang thành Markdown. */
export function layoutPage(items, stats) {
    items = items.filter(it => it.text && it.text.trim());
    if (!items.length) return '';
    const med = median(items.flatMap(it => Array(Math.min(20, it.text.length)).fill(it.size)));
    const isSmall = it => it.size < 0.9 * med;
    // 1. Dòng từ chữ cỡ thường
    const lines = [];
    const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
    const hostOf = (it, tol) => {
        let best = null, bd = Infinity;
        for (const l of lines) {
            const d = Math.abs(it.y - l.y);
            if (d < tol(l) && d < bd && it.x >= l.minX - 3 * l.size && it.x <= l.maxX + 4 * l.size) { best = l; bd = d; }
        }
        return best;
    };
    for (const it of sorted.filter(i => !isSmall(i))) {
        const l = lines.find(l => Math.abs(l.y - it.y) < 0.45 * Math.min(l.size, it.size));
        if (l) { l.items.push(it); l.minX = Math.min(l.minX, it.x); l.maxX = Math.max(l.maxX, it.x + it.w); }
        else lines.push({ y: it.y, size: it.size, items: [it], minX: it.x, maxX: it.x + it.w });
    }
    // 2. Chữ nhỏ: gắn vào dòng gần nhất làm mũ/chỉ số; không có dòng nào gần thì thành dòng riêng (chú thích)
    for (const it of sorted.filter(isSmall)) {
        const l = hostOf(it, l => 0.75 * l.size);
        if (l) {
            const dy = it.y - l.y;
            it.script = dy > 0.18 * l.size ? 'sup' : dy < -0.08 * l.size ? 'sub' : null;
            l.items.push(it);
        } else {
            const l2 = lines.find(x => x.small && Math.abs(x.y - it.y) < 0.45 * it.size);
            if (l2) { l2.items.push(it); l2.maxX = Math.max(l2.maxX, it.x + it.w); }
            else lines.push({ y: it.y, size: it.size, items: [it], minX: it.x, maxX: it.x + it.w, small: true });
        }
    }
    lines.sort((a, b) => b.y - a.y);

    // 3. Ghép chữ trong dòng; khoảng trống lớn (> 2,5 cỡ chữ) là ranh giới cột
    for (const l of lines) {
        l.items.sort((a, b) => a.x - b.x);
        const cells = [{ x: l.items[0].x, text: '' }];
        let end = null;
        for (const it of l.items) {
            const cell = cells[cells.length - 1];
            const gap = end === null ? 0 : it.x - end;
            if (end !== null && gap > 2.5 * l.size && !it.script) cells.push({ x: it.x, text: '' });
            const c = cells[cells.length - 1];
            if (it.script && c.text && gap < 0.6 * l.size) { c.text = attachScript(c.text, it.text, it.script); stats.scripts++; }
            else {
                if (c.text && gap > 0.12 * l.size && !/\s$/.test(c.text) && !/^\s/.test(it.text)) c.text += ' ';
                c.text += it.text.replace(/\$/g, '\\$');
            }
            end = Math.max(end ?? -Infinity, it.x + it.w);
            void cell;
        }
        l.cells = cells.map(c => ({ x: c.x, text: mergeAdjacentMath(c.text.replace(/\s+/g, ' ').trim()) })).filter(c => c.text);
    }

    // 4. Khối dòng nhiều cột liên tiếp → bảng, căn cột theo toạ độ x
    const out = [];
    let i = 0;
    while (i < lines.length) {
        if (lines[i].cells.length >= 2) {
            let j = i;
            while (j < lines.length && lines[j].cells.length >= 2) j++;
            if (j - i >= 2) {
                const block = lines.slice(i, j);
                const size = median(block.map(b => b.size));
                const anchors = [];
                block.flatMap(b => b.cells.map(c => c.x)).sort((a, b) => a - b).forEach(x => {
                    const a = anchors[anchors.length - 1];
                    if (a && x - a.max < 2 * size) { a.max = x; a.xs.push(x); } else anchors.push({ max: x, xs: [x] });
                });
                const cols = anchors.map(a => median(a.xs));
                const rows = block.map(b => {
                    const row = Array(cols.length).fill('');
                    b.cells.forEach(c => {
                        let k = 0, bd = Infinity;
                        cols.forEach((x, n) => { const d = Math.abs(x - c.x); if (d < bd) { bd = d; k = n; } });
                        row[k] = row[k] ? `${row[k]} ${c.text}` : c.text;
                    });
                    return row.map(t => t.replace(/\|/g, '\\|'));
                });
                stats.tables++;
                const line = r => `| ${r.map(c => c || ' ').join(' | ')} |`;
                out.push({ y: block[0].y, size, md: [line(rows[0]), `|${' --- |'.repeat(cols.length)}`, ...rows.slice(1).map(line)].join('\n'), block: true, last: block[block.length - 1] });
                i = j;
                continue;
            }
        }
        out.push({ y: lines[i].y, size: lines[i].size, md: lines[i].cells.map(c => c.text).join('   '), last: lines[i] });
        i++;
    }
    // 5. Khoảng cách dọc lớn → xuống đoạn
    let md = '', prev = null;
    for (const o of out) {
        if (prev) {
            const gap = prev.last.y - o.y;
            md += o.block || prev.block || gap > 1.75 * Math.max(prev.size, o.size) ? '\n\n' : '\n';
        }
        const big = o.size > 1.25 * med && o.md.length < 120 && !o.block;
        md += big ? `## ${o.md}` : o.md;
        prev = o;
    }
    return md;
}

/* Chữ của một item: giải mã theo phông, nhưng không chấp nhận nếu làm chữ tệ đi (PDF có thể đã có ToUnicode đúng). */
function fixItemText(str, fontName, stats) {
    let t = str;
    const kind = fontKind(fontName);
    if (kind) {
        const d = decodeByFont(t, kind);
        if (d !== t) {
            if (kind.enc === 'symbol' || vnScore(d).good >= vnScore(t).good) { stats[kind.enc] += t.length; t = d; }
        }
    }
    const p = fixPrivateUse(t);
    if (p !== t) { stats.pua++; t = p; }
    return t;
}

export async function pdfToMarkdown(pdfjsLib, data, { maxPages = 30, onProgress } = {}) {
    const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
    const pages = Math.min(pdf.numPages, maxPages);
    const stats = { tcvn3: 0, vni: 0, symbol: 0, pua: 0, scripts: 0, tables: 0, autoTcvn3: 0, autoVni: 0, fonts: new Set(), pages: pdf.numPages };
    const mdPages = [], rawPages = [];
    let textChars = 0;
    for (let p = 1; p <= pages; p++) {
        onProgress?.(p, pages);
        const page = await pdf.getPage(p);
        const tc = await page.getTextContent();
        // Lấy tên phông thật (vd ABCDEF+.VnTime) để biết phải giải mã kiểu nào.
        const names = {};
        try {
            await page.getOperatorList();
            for (const it of tc.items) {
                if (it.fontName && !(it.fontName in names)) {
                    let n = '';
                    try { const f = page.commonObjs.get(it.fontName); n = f?.name || f?.fallbackName || ''; } catch { n = ''; }
                    names[it.fontName] = n || tc.styles?.[it.fontName]?.fontFamily || '';
                }
            }
        } catch { /* không có tên phông thì dùng tự nhận diện */ }
        // Bản thô: nối chữ theo thứ tự, như các công cụ khác
        let line = '';
        const rawLines = [];
        for (const it of tc.items) { line += it.str; if (it.hasEOL) { rawLines.push(line); line = ''; } }
        if (line) rawLines.push(line);
        rawPages.push(`--- Trang ${p} ---\n${rawLines.join('\n')}`);

        const items = tc.items.filter(it => typeof it.str === 'string').map(it => {
            const [a, b, c, d, e, f] = it.transform;
            const size = Math.hypot(c, d) || Math.hypot(a, b) || it.height || 10;
            const fname = names[it.fontName] || '';
            if (fname) stats.fonts.add(fname.replace(/^[A-Z]{6}\+/, ''));
            textChars += it.str.trim().length;
            return { x: e, y: f, w: it.width || it.str.length * size * 0.5, size, text: fixItemText(it.str, fname, stats) };
        });
        let md = layoutPage(items, stats);
        // Tự nhận diện chữ mã cũ còn sót (PDF không có tên phông), từng dòng, bỏ qua công thức
        md = md.split('\n').map(l => l.split(/(\$[^$]*\$)/).map((seg, k) => {
            if (k % 2) return seg;
            const r = autoDecode(seg);
            if (r.enc === 'tcvn3') stats.autoTcvn3++;
            if (r.enc === 'vni') stats.autoVni++;
            return r.text;
        }).join('')).join('\n');
        mdPages.push(`<!-- Trang ${p} -->\n${normalizeText(md)}`);
    }
    const warns = [];
    if (textChars < 40 * pages) warns.push('PDF gần như không có lớp chữ (bản scan/ảnh chụp). Code không đọc được, hãy bật “Nhờ AI đọc lại” để AI chép từ ảnh.');
    if (pdf.numPages > maxPages) warns.push(`Chỉ đọc ${maxPages}/${pdf.numPages} trang đầu.`);
    return { markdown: mdPages.join('\n\n'), raw: rawPages.join('\n'), stats: { ...stats, fonts: [...stats.fonts] }, warns, scanned: textChars < 40 * pages };
}
