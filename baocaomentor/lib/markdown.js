/*
 * Hiển thị Markdown + công thức (KaTeX) và dò chỗ nghi lỗi trong bản trích/bản đã sửa.
 * KaTeX được truyền vào (window.katex trên trình duyệt) để module chạy được cả khi kiểm thử bằng Node.
 */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
import { autoDecode, vnScore } from './vnfont.js';
let KATEX = null;
export const setKatex = k => { KATEX = k; };

export const MATH_RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$\w])\$(?![\s$])([^$\n]+?)(?<![\s\\])\$(?![\w$])/g;

function renderTex(tex, display, ctx) {
    if (!KATEX) return `<code>${esc(tex)}</code>`;
    try {
        return KATEX.renderToString(tex, { displayMode: display, throwOnError: true, strict: 'ignore', trust: false, output: 'html' });
    } catch (e) {
        const msg = String(e.message || e).replace(/^KaTeX parse error:\s*/, '');
        ctx.errors.push({ line: ctx.line, tex, msg });
        return `<span class="tex-err" title="${esc(msg)}">${esc(tex)}</span>`;
    }
}

function inline(text, ctx) {
    let out = '', last = 0;
    for (const m of text.matchAll(MATH_RE)) {
        out += inlineText(text.slice(last, m.index));
        const display = m[1] !== undefined || m[2] !== undefined;
        out += renderTex((m[1] ?? m[2] ?? m[3] ?? m[4]).trim(), display, ctx);
        last = m.index + m[0].length;
    }
    return out + inlineText(text.slice(last));
}
function inlineText(t) {
    return esc(t)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*\w])\*(?!\s)(.+?)(?<!\s)\*(?!\w)/g, '$1<em>$2</em>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\[\?\]/g, '<span class="unk" title="Không đọc được">[?]</span>')
        .replace(/\[⚠ ([^\]]+)\]/g, '<span class="unk">⚠ $1</span>')
        .replace(/\\([$|#*\-])/g, '$1');
}

/*
 * Đổi [S1], [S2; S3] trong HTML đã hiển thị thành nút nguồn. Chỉ đụng tới chữ thường: bỏ qua thuộc tính của thẻ,
 * mã (<code>, <pre>) và công thức (KaTeX), nơi [S1] là nội dung chứ không phải nhãn nguồn.
 */
export function linkCites(html, toButton) {
    let skip = null, depth = 0;
    return String(html).split(/(<[^>]*>)/).map((tok, i) => {
        if (i % 2 === 0) return skip ? tok : tok.replace(/\[(S\d+(?:\s*[,;]\s*S\d+)*)\]/g, (_, list) => list.split(/\s*[,;]\s*/).map(toButton).join(''));
        const m = /^<(\/?)([a-z][\w-]*)/i.exec(tok);
        if (!m) return tok;
        const name = m[2].toLowerCase();
        if (skip) { if (name === skip && !tok.endsWith('/>')) depth += m[1] ? -1 : 1; if (!depth) skip = null; }
        else if (!m[1] && (/^(code|pre|button)$/.test(name) || /\bclass="[^"]*\b(katex|tex-err)\b/.test(tok))) { skip = name; depth = 1; }
        return tok;
    }).join('');
}

/* Tách ô bảng theo dấu |, bỏ qua | nằm trong công thức $...$ và \| */
function splitCells(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    const cells = []; let cur = '';
    const math = new RegExp(MATH_RE.source, 'y'), code = /`[^`]+`/y;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        // Cả cụm công thức hoặc mã trong dòng thuộc về một ô. "$" lẻ (giá tiền) không mở công thức.
        const re = c === '`' ? code : c === '$' || c === '\\' && /[([]/.test(s[i + 1] || '') ? math : null;
        if (re) { re.lastIndex = i; const m = re.exec(s); if (m) { cur += m[0].replace(/\\\|/g, '|'); i += m[0].length - 1; continue; } }
        if (c === '\\' && i + 1 < s.length) { cur += s[i + 1] === '|' ? '|' : c + s[i + 1]; i++; continue; }
        if (c === '|') { cells.push(cur.trim()); cur = ''; continue; }
        cur += c;
    }
    cells.push(cur.trim());
    return cells;
}

