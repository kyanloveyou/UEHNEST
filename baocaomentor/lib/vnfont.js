/*
 * Sửa lỗi phông chữ thường gặp khi nạp đề TCDN vào NotebookLM, ChatGPT, Gemini...
 *  - Phông tiếng Việt cũ: TCVN3/ABC (.VnTime, .VnArial...) và VNI (VNI-Times...):
 *    AI đọc ra "Tµi chÝnh doanh nghiÖp", "Taøi chính doanh nghieäp".
 *  - Phông Symbol: ký hiệu Σ, ≤, ≥, √... nằm ở vùng riêng (U+F0xx) nên bị mất hoặc thành ô vuông.
 *  - Chữ ghép (ﬁ, ﬂ), dấu tổ hợp rời (NFD).
 * Bảng mã được viết lại từ đặc tả TCVN 5712:1993 và bảng gõ VNI, không chép từ mã nguồn khác.
 */

/* ---------- TCVN3 (ABC): mỗi byte là một chữ có dấu ---------- */
const TCVN3_PAIRS = [
    [0xA1, 'Ă'], [0xA2, 'Â'], [0xA3, 'Ê'], [0xA4, 'Ô'], [0xA5, 'Ơ'], [0xA6, 'Ư'], [0xA7, 'Đ'],
    [0xA8, 'ă'], [0xA9, 'â'], [0xAA, 'ê'], [0xAB, 'ô'], [0xAC, 'ơ'], [0xAD, 'ư'], [0xAE, 'đ'],
    [0xB5, 'à'], [0xB6, 'ả'], [0xB7, 'ã'], [0xB8, 'á'], [0xB9, 'ạ'],
    [0xBB, 'ằ'], [0xBC, 'ẳ'], [0xBD, 'ẵ'], [0xBE, 'ắ'], [0xC6, 'ặ'],
    [0xC7, 'ầ'], [0xC8, 'ẩ'], [0xC9, 'ẫ'], [0xCA, 'ấ'], [0xCB, 'ậ'],
    [0xCC, 'è'], [0xCE, 'ẻ'], [0xCF, 'ẽ'], [0xD0, 'é'], [0xD1, 'ẹ'],
    [0xD2, 'ề'], [0xD3, 'ể'], [0xD4, 'ễ'], [0xD5, 'ế'], [0xD6, 'ệ'],
    [0xD7, 'ì'], [0xD8, 'ỉ'], [0xDC, 'ĩ'], [0xDD, 'í'], [0xDE, 'ị'],
    [0xDF, 'ò'], [0xE1, 'ỏ'], [0xE2, 'õ'], [0xE3, 'ó'], [0xE4, 'ọ'],
    [0xE5, 'ồ'], [0xE6, 'ổ'], [0xE7, 'ỗ'], [0xE8, 'ố'], [0xE9, 'ộ'],
    [0xEA, 'ờ'], [0xEB, 'ở'], [0xEC, 'ỡ'], [0xED, 'ớ'], [0xEE, 'ợ'],
    [0xEF, 'ù'], [0xF1, 'ủ'], [0xF2, 'ũ'], [0xF3, 'ú'], [0xF4, 'ụ'],
    [0xF5, 'ừ'], [0xF6, 'ử'], [0xF7, 'ữ'], [0xF8, 'ứ'], [0xF9, 'ự'],
    [0xFA, 'ỳ'], [0xFB, 'ỷ'], [0xFC, 'ỹ'], [0xFD, 'ý'], [0xFE, 'ỵ'],
];
const TCVN3 = new Map(TCVN3_PAIRS);

/* Byte của phông cũ có thể đến dưới dạng Latin-1 (Word) hoặc vùng riêng U+F0xx (PDF). */
const byteOf = ch => {
    const c = ch.codePointAt(0);
    return c >= 0xF000 && c <= 0xF0FF ? c - 0xF000 : c;
};

/* × ÷ · đứng riêng giữa khoảng trắng hoặc chữ số luôn là phép tính: "ì", "ữ", "ã" không phải từ tiếng Việt. */
const LONE_SIGN = /(?<=^|[\s\d])[×÷·](?=$|[\s\d])/g;

export function decodeTcvn3(s, { upper = false } = {}) {
    let out = '', i = 0;
    const signs = new Set([...String(s).matchAll(LONE_SIGN)].filter(m => s.length > 1).map(m => m.index));
    for (const ch of s) {
        const u = signs.has(i) ? null : TCVN3.get(byteOf(ch));
        i += ch.length;
        out += u ? (upper ? u.toUpperCase() : u) : ch;
    }
    return upper ? out.toUpperCase() : out;
}

