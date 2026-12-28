import { mathText } from './omml.js';
import { MATH_RE } from './markdown.js';

function splitBase(text) {
    const mm = /(?<!\\)\$((?:\\[^\n]|[^$\\\n])+)\$$/.exec(text);
    if (mm) return { before: text.slice(0, mm.index), base: mm[1], isTex: true };
    if (/https?:\/\/\S*$/.test(text)) return { before: text, base: '', isTex: false };
    if (text.endsWith(')') || text.endsWith(']')) {
        const open = text.endsWith(')') ? '(' : '[', close = text.slice(-1);
        let depth = 0;
        for (let i = text.length - 1; i >= 0; i--) {
            if (text[i] === close) depth++;
            else if (text[i] === open && --depth === 0) {
                if (text.length - i > 60) break;
                return { before: text.slice(0, i), base: text.slice(i), isTex: false };
            }
        }
    }
    const m = /[\p{L}\d.,]*[\p{L}\d]$/u.exec(text);
    if (m && m[0].length <= 24) {
        const tok = m[0];
        if (/[^\x00-\x7F]/.test(tok) && /\p{Script=Latin}/u.test(tok.replace(/[\x00-\x7F]/g, ''))) return { before: text, base: '', isTex: false };
        const ascii = /[A-Za-z0-9.,]+$/.exec(tok)?.[0] || tok;
        return { before: text.slice(0, text.length - ascii.length), base: ascii, isTex: false };
    }
    return { before: text, base: '', isTex: false };
}

export function attachScript(text, script, kind) {
    const money = x => x.replace(/\\\$/g, '$');
    const s = money(String(script).trim());
    if (!s) return text;
    const { before, base, isTex } = splitBase(text);
    let b = isTex ? base : base ? mathText(money(base)) : '{}';
    const op = kind === 'sup' ? '^' : '_';
    const sc = mathText(s);
    const G = String.raw`\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}`;
    const tail = new RegExp(`(?:[_^]${G})+$`).exec(b)?.[0] || '';
    const old = new RegExp(`\\${op}${G}`).exec(tail);
    if (old) {
        const at = b.length - tail.length + old.index + old[0].length - 1;
        return `${before}$${b.slice(0, at)}${sc}${b.slice(at)}$`;
    }
    return `${before}$${b}${op}{${sc}}$`;
}

const SUP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', 'n': 'ⁿ', 'i': 'ⁱ', 't': 'ᵗ' };
const SUB = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', 'n': 'ₙ', 't': 'ₜ', 'i': 'ᵢ', 'k': 'ₖ', 'm': 'ₘ', 'j': 'ⱼ', 'e': 'ₑ', 'a': 'ₐ', 'o': 'ₒ', 'x': 'ₓ', 'p': 'ₚ', 's': 'ₛ' };
const CMD = {
    sum: 'Σ', prod: 'Π', int: '∫', iint: '∬', oint: '∮', infty: '∞', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', pm: '±', mp: '∓',
    times: '×', div: '÷', cdot: '·', to: '→', rightarrow: '→', Rightarrow: '⇒', Leftrightarrow: '⇔', leftarrow: '←', approx: '≈', equiv: '≡',
    partial: '∂', nabla: '∇', in: '∈', notin: '∉', subset: '⊂', cup: '∪', cap: '∩', emptyset: '∅', forall: '∀', exists: '∃', ldots: '…', cdots: '⋯',
    dots: '…', mid: '|', vert: '|', lvert: '|', rvert: '|', Vert: '‖', lVert: '‖', rVert: '‖', surd: '√', circ: '°', angle: '∠', perp: '⊥', propto: '∝', sim: '~', cong: '≅', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋',
    lceil: '⌈', rceil: '⌉', backslash: '\\', percent: '%', ln: 'ln', log: 'log', exp: 'exp', max: 'max', min: 'min', lim: 'lim', sin: 'sin', cos: 'cos',
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
    lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
    supset: '⊃', subseteq: '⊆', supseteq: '⊇', setminus: '∖', land: '∧', wedge: '∧', lor: '∨', vee: '∨', neg: '¬', lnot: '¬', therefore: '∴', because: '∵',
    uparrow: '↑', downarrow: '↓', leftrightarrow: '↔', longrightarrow: '→', implies: '⇒', Leftarrow: '⇐', iff: '⇔', mapsto: '↦', gg: '≫', ll: '≪', simeq: '≃',
    leqslant: '≤', geqslant: '≥', ast: '*', star: '⋆', bullet: '•', prime: '′', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', oplus: '⊕', otimes: '⊗', varnothing: '∅',
    lbrace: '{', rbrace: '}', lbrack: '[', rbrack: ']', checkmark: '✓', limits: '', nolimits: '', scriptstyle: '', nonumber: '',
    quad: ' ', qquad: '  ', hat: '', bar: '', overline: '', underline: '', tilde: '', vec: '', dot: '', boxed: '', displaystyle: '', textstyle: '',
};

const ENV = { bmatrix: '[]', pmatrix: '()', vmatrix: '||', Vmatrix: '‖‖', Bmatrix: '{}', cases: ['{', ''] };

const CMD_RE = /^\\([a-zA-Z]+|[\s\S]|$)/;