export function renderMarkdown(md) {
    const lines = String(md || '').replace(/\r/g, '').split('\n');
    const ctx = { errors: [], tables: [], line: 0 };
    const html = [];
    let para = [], list = null;
    const flushPara = () => { if (para.length) { html.push(`<p data-line="${para[0].n}">${para.map(p => { ctx.line = p.n; return inline(p.t, ctx); }).join('<br>')}</p>`); para = []; } };
    const flushList = () => { if (list) { html.push(`<${list.tag}>${list.items.map(it => { ctx.line = it.n; return `<li data-line="${it.n}">${inline(it.t, ctx)}</li>`; }).join('')}</${list.tag}>`); list = null; } };
    for (let i = 0; i < lines.length; i++) {
        const n = i + 1, line = lines[i], t = line.trim();
        if (t.startsWith('$$') && !(t.length > 4 && t.endsWith('$$'))) {
            flushPara(); flushList();
            const buf = [t.slice(2)]; let j = i + 1;
            while (j < lines.length && !lines[j].trim().endsWith('$$')) buf.push(lines[j++]);
            if (j < lines.length) buf.push(lines[j].trim().slice(0, -2));
            else ctx.errors.push({ line: n, tex: t, msg: 'Khối $$ không được đóng' });
            ctx.line = n;
            html.push(`<div data-line="${n}">${renderTex(buf.join('\n').trim(), true, ctx)}</div>`);
            i = Math.min(j, lines.length - 1);
            continue;
        }
        if (t.startsWith('|')) {
            flushPara(); flushList();
            const rows = [];
            while (i < lines.length && lines[i].trim().startsWith('|')) rows.push({ n: i + 1, cells: splitCells(lines[i]) }), i++;
            i--;
            const sepIdx = rows.findIndex(r => r.cells.every(c => /^:?-{2,}:?$/.test(c)));
            const header = sepIdx === 1 ? rows[0] : null;
            const body = rows.filter((r, k) => k !== sepIdx && r !== header);
            const width = header ? header.cells.length : Math.max(...rows.map(r => r.cells.length));
            const bad = rows.filter((r, k) => k !== sepIdx && r.cells.length !== width);
            ctx.tables.push({ line: rows[0].n, width, rows: rows.length, bad: bad.map(r => ({ line: r.n, cells: r.cells.length })), noHeader: !header });
            const cell = (c, tag, r) => { ctx.line = r.n; return `<${tag}>${inline(c, ctx)}</${tag}>`; };
            html.push(`<table data-line="${rows[0].n}">` +
                (header ? `<thead><tr class="${header.cells.length !== width ? 'bad-row' : ''}">${header.cells.map(c => cell(c, 'th', header)).join('')}</tr></thead>` : '') +
                `<tbody>${body.map(r => `<tr data-line="${r.n}" class="${r.cells.length !== width ? 'bad-row' : ''}">${r.cells.map(c => cell(c, 'td', r)).join('')}</tr>`).join('')}</tbody></table>`);
            continue;
        }
        const cm = /^<!--\s*(.*?)\s*-->$/.exec(t);
        if (cm) { flushPara(); flushList(); html.push(`<div class="pg" data-line="${n}">${esc(cm[1])}</div>`); continue; }
        const h = /^(#{1,6})\s+(.*)$/.exec(t);
        if (h) { flushPara(); flushList(); ctx.line = n; const lv = Math.min(6, h[1].length + 2); html.push(`<h${lv} data-line="${n}" style="margin:10px 0 4px">${inline(h[2], ctx)}</h${lv}>`); continue; }
        const li = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line);
        if (li) {
            flushPara();
            const tag = /\d/.test(li[1]) ? 'ol' : 'ul';
            if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
            list.items.push({ n, t: li[2] });
            continue;
        }
        if (!t) { flushPara(); flushList(); continue; }
        flushList();
        para.push({ n, t: line });
    }
    flushPara(); flushList();
    return { html: html.join('\n'), errors: ctx.errors, tables: ctx.tables };
}

/* ==================== DÒ CHỖ NGHI LỖI ==================== */
const count = (s, re) => (String(s || '').match(re) || []).length;

