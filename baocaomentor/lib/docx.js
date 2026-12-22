/*
 * Đọc file Word (.docx) và dựng lại Markdown sạch:
 *  - giải mã chữ phông TCVN3/VNI theo tên phông của từng đoạn chữ (cả phông đặt trong Style),
 *  - đổi ký hiệu phông Symbol (w:sym, chữ phông Symbol) sang Unicode,
 *  - đổi công thức Equation (OMML) sang LaTeX,
 *  - giữ chỉ số trên/dưới (CF₀, (1+r)ᵗ) và bảng (đúng số cột, kể cả ô gộp).
 * Đồng thời trả về "bản thô" giống cách các công cụ khác đọc file để so sánh.
 */
import { parseXml, kids, kid, attr, find, findAll, textOf } from './xml.js';
import { fontKind, decodeByFont, decodeSymbol, fixPrivateUse, autoDecode, normalizeText, createFontJudge, isLegacyText, mapOutsideMath, escapeCell } from './vnfont.js';
import { ommlToLatex, tidyLatex } from './omml.js';
import { attachScript, mergeAdjacentMath } from './textfix.js';

function readStyles(xml) {
    const styles = new Map();
    let defaultFont = null, defaultPara = null;
    if (!xml) return { styles, defaultFont, defaultPara };
    const root = parseXml(xml);
    const fontOf = rPr => { const f = kid(rPr, 'w:rFonts'); return f ? attr(f, 'w:ascii') || attr(f, 'w:hAnsi') || attr(f, 'w:cs') || null : null; };
    const dd = find(root, 'w:docDefaults');
    defaultFont = fontOf(find(dd, 'w:rPr'));
    for (const s of findAll(root, 'w:style')) {
        const id = attr(s, 'w:styleId');
        styles.set(id, {
            type: attr(s, 'w:type'),
            name: attr(kid(s, 'w:name'), 'w:val') || id,
            basedOn: attr(kid(s, 'w:basedOn'), 'w:val'),
            font: fontOf(kid(s, 'w:rPr')),
        });
        if (attr(s, 'w:type') === 'paragraph' && (attr(s, 'w:default') === '1' || attr(s, 'w:default') === 'true')) defaultPara = id;
    }
    return { styles, defaultFont, defaultPara };
}

function styleFont(st, id, depth = 0) {
    const s = id && st.styles.get(id);
    if (!s || depth > 10) return null;
    return s.font || styleFont(st, s.basedOn, depth + 1);
}

function headingLevel(st, id) {
    const s = id && st.styles.get(id);
    if (!s) { const g = /^(?:Heading|Tieude)(\d)$/i.exec(id || ''); return g ? Math.min(4, Number(g[1])) : 0; }
    const m = /^heading\s*(\d)/i.exec(s.name) || /^(?:Heading|Tieude|Tiêu đề)\s*(\d)$/i.exec(id || '');
    if (m) return Math.min(4, Number(m[1]));
    if (/^title$/i.test(s.name)) return 1;
    return 0;
}

