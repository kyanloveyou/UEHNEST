/*
 * Dựng lại văn bản PDF theo bố cục (dùng toạ độ chữ của pdf.js):
 *  - giải mã chữ phông TCVN3/VNI/Symbol theo tên phông nhúng, hoặc tự nhận diện,
 *  - chữ nhỏ lệch lên/xuống so với dòng → số mũ / chỉ số dưới ($(1+r)^{t}$, $CF_{t}$),
 *  - các dòng có cột cách xa nhau → bảng Markdown, cột được căn theo toạ độ x nên không lệch.
 * Kèm "bản thô" nối chữ theo thứ tự như các công cụ khác vẫn làm, để so sánh.
 */
import { fixPrivateUse, autoDecode, normalizeText, fontKind, createFontJudge, mapOutsideMath, escapeCell } from './vnfont.js';
import { attachScript, mergeAdjacentMath } from './textfix.js';

const median = arr => { const a = [...arr].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };

const COL_GAP = 1.0, HARD_GAP = 2.5, STACK_PITCH = 1.05;
const MATH_SIGN = /[=∑Σ√×÷±≤≥≠∫]|(?<!\\)\$/;
const BRACKET_ONLY = /^[\[\](){}|⎡⎢⎣⎤⎥⎦⎛⎜⎝⎞⎟⎠⎧⎨⎩⎫⎬⎭]+$/;
/* Ô bình thường của báo cáo tài chính dù trông như phép tính dở: "-" (không có số), "- Nợ vay", "Doanh thu,". */
const PLAIN_CELL = /^[-−–—]+$|^[-−–—+]\s+\p{L}*\p{Ll}(?!.*=$)|\p{Ll}{2,},$/u;
const DANGLING = /(^[=+×·÷,)\]])|(^[-−](?!\s*\d))|([=+\-−×·÷,(\[]$)/;

/* Khối “bảng” thật ra là công thức nhiều tầng bị tách: ô chỉ có ngoặc, ô bắt đầu/kết thúc bằng dấu phép tính (“DOL =”, “PV = [1 −”). */
function looksLikeMath(block) {
    const cells = block.flatMap(b => b.cells.map(c => c.text.replace(/(?<!\\)\$(?:\\.|[^$\\])+\$/g, 'x').trim()));
    const odd = cells.filter(t => !PLAIN_CELL.test(t) && (BRACKET_ONLY.test(t) || DANGLING.test(t))).length;
    // Khối nhỏ: một ô là đủ nghi. Bảng lớn: vài ô lạ không làm hỏng cả bảng.
    return odd > 0 && (cells.length <= 12 || odd / cells.length >= 0.15);
}

/* Dựng bảng Markdown. Cột = hợp các khoảng [x, cuối ô] chồng nhau giữa các hàng, nên số căn phải hay căn giữa vẫn đúng cột. */
function tableOf(block, rowsL, stats) {
    const size = median(block.map(b => b.size));
    const spans = rowsL.flatMap(b => b.cells.map(c => ({ x: c.x, end: c.end }))).sort((a, b) => a.x - b.x);
    const cols = [];
    for (const s of spans) {
        const c = cols[cols.length - 1];
        if (c && s.x < c.end - 0.2 * size) c.end = Math.max(c.end, s.end); else cols.push({ x: s.x, end: s.end });
    }
    const colOf = c => {
        let k = 0, best = -Infinity;
        cols.forEach((col, n) => { const ov = Math.min(col.end, c.end) - Math.max(col.x, c.x) - (c.x > col.end ? c.x - col.end : 0); if (ov > best) { best = ov; k = n; } });
        return k;
    };
    const rows = rowsL.map(b => ({ y: b.y, cells: Array(cols.length).fill('') }));
    for (const b of block) {
        const r = b.cells.length >= 2 ? rows[rowsL.indexOf(b)] : rows.reduce((m, r) => Math.abs(r.y - b.y) < Math.abs(m.y - b.y) ? r : m);
        b.cells.forEach(c => { const k = colOf(c); r.cells[k] = r.cells[k] ? (b.y > r.y ? `${c.text} ${r.cells[k]}` : `${r.cells[k]} ${c.text}`) : c.text; });
    }
    stats.tables++;
    const line = r => `| ${r.cells.map(c => escapeCell(c) || ' ').join(' | ')} |`;
    return { y: block[0].y, size, md: [line(rows[0]), `|${' --- |'.repeat(cols.length)}`, ...rows.slice(1).map(line)].join('\n'), block: true, last: block[block.length - 1] };
}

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

    // 3. Ghép chữ trong dòng. Khoảng trống > 1 cỡ chữ có thể là ranh giới cột (ô bảng số liệu thường chỉ cách nhau chừng đó);
    //    > 2,5 cỡ chữ thì chắc chắn là cột. Dòng không thành bảng thì ghép lại như cũ.
    for (const l of lines) {
        l.items.sort((a, b) => a.x - b.x);
        const cells = [{ x: l.items[0].x, end: l.items[0].x, text: '', hard: true }];
        let end = null;
        for (const it of l.items) {
            const gap = end === null ? 0 : it.x - end;
            if (end !== null && gap > COL_GAP * l.size && !it.script) cells.push({ x: it.x, end: it.x, text: '', hard: gap > HARD_GAP * l.size });
            const c = cells[cells.length - 1];
            if (it.script && c.text && gap < 0.6 * l.size) { c.text = attachScript(c.text, it.text, it.script); stats.scripts++; }
            else {
                if (c.text && gap > 0.12 * l.size && !/\s$/.test(c.text) && !/^\s/.test(it.text)) c.text += ' ';
                c.text += it.text.replace(/\$/g, '\\$');
            }
            end = Math.max(end ?? -Infinity, it.x + it.w);
            c.end = Math.max(c.end, it.x + it.w);
        }
        l.cells = cells.map(c => ({ ...c, text: mergeAdjacentMath(c.text.replace(/\s+/g, ' ').trim()) })).filter(c => c.text);
    }
    const joinCells = l => l.cells.map((c, k) => (k ? (c.hard ? '   ' : ' ') : '') + c.text).join('');

    // 4. Khối dòng nhiều cột liên tiếp → bảng. Ô chữ xuống dòng (vd “Dòng tiền / (CF)”) nằm riêng một dòng thì gộp vào hàng gần nhất.
    //    Khối có dấu hiệu công thức nhiều tầng (ô chỉ có ngoặc, ô kết thúc bằng “=”…) thì không phải bảng.
    const out = [];
    let i = 0;
    while (i < lines.length) {
        if (lines[i].cells.length >= 2) {
            let j = i + 1;
            const pitch = 2.2 * lines[i].size;
            while (j < lines.length) {
                const l = lines[j], prev = lines[j - 1];
                if (prev.y - l.y > Math.max(pitch, 2.2 * l.size)) break;
                if (l.cells.length >= 2) { j++; continue; }
                // dòng một ô: chỉ nhận khi ngắn, nằm trong cột đầu và ngay sau còn hàng bảng
                const nx = lines[j + 1];
                const firstCol = lines[i].cells[0];
                const inFirst = l.cells.length === 1 && l.cells[0].end <= (lines[i].cells[1]?.x ?? Infinity) && l.cells[0].x < firstCol.end + l.size;
                const short = l.cells.length === 1 && l.cells[0].text.length <= 40;
                const nextRow = nx && nx.cells.length >= 2 && l.y - nx.y < 2.2 * l.size;
                const tail = prev.cells.length >= 2 && prev.y - l.y < 1.3 * l.size && !(nx && nx.cells.length >= 2);
                if (inFirst && short && (nextRow || tail)) { j++; continue; }
                break;
            }
            const block = lines.slice(i, j);
            const rowsL = block.filter(b => b.cells.length >= 2);
            if (rowsL.length >= 2 && !looksLikeMath(block)) {
                out.push(tableOf(block, rowsL, stats));
                i = j;
                continue;
            }
        }
        out.push({ y: lines[i].y, size: lines[i].size, md: joinCells(lines[i]), last: lines[i], line: lines[i] });
        i++;
    }
    // 4b. Công thức nhiều tầng (phân số, Σ có cận, căn) bị tách thành nhiều dòng sát nhau: code chưa dựng lại được, báo cho người dùng.
    for (let k = 0; k < out.length; k++) {
        if (out[k].block) continue;
        let e = k;
        while (e + 1 < out.length && !out[e + 1].block && out[e].y - out[e + 1].y < STACK_PITCH * Math.max(out[e].size, out[e + 1].size)) e++;
        if (e > k) {
            const grp = out.slice(k, e + 1);
            const txt = grp.map(o => o.md);
            if (txt.some(t => MATH_SIGN.test(t)) && txt.some(t => t.replace(/\$[^$]*\$/g, 'x').length <= 30)) {
                stats.brokenMath = (stats.brokenMath || 0) + 1;
                (stats.brokenMathAt ||= []).push(txt.find(t => /=/.test(t)) || txt.find(t => MATH_SIGN.test(t)));
            }
        }
        k = e;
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

/* Chữ của một item: giải mã theo phông, trừ khi cả phông trong file cho thấy chữ đã là Unicode (PDF có ToUnicode đúng). */
function fixItemText(str, fontName, stats, judge) {
    let t = str;
    const d = judge.decode(fontName, t, '');
    if (d !== t) { stats[fontKind(fontName).enc] += t.length; t = d; }
    const p = fixPrivateUse(t);
    if (p !== t) { stats.pua++; t = p; }
    return t;
}

export async function pdfToMarkdown(pdfjsLib, data, { maxPages = 30, onProgress } = {}) {
    const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
    const pages = Math.min(pdf.numPages, maxPages);
    const stats = { brokenMath: 0, brokenMathAt: [], tcvn3: 0, vni: 0, symbol: 0, pua: 0, scripts: 0, tables: 0, autoTcvn3: 0, autoVni: 0, fonts: new Set(), pages: pdf.numPages };
    const mdPages = [], rawPages = [], read = [];
    const judge = createFontJudge({ fallback: false });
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

        const texts = tc.items.filter(it => typeof it.str === 'string');
        texts.forEach(it => judge.add(names[it.fontName] || '', it.str + (it.hasEOL ? '\n' : '')));
        read.push({ p, names, texts });
    }
    // Đọc hết các trang rồi mới giải mã, để biết mỗi phông trong file là mã cũ hay Unicode.
    let slanted = 0;
    for (const { p, names, texts } of read) {
        // Chữ nằm xiên (không ngang, không dọc) là hình mờ đóng dấu: bỏ, để không chen vào giữa câu.
        const flat = texts.filter(it => { const deg = Math.abs(Math.atan2(it.transform[1], it.transform[0]) * 180 / Math.PI) % 90; return Math.min(deg, 90 - deg) < 8; });
        slanted += texts.filter(it => it.str.trim()).length - flat.filter(it => it.str.trim()).length;
        const items = flat.map(it => {
            const [a, b, c, d, e, f] = it.transform;
            const size = Math.hypot(c, d) || Math.hypot(a, b) || it.height || 10;
            const fname = names[it.fontName] || '';
            if (fname) stats.fonts.add(fname.replace(/^[A-Z]{6}\+/, ''));
            textChars += it.str.trim().length;
            return { x: e, y: f, w: it.width || it.str.length * size * 0.5, size, text: fixItemText(it.str, fname, stats, judge) };
        });
        let md = layoutPage(items, stats);
        // Tự nhận diện chữ mã cũ còn sót (PDF không có tên phông), từng dòng, bỏ qua công thức
        md = md.split('\n').map(l => mapOutsideMath(l, seg => {
            const r = autoDecode(seg);
            if (r.enc === 'tcvn3') stats.autoTcvn3++;
            if (r.enc === 'vni') stats.autoVni++;
            return r.text;
        })).join('\n');
        mdPages.push(`<!-- Trang ${p} -->\n${normalizeText(md)}`);
    }
    const warns = [];
    if (textChars < 40 * pages) warns.push('PDF gần như không có lớp chữ (bản scan/ảnh chụp). Code không đọc được, hãy bật “Nhờ AI đọc lại” để AI chép từ ảnh.');
    if (stats.brokenMath) warns.push(`Có ${stats.brokenMath} công thức nhiều tầng (phân số, Σ có cận trên/dưới, căn) bị tách thành nhiều dòng, vd “${String(stats.brokenMathAt[0]).replace(/[$_{}^]|\\text/g, '').replace(/\s+/g, ' ').slice(0, 50)}”. Code chưa dựng lại được loại này: bấm “Nhờ AI đọc lại” để có công thức đúng.`);
    if (slanted) warns.push(`Đã bỏ ${slanted} mẩu chữ nằm xiên (thường là hình mờ đóng dấu trên trang).`);
    if (pdf.numPages > maxPages) warns.push(`Chỉ đọc ${maxPages}/${pdf.numPages} trang đầu.`);
    return { markdown: mdPages.join('\n\n'), raw: rawPages.join('\n'), stats: { ...stats, fonts: [...stats.fonts] }, warns, scanned: textChars < 40 * pages };
}
