/*
 * Chuyển công thức Word (OMML, Insert → Equation) sang LaTeX để KaTeX hiển thị
 * và để NotebookLM/ChatGPT đọc đúng (thay vì mất phân số, số mũ, chỉ số dưới).
 * Tự viết theo đặc tả ECMA-376 Part 1, §22.1 (Office Math).
 */
import { kids, kid, attr, textOf } from './xml.js';

const GREEK = {
    'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'varepsilon', 'ϵ': 'epsilon', 'ζ': 'zeta', 'η': 'eta', 'θ': 'theta', 'ϑ': 'vartheta',
    'ι': 'iota', 'κ': 'kappa', 'λ': 'lambda', 'μ': 'mu', 'ν': 'nu', 'ξ': 'xi', 'π': 'pi', 'ϖ': 'varpi', 'ρ': 'rho', 'σ': 'sigma', 'ς': 'varsigma',
    'τ': 'tau', 'υ': 'upsilon', 'φ': 'varphi', 'ϕ': 'phi', 'χ': 'chi', 'ψ': 'psi', 'ω': 'omega',
    'Γ': 'Gamma', 'Δ': 'Delta', 'Θ': 'Theta', 'Λ': 'Lambda', 'Ξ': 'Xi', 'Π': 'Pi', 'Σ': 'Sigma', 'Υ': 'Upsilon', 'Φ': 'Phi', 'Ψ': 'Psi', 'Ω': 'Omega',
};
const OPS = {
    '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '±': '\\pm ', '∓': '\\mp ', '×': '\\times ', '÷': '\\div ', '⋅': '\\cdot ', '·': '\\cdot ', '∙': '\\cdot ',
    '∞': '\\infty ', '→': '\\to ', '←': '\\leftarrow ', '⇒': '\\Rightarrow ', '⇔': '\\Leftrightarrow ', '↔': '\\leftrightarrow ', '≈': '\\approx ', '≡': '\\equiv ',
    '∂': '\\partial ', '∇': '\\nabla ', '∈': '\\in ', '∉': '\\notin ', '⊂': '\\subset ', '⊆': '\\subseteq ', '∪': '\\cup ', '∩': '\\cap ', '∅': '\\emptyset ',
    '∀': '\\forall ', '∃': '\\exists ', '…': '\\ldots ', '⋯': '\\cdots ', '′': "'", '″': "''", '°': '^{\\circ}', '−': '-', '∗': '*', '∑': '\\sum ', '∏': '\\prod ',
    '∫': '\\int ', '√': '\\surd ', '∠': '\\angle ', '⊥': '\\perp ', '∝': '\\propto ', '∼': '\\sim ', '≅': '\\cong ', '∖': '\\setminus ',
    '%': '\\%', '$': '\\$', '#': '\\#', '&': '\\&', '{': '\\{', '}': '\\}', '_': '\\_', '^': '\\hat{}', '~': '\\sim ', '\\': '\\backslash ',
};
const FUNCS = new Set(['ln', 'log', 'lg', 'exp', 'sin', 'cos', 'tan', 'cot', 'max', 'min', 'lim', 'sup', 'inf', 'det', 'arg', 'sinh', 'cosh', 'tanh']);
const NARY = { '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap', '⋁': '\\bigvee', '⋀': '\\bigwedge' };
const DELIM = { '(': '(', ')': ')', '[': '[', ']': ']', '{': '\\{', '}': '\\}', '|': '|', '‖': '\\|', '⟨': '\\langle', '〈': '\\langle', '⟩': '\\rangle', '〉': '\\rangle', '⌊': '\\lfloor', '⌋': '\\rfloor', '⌈': '\\lceil', '⌉': '\\rceil', '': '.' };
const ACC = { '\u0302': '\\hat', '^': '\\hat', '\u0303': '\\tilde', '~': '\\tilde', '\u0304': '\\bar', '\u00AF': '\\bar', '\u0305': '\\overline', '\u0307': '\\dot', '\u0308': '\\ddot', '\u20D7': '\\vec', '\u20D6': '\\overleftarrow', '\u030C': '\\check', '\u0301': '\\acute', '\u0300': '\\grave', '\u0306': '\\breve' };

const val = (n, prName, child) => attr(kid(kid(n, prName), child), 'm:val');

