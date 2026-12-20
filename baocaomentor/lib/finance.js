/* Bản ES module của mentor-backend/src/finance.js (giữ hai bản giống nhau về logic). */
/*
 * Các hàm tài chính dùng làm "công cụ" cho AI ở cột UEHNEST.
 * AI không tự nhẩm: mọi con số phải đi qua các hàm dưới đây.
 * Quy ước: lãi suất ở dạng thập phân (10% = 0.1), giá trị tiền dương (không dùng quy ước dấu của Excel),
 * dòng tiền cashflows[0] nằm ở thời điểm t = 0 (không chiết khấu).
 */

class ToolError extends Error {}

function num(v, name) {
    const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
    if (!Number.isFinite(n)) throw new ToolError(`Tham số ${name} không phải số hợp lệ`);
    return n;
}

function rateArg(v, name = 'rate') {
    const r = num(v, name);
    if (r <= -1) throw new ToolError(`${name} phải lớn hơn -1`);
    if (r > 1) throw new ToolError(`${name} phải ở dạng thập phân (vd 12% = 0.12), nhận được ${r}`);
    return r;
}

function flows(v) {
    if (!Array.isArray(v) || v.length < 2) throw new ToolError('cashflows phải là mảng có ít nhất 2 phần tử');
    if (v.length > 500) throw new ToolError('cashflows quá dài');
    return v.map((x, i) => num(x, `cashflows[${i}]`));
}

function npv(rate, cashflows) {
    const r = rateArg(rate);
    const cf = flows(cashflows);
    return cf.reduce((s, c, t) => s + c / Math.pow(1 + r, t), 0);
}

function irr(cashflows) {
    const cf = flows(cashflows);
    const hasPos = cf.some(c => c > 0), hasNeg = cf.some(c => c < 0);
    if (!hasPos || !hasNeg) throw new ToolError('Dòng tiền phải có cả số âm và số dương thì mới có IRR');
    let signChanges = 0;
    for (let i = 1, prev = Math.sign(cf[0]); i < cf.length; i++) {
        const s = Math.sign(cf[i]);
        if (s !== 0) { if (prev !== 0 && s !== prev) signChanges++; prev = s; }
    }
    const f = r => cf.reduce((s, c, t) => s + c / Math.pow(1 + r, t), 0);
    // Quét tìm khoảng đổi dấu rồi chia đôi: ổn định hơn Newton với dòng tiền xấu.
    const grid = [];
    for (let r = -0.99; r <= 10; r += (r < 1 ? 0.01 : 0.1)) grid.push(Number(r.toFixed(4)));
    const roots = [];
    for (let i = 1; i < grid.length; i++) {
        let a = grid[i - 1], b = grid[i], fa = f(a), fb = f(b);
        if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue;
        if (fa === 0) { roots.push(a); continue; }
        if (fa * fb > 0) continue;
        for (let k = 0; k < 200; k++) {
            const m = (a + b) / 2, fm = f(m);
            if (fa * fm <= 0) { b = m; fb = fm; } else { a = m; fa = fm; }
            if (Math.abs(b - a) < 1e-12) break;
        }
        roots.push((a + b) / 2);
    }
    if (!roots.length) throw new ToolError('Không tìm được IRR trong khoảng -99% đến 1000%');
    const uniq = roots.filter((x, i) => i === 0 || Math.abs(x - roots[i - 1]) > 1e-7);
    return {
        irr: uniq.length === 1 ? uniq[0] : uniq.reduce((best, x) => Math.abs(x) < Math.abs(best) ? x : best),
        allRoots: uniq,
        note: signChanges > 1 || uniq.length > 1 ? 'Dòng tiền đổi dấu nhiều lần, có thể có nhiều IRR' : undefined,
    };
}

function whenArg(w) {
    if (w === undefined || w === null || w === '' || w === 'end' || w === 0) return 0;
    if (w === 'begin' || w === 1) return 1;
    throw new ToolError("when chỉ nhận 'end' (cuối kỳ) hoặc 'begin' (đầu kỳ)");
}

function nperArg(v) {
    const n = num(v, 'nper');
    if (n <= 0 || n > 1000) throw new ToolError('nper phải trong khoảng (0, 1000]');
    return n;
}

function pv(rate, nper, pmt = 0, fv = 0, when) {
    const r = rateArg(rate), n = nperArg(nper), p = num(pmt, 'pmt'), f = num(fv, 'fv'), w = whenArg(when);
    if (r === 0) return p * n + f;
    const ann = p * (1 - Math.pow(1 + r, -n)) / r * (1 + r * w);
    return ann + f / Math.pow(1 + r, n);
}