/* ---------- VNI: chữ gốc + byte dấu đứng sau ---------- */
const C = { circ: '\u0302', breve: '\u0306', grave: '\u0300', acute: '\u0301', hook: '\u0309', tilde: '\u0303', dot: '\u0323' };
const VNI_MARKS = {
    'â': [C.circ], 'ê': [C.breve], 'ù': [C.acute], 'ø': [C.grave], 'û': [C.hook], 'õ': [C.tilde], 'ï': [C.dot],
    'á': [C.circ, C.acute], 'à': [C.circ, C.grave], 'å': [C.circ, C.hook], 'ã': [C.circ, C.tilde], 'ä': [C.circ, C.dot],
    'é': [C.breve, C.acute], 'è': [C.breve, C.grave], 'ú': [C.breve, C.hook], 'ü': [C.breve, C.tilde], 'ë': [C.breve, C.dot],
};
for (const [k, v] of Object.entries({ ...VNI_MARKS })) VNI_MARKS[k.toUpperCase()] = v;
const VNI_LETTERS = {
    'ô': 'ơ', 'ö': 'ư', 'ñ': 'đ', 'í': 'í', 'ì': 'ì', 'æ': 'ỉ', 'ó': 'ĩ', 'ò': 'ị', 'î': 'ỵ',
    'Ô': 'Ơ', 'Ö': 'Ư', 'Ñ': 'Đ', 'Í': 'Í', 'Ì': 'Ì', 'Æ': 'Ỉ', 'Ó': 'Ĩ', 'Ò': 'Ị', 'Î': 'Ỵ',
};
const VOWEL_BASE = /[aeiouyAEIOUY]/;
/* Dấu mũ chỉ hợp với a/e/o, dấu trăng chỉ với a. */
const fits = (base, marks) => {
    const b = base.normalize('NFD')[0].toLowerCase();
    if (marks.includes(C.breve)) return b === 'a';
    if (marks.includes(C.circ)) return 'aeo'.includes(b);
    return true;
};

export function decodeVni(s, { upper = false } = {}) {
    const out = [];
    for (const raw of String(s).normalize('NFC')) { // "â" gõ rời (a + dấu mũ) vẫn phải nhận ra là một mã VNI
        const ch = String.fromCodePoint(byteOf(raw));
        const prev = out[out.length - 1];
        const marks = VNI_MARKS[ch];
        if (marks && prev && VOWEL_BASE.test(prev.normalize('NFD')[0]) && fits(prev, marks)) {
            out[out.length - 1] = (prev.normalize('NFD') + marks.join('')).normalize('NFC');
            continue;
        }
        out.push(VNI_LETTERS[ch] || ch);
    }
    const r = out.join('');
    return upper ? r.toUpperCase() : r;
}

