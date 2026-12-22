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

const INLINE_RE = new RegExp('(`[^`\\n]+`)|' + MATH_RE.source, 'g');
/* Mã và công thức được cất vào chỗ giữ (\u0001n\u0001) trước khi xử lý chữ đậm, nghiêng, link: dấu * hay $ bên trong không bị hiểu nhầm. */
function inline(text, ctx) {
    const kept = [];
    const keep = html => '\u0001' + (kept.push(html) - 1) + '\u0001';
    const t = String(text).replace(/\u0001/g, '').replace(INLINE_RE, (all, code, a, b, c, d) => keep(code
        ? '<code>' + esc(code.slice(1, -1)) + '</code>'
        : renderTex((a ?? b ?? c ?? d).trim(), a !== undefined || b !== undefined, ctx)));
    return inlineText(t).replace(/\u0001(\d+)\u0001/g, (_, k) => kept[k]);
}
function inlineText(t) {
    return esc(t.replace(/^\\(?=\d+[.)]\s)/, ''))
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*\w\\])\*(?!\s)(.+?)(?<![\s\\])\*(?!\w)/g, '$1<em>$2</em>')
        .replace(/\[\?\]/g, '<span class="unk" title="Không đọc được">[?]</span>')
        .replace(/\[⚠ ([^\]]+)\]/g, '<span class="unk">⚠ $1</span>')
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s()<>]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
        .replace(/\\(&gt;|[$|#*\-+_])/g, '$1');
}

/* Danh sách nhiều cấp: items [{ ind, tag, num, html, n }] liền nhau → <ul>/<ol> lồng theo độ thụt. */
function listHtml(items) {
    const build = (k, ind) => {
        const { tag, num } = items[k], lis = [];
        while (k < items.length && items[k].ind >= ind) {
            if (items[k].ind > ind + 1 && lis.length) { const [sub, next] = build(k, items[k].ind); lis[lis.length - 1].sub += sub; k = next; continue; }
            if (items[k].tag !== tag) break;
            lis.push({ ...items[k], sub: '' }); k++;
        }
        const start = tag === 'ol' && num > 1 ? ' start="' + num + '"' : '';
        return ['<' + tag + start + '>' + lis.map(li => '<li data-line="' + li.n + '">' + li.html + li.sub + '</li>').join('') + '</' + tag + '>', k];
    };
    let out = '';
    for (let k = 0; k < items.length;) { const [h, next] = build(k, items[k].ind); out += h; k = next; }
    return out;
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
    const flushList = () => { if (list) { html.push(listHtml(list)); list = null; } };
    for (let i = 0; i < lines.length; i++) {
        const n = i + 1, line = lines[i], t = line.trim();
        const fence = /^(`{3,}|~{3,})/.exec(t);
        if (fence) {
            flushPara(); flushList();
            let j = i + 1;
            while (j < lines.length && !lines[j].trim().startsWith(fence[1])) j++;
            html.push('<pre data-line="' + n + '"><code>' + esc(lines.slice(i + 1, j).join('\n')) + '</code></pre>');
            i = j;
            continue;
        }
        if (t.startsWith('<!--') && !t.includes('-->')) { // ghi chú nhiều dòng: không hiện
            const j = lines.findIndex((l, k) => k > i && l.includes('-->'));
            if (j > 0) { flushPara(); flushList(); i = j; continue; }
        }
        // Khối $$ nhiều dòng. "$$a$$ + b" trên một dòng thì để phần chữ thường xử lý.
        if (t.startsWith('$$') && !t.slice(2).includes('$$') || t === '$$') {
            flushPara(); flushList();
            const buf = [t.slice(2)]; let j = i + 1;
            while (j < lines.length && !lines[j].includes('$$')) j++;
            ctx.line = n;
            if (j < lines.length) {
                const at = lines[j].indexOf('$$'), rest = lines[j].slice(at + 2);
                buf.push(...lines.slice(i + 1, j), lines[j].slice(0, at));
                if (rest.trim()) lines[j--] = rest; // chữ đứng sau $$ vẫn được hiện
            } else {
                ctx.errors.push({ line: n, tex: t, msg: 'Khối $$ không được đóng' });
                j = i + 1; // chỉ lấy tới dòng trống, không nuốt hết phần sau của bài
                while (j < lines.length && lines[j].trim()) j++;
                buf.push(...lines.slice(i + 1, j)); j--;
            }
            html.push(`<div data-line="${n}">${renderTex(buf.join('\n').trim(), true, ctx)}</div>`);
            i = Math.min(j, lines.length - 1);
            continue;
        }
        if (/^>/.test(t)) {
            flushPara(); flushList();
            const q = [];
            for (; i < lines.length && /^\s*>/.test(lines[i]); i++) { ctx.line = i + 1; q.push(inline(lines[i].replace(/^\s*>+\s?/, ''), ctx)); }
            i--;
            html.push(`<blockquote data-line="${n}">${q.join('<br>')}</blockquote>`);
            continue;
        }
        if (t.startsWith('|')) {
            flushPara(); flushList();
            const rows = [];
            while (i < lines.length && lines[i].trim().startsWith('|')) rows.push({ n: i + 1, cells: splitCells(lines[i]) }), i++;
            i--;
            const sepIdx = rows.findIndex((r, k) => r.cells.every(c => (k === 1 ? /^:?-+:?$/ : /^:?-{2,}:?$/).test(c)));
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
            ctx.line = n;
            const ind = /^\s*/.exec(line)[0].replace(/\t/g, '    ').length;
            (list ||= []).push({ n, ind, tag: /\d/.test(li[1]) ? 'ol' : 'ul', num: parseInt(li[1], 10) || 0, html: inline(li[2], ctx) });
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

/* Có \frac nào thiếu tử hoặc mẫu không (kể cả khi tử có ngoặc lồng nhau). */
function emptyFrac(l) {
    for (const m of l.matchAll(/\\[dt]?frac(?![a-zA-Z])/g)) {
        let i = m.index + m[0].length;
        for (let k = 0; k < 2; k++) {
            while (l[i] === ' ') i++;
            if (i >= l.length || /[$}&]/.test(l[i])) return true;
            if (l[i] === '\\') { i += /^\\([a-zA-Z]+|.)/.exec(l.slice(i))?.[0].length || 1; continue; }
            if (l[i] !== '{') { i++; continue; }
            const from = i + 1;
            for (let depth = 0; i < l.length; i++) { if (l[i] === '\\') { i++; continue; } if (l[i] === '{') depth++; else if (l[i] === '}' && !--depth) break; }
            if (!l.slice(from, i).trim()) return true;
            i++;
        }
    }
    return false;
}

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
            // Bỏ công thức hợp lệ, \$ và giá tiền ($100, 100$); $ còn lại là công thức bị cắt.
            const lone = l.replace(/`[^`]*`/g, ' ').replace(MATH_RE, ' ').replace(/\$\$/g, '').replace(/\\\$/g, '').replace(/\$(?=\s?\d[\d.,]*(?![\w^_\\]))|(\d)\s?\$(?!\w)/g, '$1');
            if (!/^\s*\|/.test(l) && count(lone, /\$/g) % 2 === 1 && !/^\s*\$\$|\$\$\s*$/.test(l)) add('error', 'ai', n, 'Dấu $ không khép: công thức bị cắt');
            if (emptyFrac(l)) add('error', 'ai', n, 'Phân số thiếu tử hoặc mẫu');
            for (const m of l.matchAll(MATH_RE)) {
                const tex = m[1] ?? m[2] ?? m[3] ?? m[4];
                if (/[\w)}]\s*\/\s*\(?[\w\\]+\)?\s*[\^+\-]/.test(tex) && !/\\frac/.test(tex)) add('info', 'ai', n, `Phân số viết bằng “/” dễ hiểu sai thứ tự: ${tex.slice(0, 50)}`);
                // KaTeX không coi ngoặc tròn/vuông lệch là lỗi, nhưng thường là dấu hiệu công thức bị cắt.
                // Khoảng nửa mở như (0, 1] là đúng.
                const t2 = tex.replace(/\\[{}()[\]]|\\left.|\\right./g, '').replace(/[([][^()[\]]*[,;][^()[\]]*[)\]]/g, '');
                if (count(t2, /\(/g) !== count(t2, /\)/g) || count(t2, /\[/g) !== count(t2, /\]/g)) add('error', 'ai', n, `Công thức vỡ: ngoặc không khớp — “${tex.slice(0, 60)}”`);
            }
            if (/\[\?\]/.test(l)) add('warn', 'ai', n, 'Có chỗ không đọc được [?]');
            if (/\[⚠ công thức MathType/.test(l)) add('error', 'ai', n, 'Công thức MathType chưa đọc được: cần nhờ AI đọc ảnh hoặc nhập lại');
            if (/\[hình \d+\]/.test(l)) add('info', 'ai', n, 'Có hình: nếu hình là công thức hay bảng thì phải nhập lại');
            if (/[\uE000-\uF8FF\uFFFD]/.test(l)) add('error', 'ai', n, 'Còn ký tự lạ chưa giải mã được');
            const plain = l.replace(MATH_RE, ' ');
            // Chỉ xét các từ có ký tự nghi ngờ: "Ý KIẾN WACC NPV" là chữ đúng dù có nhiều từ viết tắt.
            const odd = (plain.replace(/(^|[\s\d])×(?=[\s\d]|$)/g, '$1').match(/[^\s.,;:!?()"“”]*[µ¸¹»¼½¾ÆÇÈÉÊËÌÎÏÐÑÒÓÔÕÖ×ØÜÝÞß][^\s.,;:!?()"“”]*/g) || []);
            if (odd.length && odd.filter(w => !vnScore(w).good).length > odd.length * 0.4) add('warn', 'ai', n, 'Có thể còn chữ phông cũ chưa giải mã');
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
    // "_" trong tên file, link không phải chỉ số dưới. Hai bản lọc như nhau để so được với nhau.
    const noNames = s => String(s || '').replace(/https?:\S+|\S+\.(?:docx?|pdf|xlsx?|pptx?|txt|md|png|jpe?g)\b/gi, ' ');
    const rawText = noNames(raw), mdText = noNames(md);
    const sym = [
        ['Σ (tổng)', count(raw, /[Σ∑]/g), count(md, /\\sum|[Σ∑]/g)],
        ['Mũ ^', count(raw, /[\^⁰¹²³⁴⁵⁶⁷⁸⁹ⁿᵗ]/g), count(md, /\^/g)],
        ['Chỉ số dưới _', count(rawText, /[_₀₁₂₃₄₅₆₇₈₉ₜₙ]/g), count(mdText, /(?<!\\)_/g)],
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