function fv(rate, nper, pmt = 0, pv0 = 0, when) {
    const r = rateArg(rate), n = nperArg(nper), p = num(pmt, 'pmt'), v = num(pv0, 'pv'), w = whenArg(when);
    if (r === 0) return p * n + v;
    const ann = p * (Math.pow(1 + r, n) - 1) / r * (1 + r * w);
    return ann + v * Math.pow(1 + r, n);
}

function pmt(rate, nper, pv0 = 0, fv0 = 0, when) {
    const r = rateArg(rate), n = nperArg(nper), v = num(pv0, 'pv'), f = num(fv0, 'fv'), w = whenArg(when);
    if (r === 0) return (v + f) / n;
    // Khoản trả đều để trả hết pv và (hoặc) tích lũy đủ fv.
    const fromPv = v * r / (1 - Math.pow(1 + r, -n));
    const fromFv = f * r / (Math.pow(1 + r, n) - 1);
    return (fromPv + fromFv) / (1 + r * w);
}

function payback(cashflows, rate) {
    const cf = flows(cashflows);
    const r = rate === undefined || rate === null || rate === '' ? null : rateArg(rate);
    const d = cf.map((c, t) => r === null ? c : c / Math.pow(1 + r, t));
    let cum = 0;
    for (let t = 0; t < d.length; t++) {
        const prev = cum;
        cum += d[t];
        if (t > 0 && prev < 0 && cum >= 0) return { years: t - 1 + (-prev) / d[t], discounted: r !== null };
    }
    return { years: null, discounted: r !== null, note: 'Không hoàn vốn trong thời gian của dòng tiền' };
}

/* ---- Máy tính biểu thức an toàn (không dùng eval) ---- */
const FUNCS = {
    sqrt: Math.sqrt, ln: Math.log, log10: Math.log10, exp: Math.exp, abs: Math.abs,
    min: Math.min, max: Math.max, pow: Math.pow, round: (x, d = 0) => Number(Math.round(Number(x + 'e' + d)) + 'e-' + d),
};

function calc(expression) {
    if (typeof expression !== 'string' || !expression.trim()) throw new ToolError('expression trống');
    if (expression.length > 500) throw new ToolError('expression quá dài');
    const src = expression.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
    let i = 0;
    const peek = () => { while (src[i] === ' ' || src[i] === '\t') i++; return src[i]; };
    const fail = msg => { throw new ToolError(`${msg} tại vị trí ${i} trong "${expression}"`); };
    function parseExpr() {
        let v = parseTerm();
        for (let c = peek(); c === '+' || c === '-'; c = peek()) { i++; const r = parseTerm(); v = c === '+' ? v + r : v - r; }
        return v;
    }
    function parseTerm() {
        let v = parseUnary();
        for (let c = peek(); c === '*' || c === '/'; c = peek()) {
            i++; const r = parseUnary();
            if (c === '/' && r === 0) fail('Chia cho 0');
            v = c === '*' ? v * r : v / r;
        }
        return v;
    }
    function parseUnary() {
        const c = peek();
        if (c === '-') { i++; return -parseUnary(); }
        if (c === '+') { i++; return parseUnary(); }
        return parsePow();
    }
    function parsePow() {
        let base = parsePostfix();
        if (peek() === '^') { i++; const e = parseUnary(); base = Math.pow(base, e); }
        return base;
    }
    function parsePostfix() {
        let v = parseAtom();
        while (peek() === '%') { i++; v = v / 100; }
        return v;
    }
    function parseAtom() {
        const c = peek();
        if (c === '(') {
            i++; const v = parseExpr();
            if (peek() !== ')') fail('Thiếu dấu )');
            i++; return v;
        }
        const m = /^(\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+)/i.exec(src.slice(i));
        if (m) { i += m[0].length; return Number(m[0]); }
        const f = /^[a-z][a-z0-9]*/i.exec(src.slice(i));
        if (f) {
            const name = f[0].toLowerCase(); i += f[0].length;
            if (name === 'pi') return Math.PI;
            if (name === 'e') return Math.E;
            const fn = FUNCS[name];
            if (!fn) fail(`Hàm không hỗ trợ: ${name}`);
            if (peek() !== '(') fail(`Thiếu ( sau ${name}`);
            i++;
            const args = [];
            if (peek() !== ')') {
                args.push(parseExpr());
                while (peek() === ',') { i++; args.push(parseExpr()); }
            }
            if (peek() !== ')') fail('Thiếu dấu )');
            i++;
            return fn(...args);
        }
        fail('Ký tự không hợp lệ');
    }
    const v = parseExpr();
    if (peek() !== undefined) fail('Thừa ký tự');
    if (!Number.isFinite(v)) throw new ToolError('Kết quả không hữu hạn');
    return v;
}