export function texToPlain(tex) {
    const s = String(tex);
    let i = 0;
    const readArg = () => {
        while (s[i] === ' ') i++;
        if (s[i] === '{') {
            let depth = 0, j = i;
            for (; j < s.length; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === '{') depth++; else if (s[j] === '}' && --depth === 0) break; }
            const inner = s.slice(i + 1, j); i = j + 1; return inner;
        }
        if (s[i] === '\\') { const m = CMD_RE.exec(s.slice(i)); i += m[0].length; return m[0]; }
        return s[i++] ?? '';
    };
    const P = x => (/^[\p{L}\p{N}.,%′]+$/u.test(x) || /^\(.*\)$/.test(x) && !/\).*\(/.test(x) ? x : `(${x})`);
    const script = (x, map, mark) => {
        const t = texToPlain(x);
        return [...t].every(c => map[c]) ? [...t].map(c => map[c]).join('') : `${mark}${P(t)}`;
    };
    let out = '';
    while (i < s.length) {
        const c = s[i];
        if (c === '\\') {
            const m = CMD_RE.exec(s.slice(i)); i += m[0].length;
            const name = m[1];
            if (!name) { out += '\\'; continue; }
            if (['frac', 'dfrac', 'tfrac'].includes(name)) { const a = texToPlain(readArg()), b = texToPlain(readArg()); out += `${P(a)}/${P(b)}`; }
            else if (name === 'genfrac') { readArg(); readArg(); readArg(); readArg(); const a = texToPlain(readArg()), b = texToPlain(readArg()); out += `${P(a)} / ${P(b)}`; }
            else if (name === 'sqrt') { let n = ''; const j = s[i] === '[' ? s.indexOf(']', i) : -1; if (j > 0) { n = s.slice(i + 1, j); i = j + 1; } else if (s[i] === '[') { out += '√'; continue; } out += (n ? script(n, SUP, '^') : '') + '√' + P(texToPlain(readArg())); }
            else if (['text', 'mathrm', 'mathbf', 'mathit', 'operatorname', 'textbf', 'textit', 'mbox', 'mathcal', 'mathbb', 'mathsf', 'mathfrak'].includes(name)) out += texToPlain(readArg().replace(/(?<!\\)&/g, '\\&')).replace(/\\ /g, ' ');
            else if (name === 'left' || name === 'right' || name === 'middle' || /^[bB]igg?[lr]?$/.test(name)) { const d = readArg(); out += d === '.' ? '' : texToPlain(d); }
            else if (name === 'underset' || name === 'overset') { const a = texToPlain(readArg()), b = texToPlain(readArg()); out += name === 'underset' ? `${b}_${P(a)}` : `${b}^${P(a)}`; }
            else if (['underbrace', 'overbrace', 'hat', 'bar', 'overline', 'underline', 'tilde', 'widehat', 'widetilde', 'overrightarrow', 'vec', 'dot', 'ddot', 'boxed', 'phantom', 'acute', 'grave', 'check', 'breve'].includes(name)) out += name === 'phantom' ? (readArg(), '') : texToPlain(readArg());
            else if (name === 'begin' || name === 'end') {
                const env = readArg();
                if (env === 'array' && name === 'begin') readArg();
                out += (ENV[env] || ['', ''])[name === 'begin' ? 0 : 1];
            }
            else if (name === '\\') out += '; ';
            else if ([',', ';', ':', '!', ' '].includes(name)) out += name === '!' ? '' : ' ';
            else if (name.length === 1) out += name;
            else out += CMD[name] ?? name;
            if (/^[lr]?vert$/i.test(name) && s[i] === ' ') i++;
            if (/^[a-zA-Z]+$/.test(name) && CMD[name] && /^[a-zA-Z]{2,}$/.test(CMD[name]) && /[\p{L}\d(]/u.test(s[i] || '')) out += ' ';
        } else if (c === '^' || c === '_') { i++; out += script(readArg(), c === '^' ? SUP : SUB, c); }
        else if (c === '{') { out += texToPlain(readArg()); }
        else if (c === '}') i++;
        else if (c === '&') { out += ' '; i++; }
        else { out += c; i++; }
    }
    return out.replace(/[ ]{2,}/g, ' ');
}

const PLAIN_RE = new RegExp([
    '(```[\\s\\S]*?```|`[^`\\n]+`|https?:\\/\\/[^\\s<>)]+)',
    '(\\\\\\$)',
    MATH_RE.source,
    '(?<!\\\\)\\$(?!\\s)([^$\\n]*[\\\\^_{][^$\\n]*?)(?<![\\s\\\\])\\$',
].join('|'), 'g');
export function latexToPlain(md) {
    return String(md).replace(PLAIN_RE, (all, keep, dollar, ...g) => keep ? all : dollar ? '$' : texToPlain((g[0] ?? g[1] ?? g[2] ?? g[3] ?? g[4]).trim()));
}

export function mergeAdjacentMath(line) {
    let prev;
    do {
        prev = line;
        line = line.replace(/(?<!\\)\$([^$\n]+)\$([ ]*[+\-−=/*×·<>≤≥][ ]*|[ ]*)\$([^$\n]+)\$/, (_, a, op, b) => `$${a}${op.trim() ? ` ${mathText(op.trim())} ` : op ? '\\ ' : ' '}${b}$`);
    } while (line !== prev);
    return line;
}
