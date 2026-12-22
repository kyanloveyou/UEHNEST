import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exprToTex, describeCall, cleanToolText } from '../lib/toolview.js';
import { calc, safeRunTool } from '../lib/finance.js';
import { runDeep } from '../lib/ai.js';
import { buildIndex } from '../lib/retrieval.js';

const EX = '4158 / (1.1) + 5239.08 / (1.1^2) + 6601.2408 / (1.1^3)';
const TEX = '$\\dfrac{4158}{1.1} + \\dfrac{5239.08}{1.1^{2}} + \\dfrac{6601.2408}{1.1^{3}}$';

test('biểu thức → LaTeX', () => {
    assert.equal('$' + exprToTex(EX) + '$', TEX);
    for (const [e, t] of [['(1+0.1)^3', '\\left(1 + 0.1\\right)^{3}'], ['10-(3-2)', '10 - \\left(3 - 2\\right)'], ['2*(3+4)', '2 \\times \\left(3 + 4\\right)'], ['(-2)^2', '\\left(-2\\right)^{2}'], ['-2^2', '-2^{2}'], ['1000*12%', '1000 \\times 12\\%'], ['sqrt(2+2)', '\\sqrt{2 + 2}']]) assert.equal(exprToTex(e), t, e);
    for (const bad of ['', '1+', '(1', '2 3', 'foo(1)', 'alert', null]) assert.equal(exprToTex(bad), null, String(bad));
});

/* Đọc ngược LaTeX về biểu thức rồi tính: giá trị phải bằng calc() của biểu thức gốc. */
const back = t => {
    t = t.replace(/\\left|\\right/g, '').replace(/\\times/g, '*').replace(/\\%/g, '%');
    for (let p = ''; p !== t;) { p = t; t = t.replace(/\\dfrac\{([^{}]*)\}\{([^{}]*)\}/g, '(($1)/($2))').replace(/\\sqrt\{([^{}]*)\}/g, 'sqrt($1)').replace(/\^\{([^{}]*)\}/g, '^($1)'); }
    return t;
};
test('LaTeX giữ nguyên giá trị phép tính (2.000 biểu thức ngẫu nhiên)', () => {
    let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
    const gen = d => {
        if (d === 0 || rnd(5) === 0) return String(1 + rnd(9)) + (rnd(4) ? '' : '.5');
        const a = gen(d - 1), b = gen(d - 1);
        return ['(' + a + '+' + b + ')', a + '-' + b, '(' + a + '-' + b + ')', a + '*' + b, a + '/' + b, '(' + a + ')/(' + b + ')', '-' + a, '(-' + a + ')', '(' + a + ')^2', a + '%', 'sqrt(abs(4))*' + a, a + '+' + b][rnd(12)];
    };
    let n = 0;
    for (let k = 0; k < 2000; k++) {
        const e = gen(4); let v;
        try { v = calc(e); } catch { continue; }
        const t = exprToTex(e);
        const w = calc(back(t.replace(/\\left\\lvert 4\\right\\rvert/g, '4')));
        assert.ok(Math.abs(v - w) <= 1e-9 * Math.max(1, Math.abs(v)), e + ' → ' + t);
        n++;
    }
    assert.ok(n > 1000, 'đủ mẫu: ' + n);
});

test('lệnh gọi công cụ lẫn trong bài giải thành công thức', () => {
    const j = '{"expression": "' + EX + '"}', B = '`', F = B + B + B;
    for (const t of [j, B + j + B, 'calc(' + j + ')', B + 'calc(' + j + ')' + B, '{"name": "calc", "args": ' + j + '}', F + 'json\n' + j + '\n' + F]) assert.equal(cleanToolText(t), TEX, t);
    assert.equal(cleanToolText('PV:' + j + 'là'), 'PV:' + TEX + ' là');
    assert.equal(cleanToolText(j + ' rồi ' + j), TEX + ' rồi ' + TEX);
    assert.equal(cleanToolText('{"rate": 0.1, "cashflows": [-1000, 600, 600]}'), '(lãi suất 10%; dòng tiền năm 0: -1000, năm 1: 600, năm 2: 600)');
    assert.equal(cleanToolText('{"expression": "2 +"}'), B + '2 +' + B);
});

test('nội dung khác giữ nguyên', () => {
    for (const t of ['$\\frac{CF_t}{(1+r)^t}$ [S1]', '{"a": 1}', '{"expression": "1+1"', '{"expression": "1", "b": 2}', '```json\n{"a": 1}\n```', 'a { "b', '']) assert.equal(cleanToolText(t), t);
    assert.equal(cleanToolText(undefined), '');
});

test('bảng phép tính: tên gọi và kết quả dễ đọc', () => {
    const d = (name, args) => describeCall({ name, args, ...safeRunTool(name, args) });
    assert.deepEqual(d('calc', { expression: EX }), { call: TEX, result: '13069.428099' });
    assert.deepEqual(d('irr', { cashflows: [-100, 110] }), { call: 'Tỷ suất hoàn vốn nội bộ (IRR): dòng tiền năm 0: -100, năm 1: 110', result: '10%' });
    assert.equal(d('payback', { cashflows: [-100, 50, 100] }).result, '1.5 năm');
    assert.match(d('payback', { cashflows: [-100, 50] }).result, /^Không hoàn vốn/);
    assert.match(d('calc', { expression: '1/0' }).result, /Chia cho 0/);
});

test('runDeep trả bài giải đã làm sạch', async () => {
    const index = buildIndex([{ id: 'd', title: 'NPV', content: 'NPV là hiện giá thuần của dự án.' }]);
    const gen = async () => ({ candidates: [{ content: { parts: [{ text: 'Bước 1: {"expression": "1/1.1"}' }] }, finishReason: 'STOP' }] });
    assert.equal((await runDeep({ gen, question: 'NPV', index })).answer, 'Bước 1: $\\dfrac{1}{1.1}$');
});