/* Chữ trong công thức → LaTeX: biến một chữ giữ nguyên, từ nhiều chữ / tiếng Việt → \text{} */
export function mathText(s, { plain = false } = {}) {
    let out = '';
    const re = /(\p{L}[\p{L}\p{M}]*(?:[ \u00A0]+\p{L}[\p{L}\p{M}]*)*)|(\d+(?:[.,]\d+)*)|(\s+)|([\s\S])/gu;
    for (const m of String(s).normalize('NFC').matchAll(re)) {
        if (m[1]) {
            const w = m[1], parts = w.split(/[ \u00A0]+/);
            // "ln x": tên hàm và biến một chữ, không phải một cụm từ.
            if (parts.length > 1 && !plain && parts.some(x => FUNCS.has(x)) && parts.every(x => FUNCS.has(x) || x.length === 1)) out += parts.map(x => mathText(x)).join(' ');
            else if (FUNCS.has(w)) out += `\\${w} `;
            else if (w.length === 1 && GREEK[w]) out += `\\${GREEK[w]} `;
            else if (!plain && w.length === 1 && /[A-Za-z]/.test(w)) out += w;
            else if ([...w].every(c => GREEK[c])) out += [...w].map(c => `\\${GREEK[c]} `).join('');
            else out += `\\text{${w.replace(/[{}\\]/g, c => '\\' + (c === '\\' ? 'backslash ' : c))}}`;
        } else if (m[2]) out += m[2].replace(/,(?=\d)/g, '{,}');
        else if (m[3]) out += plain ? '\\ ' : '';
        else out += OPS[m[4]] ?? m[4];
    }
    return out;
}

const SYMBOL_FONT = /^Symbol/i;