/* Đánh số tự động của Word ("Câu 1.", "A.", "1)"): số không nằm trong chữ nên phải tính lại, không thì mất. */
const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
function numberText(n, fmt) {
    if (/Letter$/.test(fmt) && n > 0) { const s = String.fromCharCode(97 + (n - 1) % 26).repeat(Math.min(9, Math.ceil(n / 26))); return fmt === 'upperLetter' ? s.toUpperCase() : s; }
    if (/Roman$/.test(fmt) && n > 0 && n < 4000) { let s = ''; for (const [v, c] of ROMAN) while (n >= v) { s += c; n -= v; } return fmt === 'upperRoman' ? s.toUpperCase() : s; }
    return fmt === 'decimalZero' && n < 10 ? '0' + n : String(n);
}
function readNumbering(xml) {
    const abs = new Map(), nums = new Map(), counters = new Map();
    const v = (n, name) => attr(kid(n, name), 'w:val');
    const levels = n => new Map(kids(n, 'w:lvl').map(l => [Number(attr(l, 'w:ilvl')), { fmt: v(l, 'w:numFmt') || 'decimal', text: v(l, 'w:lvlText') ?? '', start: Number(v(l, 'w:start') ?? 1) }]));
    const root = xml ? parseXml(xml) : null;
    for (const a of findAll(root, 'w:abstractNum')) abs.set(attr(a, 'w:abstractNumId'), levels(a));
    for (const n of findAll(root, 'w:num')) {
        const lv = new Map(abs.get(v(n, 'w:abstractNumId')) || []), over = kids(n, 'w:lvlOverride');
        for (const o of over) {
            const i = Number(attr(o, 'w:ilvl')), start = v(o, 'w:startOverride');
            for (const [k, l] of levels(o)) lv.set(k, l);
            if (start != null && lv.has(i)) lv.set(i, { ...lv.get(i), start: Number(start) });
        }
        nums.set(attr(n, 'w:numId'), { lv, key: over.length ? 'n' + attr(n, 'w:numId') : 'a' + v(n, 'w:abstractNumId') });
    }
    /* Nhãn của đoạn tiếp theo trong danh sách; '' nếu là dấu đầu dòng, null nếu không có thông tin. */
    return (numId, ilvl) => {
        const num = nums.get(numId), lvl = num?.lv.get(ilvl);
        if (!lvl) return null;
        const c = counters.get(num.key) || []; counters.set(num.key, c);
        c[ilvl] = (c[ilvl] ?? lvl.start - 1) + 1;
        c.length = ilvl + 1;
        if (lvl.fmt === 'bullet' || lvl.fmt === 'none') return '';
        return lvl.text.replace(/%(\d)/g, (_, d) => { const l = num.lv.get(d - 1); return numberText(c[d - 1] ?? l?.start ?? 1, l?.fmt); }).trim();
    };
}