/* ---------- Phông Symbol (Adobe Symbol encoding) ---------- */
const SYMBOL = {
    0x22: '∀', 0x24: '∃', 0x27: '∋', 0x2A: '∗', 0x2D: '−', 0x40: '≅',
    0x41: 'Α', 0x42: 'Β', 0x43: 'Χ', 0x44: 'Δ', 0x45: 'Ε', 0x46: 'Φ', 0x47: 'Γ', 0x48: 'Η', 0x49: 'Ι', 0x4A: 'ϑ',
    0x4B: 'Κ', 0x4C: 'Λ', 0x4D: 'Μ', 0x4E: 'Ν', 0x4F: 'Ο', 0x50: 'Π', 0x51: 'Θ', 0x52: 'Ρ', 0x53: 'Σ', 0x54: 'Τ',
    0x55: 'Υ', 0x56: 'ς', 0x57: 'Ω', 0x58: 'Ξ', 0x59: 'Ψ', 0x5A: 'Ζ', 0x5C: '∴', 0x5E: '⊥', 0x5F: '_', 0x60: '‾',
    0x61: 'α', 0x62: 'β', 0x63: 'χ', 0x64: 'δ', 0x65: 'ε', 0x66: 'φ', 0x67: 'γ', 0x68: 'η', 0x69: 'ι', 0x6A: 'ϕ',
    0x6B: 'κ', 0x6C: 'λ', 0x6D: 'μ', 0x6E: 'ν', 0x6F: 'ο', 0x70: 'π', 0x71: 'θ', 0x72: 'ρ', 0x73: 'σ', 0x74: 'τ',
    0x75: 'υ', 0x76: 'ϖ', 0x77: 'ω', 0x78: 'ξ', 0x79: 'ψ', 0x7A: 'ζ', 0x7E: '∼',
    0xA1: 'ϒ', 0xA2: '′', 0xA3: '≤', 0xA4: '⁄', 0xA5: '∞', 0xA6: 'ƒ', 0xA7: '♣', 0xA8: '♦', 0xA9: '♥', 0xAA: '♠',
    0xAB: '↔', 0xAC: '←', 0xAD: '↑', 0xAE: '→', 0xAF: '↓', 0xB0: '°', 0xB1: '±', 0xB2: '″', 0xB3: '≥', 0xB4: '×',
    0xB5: '∝', 0xB6: '∂', 0xB7: '•', 0xB8: '÷', 0xB9: '≠', 0xBA: '≡', 0xBB: '≈', 0xBC: '…', 0xBD: '|', 0xBE: '—',
    0xC0: 'ℵ', 0xC1: 'ℑ', 0xC2: 'ℜ', 0xC3: '℘', 0xC4: '⊗', 0xC5: '⊕', 0xC6: '∅', 0xC7: '∩', 0xC8: '∪', 0xC9: '⊃',
    0xCA: '⊇', 0xCB: '⊄', 0xCC: '⊂', 0xCD: '⊆', 0xCE: '∈', 0xCF: '∉', 0xD0: '∠', 0xD1: '∇', 0xD5: '∏', 0xD6: '√',
    0xD7: '⋅', 0xD8: '¬', 0xD9: '∧', 0xDA: '∨', 0xDB: '⇔', 0xDC: '⇐', 0xDD: '⇑', 0xDE: '⇒', 0xDF: '⇓',
    0xE0: '◊', 0xE1: '⟨', 0xE5: '∑', 0xE6: '(', 0xE7: '', 0xE8: '', 0xE9: '[', 0xEA: '', 0xEB: '', 0xEC: '{', 0xED: '', 0xEE: '', 0xEF: '',
    0xF1: '⟩', 0xF2: '∫', 0xF3: '∫', 0xF4: '', 0xF5: '', 0xF6: ')', 0xF7: '', 0xF8: '', 0xF9: ']', 0xFA: '', 0xFB: '', 0xFC: '}', 0xFD: '', 0xFE: '',
};
/* Ngoặc lớn ghép từ nhiều mảnh (⎛⎜⎝): chỉ mảnh trên cùng thành ngoặc thường, mảnh giữa và dưới bỏ đi để không bị "((". */

export function decodeSymbol(s) {
    let out = '';
    for (const ch of s) {
        const b = byteOf(ch);
        out += b in SYMBOL ? SYMBOL[b] : b < 0x80 ? String.fromCharCode(b) : ch;
    }
    return out;
}

/* Phông Wingdings: dấu đầu dòng, dấu tích. */
const DINGBAT = { 0x6C: '●', 0x6E: '■', 0x6F: '□', 0x71: '□', 0x76: '❖', 0xA7: '▪', 0xA8: '□', 0xD8: '➢', 0xE0: '→', 0xE8: '➔', 0xF0: '⇨', 0xFB: '✗', 0xFC: '✓', 0xFD: '☒', 0xFE: '☑' };
const decodeDingbat = s => [...s].map(ch => /\s/.test(ch) ? ch : DINGBAT[byteOf(ch)] || '•').join('');

/*
 * Ký tự vùng riêng U+F020–F0FF trong văn bản thường: thường là phông Symbol bị mất bảng mã.
 * Riêng dấu đầu dòng và dấu tích đứng một mình là của Wingdings (Symbol đọc nhầm thành ♣ ¬ }).
 */
export function fixPrivateUse(s) {
    return s.replace(/(^|\n)(\s*)[\uF06C\uF06E\uF076\uF0A7\uF0B7\uF0D8\uF0E8\uF0FC](?=\s)/g, '$1$2•')
        .replace(/(?<=^|\s)[\uF0A7\uF0A8\uF0D8\uF0E8\uF0FB\uF0FC\uF0FE](?=\s|$)/g, ch => DINGBAT[ch.charCodeAt(0) - 0xF000]).replace(/[\uF020-\uF0FF]/g, ch => {
        const b = ch.charCodeAt(0) - 0xF000;
        return SYMBOL[b] ?? (b < 0x80 ? String.fromCharCode(b) : ch);
    });
}