export function ommlToLatex(node, ctx = {}) {
    if (!node) return '';
    if (typeof node === 'string') return '';
    const seq = n => kids(n).map(c => ommlToLatex(c, ctx)).join('');
    const grp = n => {
        const s = seq(n).trim();
        return s;
    };
    const wrap = s => (s.length === 1 || /^\\[a-zA-Z]+ ?$/.test(s) ? s : `{${s}}`);
    switch (node.name) {
        case 'm:oMathPara': {
            const rows = kids(node, 'm:oMath').map(o => ommlToLatex(o, ctx));
            return rows.length > 1 ? `\\begin{gathered}${rows.join(' \\\\ ')}\\end{gathered}` : rows.join('');
        }
        case 'm:oMath': case 'm:e': case 'm:num': case 'm:den': case 'm:sub': case 'm:sup': case 'm:deg': case 'm:lim': case 'm:fName':
        case 'm:box': case 'm:phant': case 'w:ins': case 'w:smartTag':
            return seq(node);
        case 'm:borderBox': return `\\boxed{${grp(kid(node, 'm:e'))}}`;
        case 'm:r': case 'w:r': {
            const t = kids(node).filter(c => c.name === 'm:t' || c.name === 'w:t').map(textOf).join('');
            const font = attr(kid(kid(node, 'w:rPr'), 'w:rFonts'), 'w:ascii') || attr(kid(kid(node, 'w:rPr'), 'w:rFonts'), 'w:hAnsi');
            let text = t;
            if (font && SYMBOL_FONT.test(font) && ctx.decodeSymbol) text = ctx.decodeSymbol(t);
            if (ctx.fixText) text = ctx.fixText(text, font);
            const plain = !!kid(kid(node, 'm:rPr'), 'm:nor') || val(node, 'm:rPr', 'm:sty') === 'p' && /\p{L}{2,}/u.test(text);
            return mathText(text, { plain });
        }
        case 'm:f': {
            const type = val(node, 'm:fPr', 'm:type');
            const num = grp(kid(node, 'm:num')), den = grp(kid(node, 'm:den'));
            // Phân số viết ngang: tử/mẫu là biểu thức thì phải có ngoặc, (a+b)/c khác a+b/c.
            const paren = s => /[+\-=/*]|\\(times|cdot|div|pm|mp|[dt]?frac)(?![a-zA-Z])/.test(s) && !/^\([^()]*\)$/.test(s) ? `\\left(${s}\\right)` : wrap(s);
            if (type === 'lin') return `${paren(num)}/${paren(den)}`;
            if (type === 'noBar') return `\\genfrac{}{}{0pt}{}{${num}}{${den}}`;
            if (type === 'skw') return `{}^{${num}}\\!/\\!{}_{${den}}`;
            return `\\frac{${num}}{${den}}`;
        }
        case 'm:sSub': return `${wrap(grp(kid(node, 'm:e')))}_{${grp(kid(node, 'm:sub'))}}`;
        case 'm:sSup': return `${wrap(grp(kid(node, 'm:e')))}^{${grp(kid(node, 'm:sup'))}}`;
        case 'm:sSubSup': return `${wrap(grp(kid(node, 'm:e')))}_{${grp(kid(node, 'm:sub'))}}^{${grp(kid(node, 'm:sup'))}}`;
        case 'm:sPre': return `{}_{${grp(kid(node, 'm:sub'))}}^{${grp(kid(node, 'm:sup'))}}${wrap(grp(kid(node, 'm:e')))}`;
        case 'm:nary': {
            const chr = val(node, 'm:naryPr', 'm:chr') ?? '∫';
            const op = NARY[chr] || mathText(chr);
            const subHide = val(node, 'm:naryPr', 'm:subHide'), supHide = val(node, 'm:naryPr', 'm:supHide');
            const sub = grp(kid(node, 'm:sub')), sup = grp(kid(node, 'm:sup'));
            const on = v => v === '1' || v === 'on' || v === 'true';
            return `${op}${!on(subHide) && sub ? `_{${sub}}` : ''}${!on(supHide) && sup ? `^{${sup}}` : ''} ${wrap(grp(kid(node, 'm:e')))}`;
        }
        case 'm:rad': {
            const hide = val(node, 'm:radPr', 'm:degHide');
            const deg = grp(kid(node, 'm:deg'));
            return `\\sqrt${deg && hide !== '1' && hide !== 'on' ? `[${deg}]` : ''}{${grp(kid(node, 'm:e'))}}`;
        }
        case 'm:d': {
            const pr = kid(node, 'm:dPr');
            const get = (k, d) => { const n = kid(pr, k); return n ? (attr(n, 'm:val') ?? '') : d; };
            const beg = get('m:begChr', '('), end = get('m:endChr', ')'), sep = get('m:sepChr', '|');
            const L = DELIM[beg] ?? mathText(beg), R = DELIM[end] ?? mathText(end);
            const parts = kids(node, 'm:e').map(grp);
            const mid = sep === '|' ? ' \\mid ' : !sep ? ' ' : ` ${DELIM[sep] ?? mathText(sep)} `;
            const inner = parts.join(mid);
            // Ngoặc tròn/vuông đơn giản viết thường cho gọn; ngoặc nhọn, trị tuyệt đối dùng \left \right.
            if ((L === '(' && R === ')') || (L === '[' && R === ']')) {
                return /\\(?:[dt]?frac|genfrac|sum|prod|int|sqrt|begin|underset|overset)(?![a-zA-Z])/.test(inner) ? `\\left${L}${inner}\\right${R}` : `${L}${inner}${R}`;
            }
            return `\\left${L === '.' ? '.' : L.startsWith('\\') ? L + ' ' : L}${inner}\\right${R === '.' ? '.' : R.startsWith('\\') ? R + ' ' : R}`;
        }
        case 'm:m': {
            const rows = kids(node, 'm:mr').map(r => kids(r, 'm:e').map(grp).join(' & '));
            return `\\begin{matrix}${rows.join(' \\\\ ')}\\end{matrix}`;
        }
        case 'm:eqArr': return `\\begin{gathered}${kids(node, 'm:e').map(grp).join(' \\\\ ')}\\end{gathered}`;
        case 'm:func': {
            const name = grp(kid(node, 'm:fName')).trim();
            return `${name}${/^\\[a-z]+$/.test(name) ? ' ' : ''}${wrap(grp(kid(node, 'm:e')))}`;
        }
        case 'm:limLow': {
            const e = grp(kid(node, 'm:e')).trim(), lim = grp(kid(node, 'm:lim'));
            if (/^\\(lim|max|min|sup|inf) ?$/.test(e)) return `${e.trim()}_{${lim}}`;
            return `\\underset{${lim}}{${e}}`;
        }
        case 'm:limUpp': return `\\overset{${grp(kid(node, 'm:lim'))}}{${grp(kid(node, 'm:e'))}}`;
        case 'm:acc': {
            const chr = val(node, 'm:accPr', 'm:chr') ?? '\u0302';
            return `${ACC[chr] || '\\hat'}{${grp(kid(node, 'm:e'))}}`;
        }
        case 'm:bar': return `${val(node, 'm:barPr', 'm:pos') === 'top' ? '\\overline' : '\\underline'}{${grp(kid(node, 'm:e'))}}`;
        case 'm:groupChr': {
            const pos = val(node, 'm:groupChrPr', 'm:pos') ?? 'bot';
            return `${pos === 'top' ? '\\overbrace' : '\\underbrace'}{${grp(kid(node, 'm:e'))}}`;
        }
        default:
            if (/Pr$/.test(node.name)) return '';
            return seq(node);
    }
}

/* Dọn khoảng trắng thừa sau khi ghép */
export function tidyLatex(s) {
    return s.replace(/[ ]{2,}/g, ' ').replace(/ ([_^}])/g, '$1').replace(/\{ /g, '{').trim();
}
