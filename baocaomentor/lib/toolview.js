/*
 * Hiển thị phép tính cho người đọc: đổi lệnh gọi công cụ ({"expression": "4158 / 1.1"}) thành công thức LaTeX hoặc câu chữ.
 */

/* Biểu thức của công cụ calc → LaTeX. Cùng cú pháp với calc() trong finance.js; viết sai cú pháp thì trả null. */
export function exprToTex(expression) {
    const src = String(expression ?? '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/[\u00a0\u2007\u2009\u202f\r\n]/g, ' ');
    let i = 0;
    // p: độ ưu tiên (1 cộng trừ, 2 nhân, 3 phân số/luỹ thừa, 4 số hoặc hàm)
    const node = (tex, p) => ({ tex, p });
    const wrap = (n, min) => n.p < min ? '\\left(' + n.tex + '\\right)' : n.tex;
    const peek = () => { while (src[i] === ' ' || src[i] === '\t') i++; return src[i]; };
    const fail = () => { throw new SyntaxError('expr'); };
    const need = c => { if (peek() !== c) fail(); i++; };
    const power = (a, b) => node(wrap(a, 4) + '^{' + b.tex + '}', 3);
    function add() {
        let v = mul();
        for (let c = peek(); c === '+' || c === '-'; c = peek()) { i++; const r = mul(); v = node(v.tex + ' ' + c + ' ' + (c === '-' || r.neg ? wrap(r, 2) : r.tex), 1); }
        return v;
    }
    function mul() {
        let v = unary();
        for (let c = peek(); c === '*' || c === '/'; c = peek()) {
            i++; const r = unary();
            v = c === '/' ? node('\\dfrac{' + v.tex + '}{' + r.tex + '}', 3) : node(wrap(v, 2) + ' \\times ' + wrap(r, 2), 2);
        }
        return v;
    }
    function unary() {
        const c = peek();
        if (c === '-') { i++; return { ...node('-' + wrap(unary(), 2), 1), neg: true }; }
        if (c === '+') { i++; return unary(); }
        const base = postfix();
        if (peek() === '^') { i++; return power(base, unary()); }
        return base;
    }
    function postfix() {
        let v = atom();
        while (peek() === '%') { i++; v = node(wrap(v, 4) + '\\%', 3); }
        return v;
    }
    function atom() {
        if (peek() === '(') { i++; const v = add(); need(')'); return v; }
        const rest = src.slice(i);
        const m = /^(\d+(?:\.\d+)?|\.\d+)(?:e([+-]?\d+))?/i.exec(rest);
        if (m) { i += m[0].length; return m[2] ? node(m[1] + ' \\times 10^{' + Number(m[2]) + '}', 2) : node(m[1], 4); }
        const f = /^[a-z][a-z0-9]*/i.exec(rest);
        if (!f) fail();
        i += f[0].length;
        const name = f[0].toLowerCase();
        if (name === 'pi') return node('\\pi', 4);
        if (name === 'e') return node('e', 4);
        need('(');
        const args = [];
        if (peek() !== ')') { args.push(add()); while (peek() === ',') { i++; args.push(add()); } }
        need(')');
        if (!args.length) fail();
        const all = args.map(a => a.tex).join(';\\ ');
        switch (name) {
            case 'sqrt': return node('\\sqrt{' + all + '}', 4);
            case 'exp': return node('e^{' + all + '}', 3);
            case 'pow': if (args.length !== 2) fail(); return power(args[0], args[1]);
            case 'abs': return node('\\left\\lvert ' + all + '\\right\\rvert', 4);
            case 'ln': return node('\\ln\\left(' + all + '\\right)', 3);
            case 'log10': return node('\\log_{10}\\left(' + all + '\\right)', 3);
            case 'min': case 'max': return node('\\' + name + '\\left(' + all + '\\right)', 3);
            case 'round': return node('\\operatorname{round}\\left(' + all + '\\right)', 3);
            default: return fail();
        }
    }
    try { const v = add(); return peek() === undefined ? v.tex : null; } catch (e) { if (e instanceof SyntaxError) return null; throw e; }
}

const NAMES = {
    npv: 'Giá trị hiện tại ròng (NPV)', irr: 'Tỷ suất hoàn vốn nội bộ (IRR)', pv: 'Giá trị hiện tại (PV)', fv: 'Giá trị tương lai (FV)',
    pmt: 'Khoản trả đều mỗi kỳ (PMT)', payback: 'Thời gian hoàn vốn',
};
const FIELDS = { rate: 'lãi suất', nper: 'số kỳ', pmt: 'khoản đều mỗi kỳ', pv: 'giá trị hiện tại', fv: 'giá trị tương lai', cashflows: 'dòng tiền', when: 'thời điểm trả' };
const isNum = v => typeof v === 'number' && Number.isFinite(v);
export function showNum(v) {
    if (!isNum(v)) return String(v);
    return String(Number(v !== 0 && Math.abs(v) < 0.001 ? v.toPrecision(6) : v.toFixed(6)));
}
const percent = v => isNum(v) ? showNum(v * 100) + '%' : String(v);

function argsText(args) {
    return Object.entries(args).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => {
        const val = k === 'rate' ? percent(v)
            : k === 'when' ? (v === 'begin' || v === 1 ? 'đầu kỳ' : 'cuối kỳ')
                : Array.isArray(v) ? v.map((x, t) => 'năm ' + t + ': ' + showNum(x)).join(', ') : showNum(v);
        return (FIELDS[k] || k) + ' ' + val;
    }).join('; ');
}
const calcMd = expression => { const tex = exprToTex(expression); return tex ? '$' + tex + '$' : '`' + String(expression ?? '').replace(/`/g, "'") + '`'; };

/* Một lần gọi công cụ → { call, result } để in trong bảng (call là Markdown, result là chữ thường). */
export function describeCall({ name, args = {}, ok, result = {}, error }) {
    const call = name === 'calc' ? calcMd(args.expression) : (NAMES[name] || name) + ': ' + argsText(args);
    if (!ok) return { call, result: error || 'Lỗi tính toán' };
    const r = result || {};
    const main = 'irr' in r ? percent(r.irr) : 'years' in r ? (r.years === null ? 'Không hoàn vốn' : showNum(r.years) + ' năm') : showNum(r.value);
    const roots = r.allRoots?.length > 1 ? ' (các nghiệm: ' + r.allRoots.map(percent).join(', ') + ')' : '';
    return { call, result: main + roots + (r.note ? '. ' + r.note : '') };
}

/* Tham số của công cụ nào đó? Trả về Markdown dễ đọc, không phải thì null. */
function argsToMd(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const inner = o.args || o.arguments || o.parameters;
    if (typeof o.name === 'string' && inner) return argsToMd(inner);
    const keys = Object.keys(o);
    if (keys.length === 1 && typeof o.expression === 'string') return calcMd(o.expression);
    if (keys.every(k => k in FIELDS) && (Array.isArray(o.cashflows) || 'nper' in o)) return '(' + argsText(o) + ')';
    return null;
}

function objectEnd(s, start) {
    let depth = 0, str = false;
    for (let i = start; i < s.length; i++) {
        const c = s[i];
        if (str) { if (c === '\\') i++; else if (c === '"') str = false; }
        else if (c === '"') str = true;
        else if (c === '{') depth++;
        else if (c === '}' && !--depth) return i + 1;
    }
    return -1;
}

function replaceCalls(text) {
    let out = '', rest = text;
    for (let from = 0; ;) {
        const at = rest.slice(from).search(/\{\s*"/);
        if (at < 0) return out + rest;
        const start = from + at, end = objectEnd(rest, start);
        let md = null;
        if (end > 0) { try { md = argsToMd(JSON.parse(rest.slice(start, end))); } catch { /* không phải JSON: giữ nguyên */ } }
        if (!md) { from = start + 1; continue; }
        let before = rest.slice(0, start), after = rest.slice(end);
        const fn = /(?:^|[^\w])((?:npv|irr|pv|fv|pmt|payback|calc)\s*\(\s*)$/.exec(before); // calc({...})
        if (fn && /^\s*\)/.test(after)) { before = before.slice(0, -fn[1].length); after = after.replace(/^\s*\)/, ''); }
        if (/`\s*$/.test(before) && /^\s*`/.test(after)) { before = before.replace(/`\s*$/, ''); after = after.replace(/^\s*`/, ''); }
        // Dấu $ dính liền chữ hoặc số thì không được nhận là công thức.
        if (/[\w$]$/.test(before)) before += ' ';
        if (/^[\w$]/.test(after)) after = ' ' + after;
        out += before + md; rest = after; from = 0;
    }
}

/* AI đôi khi chép nguyên lệnh gọi công cụ vào bài giải: đổi thành công thức. Mọi phần khác giữ nguyên. */
export function cleanToolText(answer) {
    return String(answer ?? '').split(/(^[ \t]*`{3}[^\n]*\n[\s\S]*?\n[ \t]*`{3}[ \t]*$)/m).map((part, i) => {
        if (i % 2 === 0) return replaceCalls(part);
        const body = part.trim().split('\n').slice(1, -1).join('\n');
        const md = replaceCalls(body);
        return md !== body && !/[{}]\s*"|"\s*[:}]/.test(md) ? md : part; // chỉ bỏ khung mã khi cả khung là lệnh gọi công cụ
    }).join('');
}