/* ---------- Nhận diện phông theo tên ---------- */
export function fontKind(name) {
    const n = String(name || '').replace(/^[A-Z]{6}\+/, '').trim();
    // .VnTime, .VnArial, VnTimeH-Bold… ; đuôi H là phông chữ in hoa (.VnTimeH).
    if (/^\.?Vn[A-Z0-9]/.test(n)) return { enc: 'tcvn3', upper: /H$/.test(n.split(/[,-]/)[0]) };
    if (/^VNI[-_ ]/i.test(n)) return { enc: 'vni', upper: false };
    if (/^Symbol(PS|Std)?(MT)?$|^Symbol(PS|Std)?(MT)?[-,]/i.test(n)) return { enc: 'symbol' };
    if (/^(Wingdings|Webdings)/i.test(n)) return { enc: 'symbol', dingbat: true };
    return null;
}

export function decodeByFont(s, kind) {
    if (!kind) return s;
    if (kind.enc === 'tcvn3') return decodeTcvn3(s, kind);
    if (kind.enc === 'vni') return decodeVni(s, kind);
    if (kind.enc === 'symbol') return kind.dingbat ? decodeDingbat(s) : decodeSymbol(s);
    return s;
}

/* Chữ Việt chỉ có trong Unicode (ngoài Latin-1) hoặc dấu tổ hợp rời: phông cũ 1 byte không thể sinh ra các ký tự này. */
const VN_EXT = /[\u0102\u0103\u0110\u0111\u0128\u0129\u0168\u0169\u01A0\u01A1\u01AF\u01B0\u1EA0-\u1EF9\u0300-\u0323]/;
/* Ký tự phông cũ hay dùng nhưng không phải chữ Việt, cũng không phải ký hiệu thường gặp (° ± × ÷). */
const LEGACY_ONLY = /[¡¢¤¥¦§¨©ª«¬®¯µ¶¸¹»¼¾ÄÅÆÇËÎÏÐÑÖØÛÜÞßäåæçëîïðñöøûüþÿ\uF0A1-\uF0FE]/;

/* Chữ ghi bằng phông cũ có thật là mã cũ không? true / false / null (chưa đủ căn cứ). */
export function isLegacyText(text, kind) {
    const s = String(text || '');
    if (VN_EXT.test(s)) return false;
    const a = vnScore(s).good, b = vnScore(decodeByFont(s, kind)).good;
    if (a !== b) return b > a;
    return LEGACY_ONLY.test(s) ? true : null;
}

/*
 * File có thể khai báo phông .VnTime/VNI nhưng chữ bên trong đã là Unicode (PDF có ToUnicode, Word dán chữ mới vào style cũ).
 * Từng mẩu chữ quá ngắn để biết ("cã" là "có" hay đúng là "cã"?), nên gom chữ của cả phông trong toàn file rồi mới quyết định.
 */
export function createFontJudge({ fallback }) {
    const samples = new Map(), verdicts = new Map();
    const legacy = kind => kind && (kind.enc === 'tcvn3' || kind.enc === 'vni');
    return {
        add(font, text) { if (legacy(fontKind(font))) samples.set(font, (samples.get(font) || '') + ' ' + text); },
        /* near: chữ cùng phông ở gần (cả đoạn văn), đáng tin hơn chữ ở xa vì một file có thể trộn hai loại. */
        decode(font, text, near = text) {
            const kind = fontKind(font);
            if (!legacy(kind)) return decodeByFont(text, kind);
            if (VN_EXT.test(text)) return text;
            if (!verdicts.has(font)) verdicts.set(font, isLegacyText(samples.get(font) || '', kind));
            return (isLegacyText(near, kind) ?? verdicts.get(font) ?? fallback) ? decodeByFont(text, kind) : text;
        },
    };
}

/* Áp fn cho phần nằm ngoài công thức $...$; \$ là ký hiệu tiền tệ, không mở hay đóng công thức. */
export function mapOutsideMath(md, fn) {
    return String(md).split(/((?<!\\)\$(?:\\[\s\S]|[^$\\])+\$)/).map((seg, i) => i % 2 ? seg : fn(seg)).join('');
}

/* Chữ trong ô bảng Markdown: | trong công thức ghi là \vert (\| của LaTeX là ‖), ngoài công thức ghi là \|. */
export function escapeCell(text) {
    return String(text).replace(/\s*\n\s*/g, ' ').split(/((?<!\\)\$(?:\\[\s\S]|[^$\\])+\$)/)
        .map((seg, i) => i % 2 ? seg.replace(/\\\|/g, '\\Vert ').replace(/\|/g, '\\vert ').replace(/ \$$/, '$') : seg.replace(/\|/g, '\\|')).join('');
}