export async function docxToMarkdown(zip) {
    const read = async name => (zip.file(name) ? await zip.file(name).async('string') : '');
    const docXml = await read('word/document.xml');
    if (!docXml) throw new Error('Không thấy word/document.xml: file không phải .docx hợp lệ');
    const st = readStyles(await read('word/styles.xml'));
    const root = parseXml(docXml);
    const body = find(root, 'w:body');
    if (!body) throw new Error('File Word không có nội dung (thiếu w:body): file có thể bị hỏng, hãy mở bằng Word rồi lưu lại');
    const nextLabel = readNumbering(await read('word/numbering.xml'));
    // Chú thích cuối trang/cuối bài: đánh số theo thứ tự gặp, nội dung ghi ở cuối.
    const notes = new Map(), usedNotes = [];
    for (const [file, tag] of [['footnotes', 'w:footnote'], ['endnotes', 'w:endnote']]) {
        const x = await read(`word/${file}.xml`);
        if (x) for (const n of findAll(parseXml(x), tag)) notes.set(`${tag}:${attr(n, 'w:id')}`, n);
    }
    const stats = { tcvn3: 0, vni: 0, symbol: 0, pua: 0, omml: 0, scripts: 0, mathtype: 0, images: 0, tables: 0, autoTcvn3: 0, autoVni: 0, fonts: new Set() };
    const warns = [];
    const blocks = []; // { md, raw, list }

    const runFont = (r, paraFont) => {
        const rPr = kid(r, 'w:rPr');
        const f = kid(rPr, 'w:rFonts');
        return (f && (attr(f, 'w:ascii') || attr(f, 'w:hAnsi') || attr(f, 'w:cs'))) || styleFont(st, attr(kid(rPr, 'w:rStyle'), 'w:val')) || paraFont;
    };
    const paraFontOf = p => styleFont(st, attr(kid(kid(p, 'w:pPr'), 'w:pStyle'), 'w:val') || st.defaultPara) || st.defaultFont;
    const runChars = r => kids(r, 'w:t').map(textOf).join('');
    // Word ghi rõ tên phông nên khi không đủ căn cứ thì tin tên phông.
    const judge = createFontJudge({ fallback: true });
    for (const p of [root, ...notes.values()].flatMap(x => findAll(x, 'w:p'))) { const pf = paraFontOf(p); for (const r of findAll(p, 'w:r')) judge.add(runFont(r, pf), runChars(r)); }
    let boxes = []; // khung chữ (text box) gặp trong đoạn văn đang đọc
    let near = new Map(); // phông → chữ cùng phông trong đoạn văn đang đọc

    /* Chữ trong công thức: phông của đoạn văn không áp vào công thức; phông cũ khai báo riêng chỉ giải mã khi chắc chắn (a×b không phải aìb). */
    const mathCtx = { decodeSymbol, fixText: (t, font) => {
        const kind = fontKind(font);
        return fixPrivateUse(!kind || kind.enc === 'symbol' || isLegacyText(t, kind) ? decodeByFont(t, kind) : t);
    } };

    /* Khung chữ ngoài cùng; khung lồng bên trong được đọc cùng khung cha. */
    const outerBoxes = n => kids(n).flatMap(c => c.name === 'w:txbxContent' ? [c] : outerBoxes(c));

    function runText(r, paraFont) {
        const rPr = kid(r, 'w:rPr');
        const font = runFont(r, paraFont);
        if (font) stats.fonts.add(font);
        const kind = fontKind(font);
        let md = '', raw = '';
        for (const c of kids(r)) {
            if (c.name === 'w:t') {
                const t = textOf(c);
                raw += t;
                const d = judge.decode(font, t, near.get(font));
                if (kind && d !== t) stats[kind.enc] += [...t].filter((ch, i) => ch !== [...d][i]).length || 1;
                const p = fixPrivateUse(d);
                if (p !== d) stats.pua++;
                md += p.replace(/\$/g, '\\$');
            } else if (c.name === 'w:tab') { md += ' '; raw += '\t'; }
            else if (c.name === 'w:br' || c.name === 'w:cr') { md += ' '; raw += '\n'; }
            else if (c.name === 'w:noBreakHyphen') { md += '-'; raw += '-'; }
            else if (c.name === 'w:sym') {
                const sf = attr(c, 'w:font') || '';
                const code = parseInt(attr(c, 'w:char') || '', 16);
                if (!(code >= 32 && code <= 0xFFFF)) continue; // mã hỏng
                const ch = String.fromCharCode(code);
                raw += ch;
                if (/symbol/i.test(sf)) { md += decodeSymbol(ch); stats.symbol++; }
                else if (/wingdings|webdings/i.test(sf)) md += decodeByFont(ch, fontKind('Wingdings'));
                else md += fixPrivateUse(ch);
            } else if (c.name === 'w:object') {
                const ole = find(c, 'o:OLEObject');
                const prog = attr(ole, 'ProgID') || '';
                if (/Equation/i.test(prog)) { stats.mathtype++; md += ' [⚠ công thức MathType — chưa đọc được, xem ảnh gốc] '; }
                else { stats.images++; md += ' [đối tượng nhúng] '; }
            } else if (c.name === 'w:footnoteReference' || c.name === 'w:endnoteReference') {
                const note = notes.get(`${c.name.replace('Reference', '')}:${attr(c, 'w:id')}`);
                if (note) { usedNotes.push(note); note.no = usedNotes.length; md += ` [chú thích ${note.no}]`; }
            } else if (c.name === 'w:drawing' || c.name === 'w:pict' || c.name === 'mc:AlternateContent') {
                // AlternateContent chứa cùng một nội dung hai lần (bản mới và bản dự phòng): chỉ đọc một.
                const box = c.name === 'mc:AlternateContent' ? kid(c, 'mc:Choice') || kid(c, 'mc:Fallback') : c;
                const inBox = find(box, 'w:txbxContent');
                if (inBox) { boxes.push(...outerBoxes(box)); continue; }
                const ole = find(c, 'o:OLEObject');
                if (ole && /Equation/i.test(attr(ole, 'ProgID') || '')) { stats.mathtype++; md += ' [⚠ công thức MathType — chưa đọc được, xem ảnh gốc] '; }
                else { stats.images++; md += ` [hình ${stats.images}] `; }
            }
        }
        if (kind?.enc === 'symbol' && md) stats.symbol++;
        const va = attr(kid(rPr, 'w:vertAlign'), 'w:val');
        return { md, raw, va: va === 'superscript' ? 'sup' : va === 'subscript' ? 'sub' : null };
    }

    function inline(node, paraFont, acc) {
        for (const c of kids(node)) {
            switch (c.name) {
                case 'w:r': {
                    const { md, raw, va } = runText(c, paraFont);
                    acc.raw += raw;
                    if (va && md.trim() && !kids(c).some(x => /noteReference$/.test(x.name))) { acc.md = attachScript(acc.md, md, va); stats.scripts++; }
                    else acc.md += md;
                    break;
                }
                case 'm:oMath': {
                    stats.omml++;
                    acc.raw += textOf(c);
                    const tex = tidyLatex(ommlToLatex(c, mathCtx));
                    if (tex) acc.md += `$${tex}$`;
                    break;
                }
                case 'm:oMathPara': {
                    for (const o of kids(c, 'm:oMath')) {
                        stats.omml++;
                        acc.raw += textOf(o) + '\n';
                        const tex = tidyLatex(ommlToLatex(o, mathCtx));
                        if (tex) acc.display.push(tex);
                    }
                    break;
                }
                case 'w:del': case 'w:instrText': case 'w:pPr': case 'w:rPr': break;
                case 'w:hyperlink': case 'w:smartTag': case 'w:ins': case 'w:fldSimple': case 'w:customXml': case 'w:dir': case 'w:bdo':
                    inline(c, paraFont, acc); break;
                case 'w:sdt': inline(kid(c, 'w:sdtContent'), paraFont, acc); break;
                default: break;
            }
        }
        return acc;
    }

    /* Sửa nốt chữ tiếng Việt mã cũ không khai báo phông (vd copy từ web), chỉ ở phần ngoài công thức. */
    function autoFix(md) {
        return mapOutsideMath(md, seg => {
            const r = autoDecode(seg);
            if (r.enc === 'tcvn3') stats.autoTcvn3++;
            if (r.enc === 'vni') stats.autoVni++;
            return r.text;
        });
    }

    function paragraph(p) {
        const pPr = kid(p, 'w:pPr');
        const styleId = attr(kid(pPr, 'w:pStyle'), 'w:val') || st.defaultPara;
        const paraFont = paraFontOf(p);
        near = new Map(); boxes = [];
        for (const r of findAll(p, 'w:r')) { const f = runFont(r, paraFont); near.set(f, (near.get(f) || '') + runChars(r)); }
        const acc = inline(p, paraFont, { md: '', raw: '', display: [] });
        const inner = boxes;
        let md = mergeAdjacentMath(normalizeText(autoFix(acc.md)).replace(/[ \t]+/g, ' ').trim());
        const out = [];
        if (md) {
            const h = headingLevel(st, styleId);
            const numPr = kid(pPr, 'w:numPr'), numId = attr(kid(numPr, 'w:numId'), 'w:val');
            const ilvl = Math.min(8, Number(attr(kid(numPr, 'w:ilvl'), 'w:val')) || 0);
            const label = numPr && numId !== '0' ? nextLabel(numId, ilvl) : null;
            const named = /\p{L}{2,}/u.test(label || ''); // "Câu 1.", "Chương 2": là một dòng riêng, không phải mục gạch đầu dòng
            const isList = !!numPr && numId !== '0' && !named, pad = '  '.repeat(ilvl);
            if (h) md = `${'#'.repeat(h)} ${label ? label + ' ' : ''}${md}`;
            else if (named) md = `${label} ${md}`;
            else if (isList) md = /^\d+[.)]$/.test(label || '') ? `${pad}${label} ${md}` : `${pad}- ${label ? label + ' ' : ''}${md}`;
            else if (/^([-*+]|\d+[.)])\s/.test(md) || /^[#|>]/.test(md)) md = '\\' + md; // tránh hiểu nhầm là danh sách/bảng
            out.push({ md, list: isList && !h });
        }
        for (const tex of acc.display) out.push({ md: `$$${tex}$$` });
        for (const box of inner) walk(box, out);
        return { blocks: out, raw: acc.raw };
    }

    function cellText(tc) {
        const parts = [];
        for (const c of kids(tc)) {
            if (c.name === 'w:p') parts.push(...paragraph(c).blocks.map(b => b.md.replace(/^\$\$([\s\S]*)\$\$$/, '$$$1$').replace(/^\s*- /, '').trim()));
            else if (c.name === 'w:tbl') parts.push(...kids(c, 'w:tr').map(tr => kids(tr, 'w:tc').map(cellText).join(' ; ')));
            else if (c.name === 'w:sdt') parts.push(cellText(kid(c, 'w:sdtContent')));
        }
        return parts.join(' ').trim();
    }

    function table(tbl, sink) {
        stats.tables++;
        const rows = [], raw = [];
        for (const tr of kids(tbl, 'w:tr')) {
            const cells = [];
            for (const tc of kids(tr, 'w:tc')) {
                const tcPr = kid(tc, 'w:tcPr');
                const span = Math.min(63, Number(attr(kid(tcPr, 'w:gridSpan'), 'w:val')) || 1); // Word cho tối đa 63 cột
                const vm = kid(tcPr, 'w:vMerge');
                const cont = vm && attr(vm, 'w:val') !== 'restart';
                cells.push(cont ? '' : escapeCell(cellText(tc)));
                for (let k = 1; k < span; k++) cells.push('');
            }
            rows.push(cells);
            raw.push(kids(tr, 'w:tc').map(tc => textOf(tc)).join('\t'));
        }
        if (!rows.length) return;
        const width = Math.max(...rows.map(r => r.length));
        rows.forEach(r => { while (r.length < width) r.push(''); });
        const line = r => `| ${r.map(c => c || ' ').join(' | ')} |`;
        const md = [line(rows[0]), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n');
        sink.push({ md, raw: raw.join('\n') });
    }

    function walk(node, sink) {
        for (const c of kids(node)) {
            if (c.name === 'w:p') { const r = paragraph(c); r.blocks.forEach((b, i) => sink.push({ ...b, raw: i ? b.raw || '' : r.raw || b.raw })); if (!r.blocks.length && r.raw) sink.push({ md: '', raw: r.raw }); }
            else if (c.name === 'w:tbl') table(c, sink);
            else if (c.name === 'w:sdt') walk(kid(c, 'w:sdtContent'), sink);
            else if (c.name === 'w:customXml') walk(c, sink);
        }
    }
    walk(body, blocks);
    for (let i = 0; i < usedNotes.length; i++) { // chú thích có thể trỏ tới chú thích khác
        const sub = []; walk(usedNotes[i], sub);
        blocks.push({ md: `Chú thích ${i + 1}: ${sub.map(b => b.md).filter(Boolean).join(' ')}`, raw: sub.map(b => b.raw).filter(Boolean).join('\n') });
    }

    let md = '';
    blocks.forEach((b, i) => {
        if (!b.md) return;
        const prev = blocks.slice(0, i).reverse().find(x => x.md);
        md += !md ? b.md : (b.list && prev?.list ? '\n' : '\n\n') + b.md;
    });
    const raw = blocks.map(b => b.raw).filter(Boolean).join('\n');

    if (stats.mathtype) warns.push(`${stats.mathtype} công thức MathType (đối tượng OLE) không đọc được bằng code. Nên lưu file sang PDF rồi bật “Nhờ AI đọc lại”, hoặc mở bằng Word và đổi sang Equation.`);
    if (stats.images) warns.push(`${stats.images} hình/đối tượng nhúng chỉ còn chỗ đánh dấu [hình N]. Nếu hình là công thức hay bảng, cần nhập lại.`);
    return { markdown: md, raw, stats: { ...stats, fonts: [...stats.fonts] }, warns };
}