/* ---- Khai báo công cụ cho Gemini (function calling) ---- */
const TOOL_DECLARATIONS = [
    {
        name: 'npv',
        description: 'Giá trị hiện tại ròng. cashflows[0] là dòng tiền tại t=0 (thường âm, không chiết khấu), cashflows[t] ở cuối năm t. rate ở dạng thập phân.',
        parameters: { type: 'object', properties: { rate: { type: 'number' }, cashflows: { type: 'array', items: { type: 'number' } } }, required: ['rate', 'cashflows'] },
    },
    {
        name: 'irr',
        description: 'Tỷ suất hoàn vốn nội bộ của dòng tiền (cashflows[0] tại t=0). Trả về dạng thập phân.',
        parameters: { type: 'object', properties: { cashflows: { type: 'array', items: { type: 'number' } } }, required: ['cashflows'] },
    },
    {
        name: 'pv',
        description: 'Giá trị hiện tại của chuỗi tiền đều pmt trong nper kỳ cộng khoản fv cuối kỳ thứ nper. Giá trị dương. when = end (cuối kỳ, mặc định) hoặc begin (đầu kỳ).',
        parameters: { type: 'object', properties: { rate: { type: 'number' }, nper: { type: 'number' }, pmt: { type: 'number' }, fv: { type: 'number' }, when: { type: 'string', enum: ['end', 'begin'] } }, required: ['rate', 'nper'] },
    },
    {
        name: 'fv',
        description: 'Giá trị tương lai sau nper kỳ của chuỗi tiền đều pmt cộng khoản pv ban đầu. Giá trị dương. when = end hoặc begin.',
        parameters: { type: 'object', properties: { rate: { type: 'number' }, nper: { type: 'number' }, pmt: { type: 'number' }, pv: { type: 'number' }, when: { type: 'string', enum: ['end', 'begin'] } }, required: ['rate', 'nper'] },
    },
    {
        name: 'pmt',
        description: 'Khoản thanh toán đều mỗi kỳ để trả hết khoản vay pv và/hoặc tích lũy đủ fv sau nper kỳ. Giá trị dương. when = end hoặc begin.',
        parameters: { type: 'object', properties: { rate: { type: 'number' }, nper: { type: 'number' }, pv: { type: 'number' }, fv: { type: 'number' }, when: { type: 'string', enum: ['end', 'begin'] } }, required: ['rate', 'nper'] },
    },
    {
        name: 'payback',
        description: 'Thời gian hoàn vốn (năm) của dòng tiền. Truyền rate để tính thời gian hoàn vốn có chiết khấu.',
        parameters: { type: 'object', properties: { cashflows: { type: 'array', items: { type: 'number' } }, rate: { type: 'number' } }, required: ['cashflows'] },
    },
    {
        name: 'calc',
        description: 'Tính một biểu thức số học: + - * / ^ ( ) %, hàm sqrt, ln, log10, exp, abs, min, max, pow, round(x, d). Dùng cho MỌI phép tính khác.',
        parameters: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] },
    },
];

function runTool(name, args = {}) {
    switch (name) {
        case 'npv': return { value: npv(args.rate, args.cashflows) };
        case 'irr': return irr(args.cashflows);
        case 'pv': return { value: pv(args.rate, args.nper, args.pmt, args.fv, args.when) };
        case 'fv': return { value: fv(args.rate, args.nper, args.pmt, args.pv, args.when) };
        case 'pmt': return { value: pmt(args.rate, args.nper, args.pv, args.fv, args.when) };
        case 'payback': return payback(args.cashflows, args.rate);
        case 'calc': return { value: calc(args.expression) };
        default: throw new ToolError(`Công cụ không tồn tại: ${name}`);
    }
}

/* Chạy công cụ, không bao giờ ném lỗi ra ngoài: lỗi được trả về cho AI để nó gọi lại cho đúng. */
function safeRunTool(name, args) {
    try { return { ok: true, result: runTool(name, args) }; }
    catch (e) { return { ok: false, error: e instanceof ToolError ? e.message : 'Lỗi tính toán' }; }
}

export { npv, irr, pv, fv, pmt, payback, calc, runTool, safeRunTool, TOOL_DECLARATIONS, ToolError };