/* ---------- Nhận diện không cần tên phông: chấm điểm "giống âm tiết tiếng Việt" ---------- */
const VN_VOWELS = 'aàáảãạăằắẳẵặâầấẩẫậeèéẻẽẹêềếểễệiìíỉĩịoòóỏõọôồốổỗộơờớởỡợuùúủũụưừứửữựyỳýỷỹỵ';
const SYL = new RegExp(`^(ngh|ng|nh|ch|gh|gi|kh|ph|th|tr|qu|[bcdđghklmnpqrstvx])?[${VN_VOWELS}]{1,3}(ng|nh|ch|[cmnpt])?$`);
const TONES = /[\u0300\u0301\u0303\u0309\u0323]/g;
/* Cụm nguyên âm hợp lệ (đã bỏ dấu) để loại các bản giải mã sai kiểu "taứi", "hieọn". */
const NUCLEI = new Set(('a e i o u y ai ao au ay eo eu ia ie iu oa oe oi oo ua ue ui uo uu uy ye ' +
    'ieu yeu oai oay oeo uay uoi uou uya uye uyu').split(' '));
const plainVn = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

export function vnScore(text) {
    let good = 0, words = 0;
    for (const w of String(text).normalize('NFC').match(/[^\s\d.,;:!?()[\]{}"'“”‘’\-–—/\\|=+*<>%$#@&^_~`]+/g) || []) {
        words++;
        const casing = w === w.toLowerCase() || w === w.toUpperCase() || w[0] + w.slice(1).toLowerCase() === w;
        const lw = w.toLowerCase();
        const m = casing && SYL.exec(lw);
        if (!m || (lw.normalize('NFD').match(TONES) || []).length > 1) continue;
        let nuc = plainVn(lw.slice((m[1] || '').length, lw.length - (m[2] || '').length));
        if (m[1] === 'gi' && !nuc) nuc = 'i';
        if (NUCLEI.has(nuc)) good++;
    }
    return { good, words };
}

/* Thử giải mã theo TCVN3 và VNI, chọn cách cho nhiều âm tiết tiếng Việt hợp lệ hơn hẳn bản gốc. */
export function autoDecode(text) {
    const s = String(text || '');
    if (!VN_EXT.test(s)) return decodeStretch(s);
    // Đã có chữ Việt Unicode: giữ nguyên các từ đó, chỉ xét những quãng chữ nằm giữa chúng.
    let enc = null;
    const out = s.split(/(\S+)/).reduce((acc, w, i) => {
        const keep = i % 2 === 1 && VN_EXT.test(w);
        const last = acc[acc.length - 1];
        if (last && last.keep === keep) last.t += w; else acc.push({ keep, t: w });
        return acc;
    }, []).map(p => { if (p.keep) return p.t; const r = decodeStretch(p.t); enc ||= r.enc; return r.text; }).join('');
    return { text: out, enc };
}
/* Phông in hoa .VnTimeH gõ "CH¦¥NG", "Tµi": chữ thường có dấu hiển thị thành chữ hoa. Từ toàn chữ hoa thì đổi cả dấu sang hoa. */
function tcvn3Caps(s) {
    const t = decodeTcvn3(s);
    if (!/[a-z]/.test(s) && /[A-Z].*[A-Z]/s.test(s)) return t.toUpperCase();
    return t.replace(/[\p{L}\p{M}]+/gu, w => !/[a-z]/.test(w) && /[A-Z].*[A-Z]/.test(w) ? w.toUpperCase() : w);
}
function decodeStretch(s) {
    if (!/[\u00A0-\u00FF\uF0A0-\uF0FF]/.test(s)) return { text: s, enc: null };
    const base = vnScore(s).good;
    let best = { text: s, enc: null, good: base };
    for (const [enc, fn] of [['tcvn3', decodeTcvn3], ['tcvn3', tcvn3Caps], ['vni', decodeVni]]) {
        const t = fn(s);
        const g = vnScore(t).good;
        if (g > best.good) best = { text: t, enc, good: g };
    }
    if (best.enc && best.good >= base + 2 && best.good >= base * 1.3) return { text: best.text, enc: best.enc };
    return { text: s, enc: null };
}

/* Chuẩn hoá cuối: dấu tổ hợp rời → chữ dựng sẵn, chữ ghép ﬁ ﬂ → fi fl, khoảng trắng lạ. */
export function normalizeText(s) {
    return String(s || '')
        .replace(/[\uFB00-\uFB06]/g, ch => ch.normalize('NFKC'))
        .replace(/[\u00A0\u2007\u202F]/g, ' ')
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
        .replace(/\u00AD/g, '')
        .normalize('NFC');
}