export function analyze(raw, md, render, meta) {
    const flags = [];
    const add = (sev, where, line, msg) => flags.push({ sev, where, line, msg });
    const rawLines = String(raw || '').split('\n');

    // --- Phía chữ trích thô ---
    const subs = [];
    rawLines.forEach((l, i) => {
        const n = i + 1;
        if (/[\uE000-\uF8FF\uFFFD]/.test(l)) add('error', 'raw', n, 'Ký tự lạ (vùng riêng của phông Symbol/MathType): công cụ khác sẽ mất ký hiệu này');
        const ad = autoDecode(l);
        if (ad.enc) add('error', 'raw', n, `Chữ phông cũ ${ad.enc === 'tcvn3' ? 'TCVN3 (.VnTime)' : 'VNI'}: công cụ khác đọc thành “${l.trim().slice(0, 40)}”`);
        const ex = /\(\s*1\s*\+\s*[a-zA-Z%0-9.,]{1,6}\s*\)\s?([tnTN]|\d{1,2})(?![\d.,%])/.exec(l);
        if (ex) add('warn', 'raw', n, `Nghi mất số mũ: “${ex[0].trim()}” (đúng ra phải là mũ ${ex[1]})`);
        if (/^\s*\(?\s*1\s*\+\s*[a-zA-Z%0-9.,]{1,6}\s*\)?\s*[\dtnTN]{0,2}\s*$/.test(l)) add('warn', 'raw', n, 'Nghi phân số bị tách: mẫu số nằm riêng một dòng');
        for (const m of l.matchAll(/\b(CF|PV|FV|EPS|DPS|P|D|E|V|r|g|k)([0-9]|t|n)\b/g)) subs.push({ n, s: m[0] });
    });
    if (subs.length) {
        const lines = [...new Set(subs.map(s => s.n))];
        add('info', 'raw', lines[0], `Chỉ số dưới bị dính vào chữ (${subs.length} chỗ, vd ${[...new Set(subs.map(s => s.s))].slice(0, 5).join(', ')}): CF${'\u2080'} thành CF0, CFₜ thành CFt`);
    }
    // Bảng trong chữ thô: các dòng liền nhau có ≥2 số, số giá trị mỗi dòng phải bằng nhau
    const numsIn = l => count(l.replace(/(\d)[.,](\d{3})/g, '$1$2'), /-?\d+(?:[.,]\d+)?%?/g);
    let blk = [];
    const checkBlock = () => {
        if (blk.length >= 3) {
            const freq = {}; blk.forEach(b => freq[b.k] = (freq[b.k] || 0) + 1);
            const mode = Number(Object.entries(freq).sort((a, b) => b[1] - a[1])[0][0]);
            blk.filter(b => b.k !== mode).forEach(b => add('warn', 'raw', b.n, `Bảng có thể lệch cột: dòng này có ${b.k} giá trị, các dòng khác ${mode}`));
        }
        blk = [];
    };
    rawLines.forEach((l, i) => { const k = numsIn(l); if (k >= 2) blk.push({ n: i + 1, k }); else checkBlock(); });
    checkBlock();
    if (meta?.omml) add('warn', 'raw', 1, `File Word có ${meta.omml} công thức Equation: trích thô (mammoth) bỏ qua công thức, chỉ còn chữ`);

    // --- Phía bản đã sửa (Markdown + LaTeX) ---
    if (md) {
        render.errors.forEach(e => add('error', 'ai', e.line, `Công thức vỡ (KaTeX): ${e.msg} — “${e.tex.slice(0, 60)}”`));
        render.tables.forEach(t => t.bad.forEach(b => add('error', 'ai', b.line, `Bảng lệch cột: dòng có ${b.cells} ô, tiêu đề ${t.width} ô`)));
        md.split('\n').forEach((l, i) => {
            const n = i + 1;
            const noBlock = l.replace(/\$\$/g, '').replace(/\\\$/g, '');
            if (!/^\s*\|/.test(l) && count(noBlock, /\$/g) % 2 === 1 && !/^\s*\$\$|\$\$\s*$/.test(l)) add('error', 'ai', n, 'Dấu $ không khép: công thức bị cắt');
            if (/\\frac\s*\{\s*\}|\\frac\s*\{[^{}]*\}\s*\{\s*\}|\\frac\s*(?![\s{\\\d])/.test(l)) add('error', 'ai', n, 'Phân số thiếu tử hoặc mẫu');
            for (const m of l.matchAll(MATH_RE)) {
                const tex = m[1] ?? m[2] ?? m[3] ?? m[4];
                if (/[\w)}]\s*\/\s*\(?[\w\\]+\)?\s*[\^+\-]/.test(tex) && !/\\frac/.test(tex)) add('info', 'ai', n, `Phân số viết bằng “/” dễ hiểu sai thứ tự: ${tex.slice(0, 50)}`);
                // KaTeX không coi ngoặc tròn/vuông lệch là lỗi, nhưng thường là dấu hiệu công thức bị cắt.
                const t2 = tex.replace(/\\[{}()[\]]|\\left.|\\right./g, '');
                if (count(t2, /\(/g) !== count(t2, /\)/g) || count(t2, /\[/g) !== count(t2, /\]/g)) add('error', 'ai', n, `Công thức vỡ: ngoặc không khớp — “${tex.slice(0, 60)}”`);
            }
            if (/\[\?\]/.test(l)) add('warn', 'ai', n, 'Có chỗ không đọc được [?]');
            if (/\[⚠ công thức MathType/.test(l)) add('error', 'ai', n, 'Công thức MathType chưa đọc được: cần nhờ AI đọc ảnh hoặc nhập lại');
            if (/\[hình \d+\]/.test(l)) add('info', 'ai', n, 'Có hình: nếu hình là công thức hay bảng thì phải nhập lại');
            if (/[\uE000-\uF8FF\uFFFD]/.test(l)) add('error', 'ai', n, 'Còn ký tự lạ chưa giải mã được');
            const plain = l.replace(MATH_RE, ' ');
            if (/[µ¸¹»¼½¾ÆÇÈÉÊËÌÎÏÐÑÒÓÔÕÖ×ØÜÝÞß]/.test(plain) && vnScore(plain).good < vnScore(plain).words * 0.6) add('warn', 'ai', n, 'Có thể còn chữ phông cũ chưa giải mã');
        });
        // Công thức nhiều tầng bị tách dòng (code đọc PDF báo về): chỉ vào đúng dòng trong bản đã sửa
        const mdLines = md.split('\n');
        for (const t of meta?.brokenMath || []) {
            const n = mdLines.findIndex(l => l.trim() === String(t).trim());
            add('error', 'ai', n >= 0 ? n + 1 : 1, `Công thức nhiều tầng bị tách dòng: “${String(t).replace(/\$/g, '').slice(0, 50)}”. Bấm “Nhờ AI đọc lại” để dựng lại`);
        }
        if (meta?.truncated) add('warn', 'ai', md.split('\n').length, 'Bản đã sửa bị cắt do quá dài (thiếu phần cuối file)');
    }

    // --- So ký hiệu giữa hai bên ---
    const sym = [
        ['Σ (tổng)', count(raw, /[Σ∑]/g), count(md, /\\sum|[Σ∑]/g)],
        ['Mũ ^', count(raw, /[\^⁰¹²³⁴⁵⁶⁷⁸⁹ⁿᵗ]/g), count(md, /\^/g)],
        ['Chỉ số dưới _', count(raw, /[_₀₁₂₃₄₅₆₇₈₉ₜₙ]/g), count(md, /(?<!\\)_/g)],
        ['Căn √', count(raw, /√/g), count(md, /\\sqrt|√/g)],
        ['Phân số', count(raw, /\//g), count(md, /\\[dt]?frac/g)],
        ['± ≤ ≥ ≠', count(raw, /[±≤≥≠]/g), count(md, /\\pm|\\le(q)?\b|\\ge(q)?\b|\\neq?\b|[±≤≥≠]/g)],
        ['Dòng bảng', rawLines.filter(l => numsIn(l) >= 2).length, count(md, /^\s*\|/gm)],
    ];
    if (md) {
        const [s, e, u] = sym;
        if (s[2] > 0 && s[1] === 0) add('warn', 'raw', 1, `Bản thô mất ký hiệu Σ (bản đã sửa có ${s[2]} chỗ)`);
        if (e[2] > 0 && e[1] === 0) add('warn', 'raw', 1, `Bản thô mất toàn bộ số mũ (bản đã sửa có ${e[2]} chỗ ^)`);
        if (u[2] > 0 && u[1] === 0) add('info', 'raw', 1, `Bản thô không giữ chỉ số dưới (bản đã sửa có ${u[2]} chỗ _)`);
        if (s[1] > 0 && s[2] < s[1]) add('warn', 'ai', 1, `Bản đã sửa có ít Σ hơn bản gốc (${s[2]}/${s[1]})`);
    }
    const order = { error: 0, warn: 1, info: 2 };
    flags.sort((a, b) => order[a.sev] - order[b.sev] || a.where.localeCompare(b.where) || a.line - b.line);
    return { flags, sym };
}
