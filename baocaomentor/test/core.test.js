/* Cùng bộ test với mentor-backend/test/core.test.js vì hai bên dùng chung logic. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../lib/finance.js';
import * as R from '../lib/retrieval.js';
import * as G from '../lib/grade.js';
import { texToPlain, latexToPlain } from '../lib/textfix.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('Tìm nguồn: chữ có dấu trùng từ đệm và từ viết tắt vẫn tìm được', () => {
    const idx = R.buildIndex([
        'Tài chính doanh nghiệp nghiên cứu tài sản và báo cáo.', 'Giá cổ phiếu và cổ tức phụ thuộc cung cầu.',
        'NPV và WACC là công cụ thẩm định dự án.', 'Lãi suất danh nghĩa.', 'Tỷ giá hối đoái.', 'Rủi ro hệ thống.',
    ].map((content, i) => ({ id: String(i), title: 'Nguồn ' + i, content })));
    const top = q => R.search(idx, q)[0]?.docId;
    for (const q of ['tài chính', 'tài sản', 'báo cáo', 'tai chinh']) assert.equal(top(q), '0', q);
    for (const q of ['cổ phiếu', 'cổ tức', 'cung cầu', 'co phieu']) assert.equal(top(q), '1', q);
    for (const q of ['NPV', 'wacc', 'NPV là gì', 'giải thích NPV giúp mình']) assert.equal(top(q), '2', q);
    // Khớp mỗi một từ thường, hoặc chỉ khớp từ đệm: vẫn coi là không liên quan.
    assert.equal(R.search(idx, 'giá vàng hôm nay').length, 0);
    assert.equal(R.search(idx, 'thủ đô nước Pháp là gì').length, 0);
    assert.equal(R.search(idx, 'là và của').length, 0);
    // Từ có ở mọi đoạn (IDF gần 0) vẫn tìm được.
    const all = R.buildIndex(Array.from({ length: 30 }, (_, i) => ({ id: 'x' + i, title: 'T', content: 'tài chính ' + i })));
    assert.ok(R.search(all, 'tài chính').length > 0);
});

test('Chấm số: không lệch 100 lần, không gộp hai số, sai số đúng như đã đặt', () => {
    const v = (a, e, tol) => G.gradeAnswer('ĐÁP ÁN CUỐI: ' + a, e, tol).verdict;
    assert.equal(v('1000', '10'), 'sai');
    assert.equal(v('0.1', '10'), 'sai');
    assert.equal(v('0,5%', '50%'), 'sai');
    assert.equal(v('0.006', '0.001'), 'sai');
    assert.equal(v('0.104', '0.1', 0), 'sai');
    for (const [a, e] of [['12%', '0.12'], ['0,12', '12%'], ['12%', '12'], ['$12,5\\%$', '12.5%'], ['1 234 567 đồng', '1.234.567'], ['0', '0']]) assert.equal(v(a, e), 'dung', a + ' / ' + e);
    assert.deepEqual(G.extractNumbers('100, 200').map(n => n.value), [100, 200]);
    assert.deepEqual(G.extractNumbers('Câu 1\n200').map(n => n.value), [1, 200]);
    assert.deepEqual(G.extractNumbers('−1.234,5').map(n => n.value), [-1234.5]);
});

test('Chấm chữ: phủ định và khớp một phần', () => {
    const v = (a, e) => G.gradeAnswer('ĐÁP ÁN CUỐI: ' + a, e).verdict;
    for (const a of ['Không chấp nhận dự án', 'Không nên chấp nhận dự án', 'Từ chối, không chấp nhận dự án']) assert.equal(v(a, 'Chấp nhận dự án'), 'sai', a);
    assert.equal(v('Không tăng', 'Tăng'), 'sai');
    assert.equal(v('Tăng', 'Không tăng'), 'sai');
    assert.equal(v('Chi phí', 'Chi phí cơ hội'), 'khong_ro');
    for (const a of ['Chấp nhận dự án', 'chap nhan du an', 'Chấp nhận dự án vì NPV không âm', 'Không, nên chấp nhận dự án']) assert.equal(v(a, 'Chấp nhận dự án'), 'dung', a);
    assert.equal(v('Doanh thu không tăng', 'Không tăng'), 'dung');
});

test('Tài chính: từ chối tham số trống hoặc số nhập nhằng', () => {
    for (const bad of [null, '', false, [], 'abc']) assert.throws(() => F.npv(bad, [-100, 120]), F.ToolError);
    assert.throws(() => F.npv(0.1, ['-1000', '1,500']), /hàng nghìn/);
    near(F.npv('0,1', ['-1.000.000', '1.234.567,5']), -1000000 + 1234567.5 / 1.1, 1e-6);
    near(F.npv('0.125', ['-1,000.5', '1200']), -1000.5 + 1200 / 1.125, 1e-9);
    // Tham số không bắt buộc bằng null thì bỏ qua như trước.
    near(F.pv(0.1, 1, null, 110), 100, 1e-9);
});

test('IRR: nghiệm kép, hai nghiệm sát nhau, ưu tiên nghiệm dương, ngoài khoảng cũ', () => {
    near(F.irr([-1, 2.01, -1.010025]).irr, 0.005, 1e-6);
    const two = F.irr([-1, 1.092 + 1.098, -1.092 * 1.098]).allRoots;
    assert.equal(two.length, 2); near(two[0], 0.092, 1e-7); near(two[1], 0.098, 1e-7);
    const m = F.irr([-1, 2.4, -1.35]);
    near(m.irr, 0.5, 1e-9); assert.equal(m.allRoots.length, 2);
    near(F.irr([-1, 20]).irr, 19, 1e-8);
    near(F.irr([-100, 0.5]).irr, -0.995, 1e-9);
    near(F.irr([-100, 110]).irr, 0.1, 1e-9);
    assert.equal(F.irr([-100, 100]).irr.toFixed(6), '0.000000');
});

test('Hoàn vốn: sai số dấu phẩy động và dòng tiền đặc biệt', () => {
    near(F.payback([-1, ...Array(10).fill(0.1)]).years, 10, 1e-9);
    assert.equal(F.payback([100, 50]).years, 0);
    near(F.payback([0, -100, 50, 50]).years, 3, 1e-12);
    assert.match(F.payback([-100, 150, -100]).note, /lại âm/);
});

test('Hai bản finance / grade / retrieval giống nhau về logic', () => {
    const body = p => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r/g, '').split('\n')
        .filter(l => !/^(\/\* Bản ES module|'use strict'|import |const \{ stripDiacritics \} = require|export \{|module\.exports)/.test(l)).join('\n').trim();
    for (const n of ['finance', 'grade', 'retrieval']) assert.equal(body('../lib/' + n + '.js'), body('../../mentor-backend/src/' + n + '.js'), n);
});

test('Công thức viết dở không làm treo hay lỗi', () => {
    for (const s of ['\\sqrt[\\sqrt[x', '\\sqrt[3{x}', '\\sqrt[', 'x\\', '\\frac\\', 'x^\\', 'x_\\', '\\left\\', '\\\n', '\\frac{a', '{', '}']) assert.equal(typeof texToPlain(s), 'string', s);
    assert.equal(texToPlain('\\sqrt[3]{x}'), '³√x');
    assert.equal(texToPlain('\\sqrt{x}'), '√x');
});

test('Bản chữ thường giữ nguyên ký hiệu tiền tệ, mã và URL', () => {
    for (const s of ['Giá $100 và giảm còn $80', '`echo $a + $b`', 'https://example.com?a=$1&b=$2', '```\n$x^2$\n```']) assert.equal(latexToPlain(s), s);
    assert.equal(latexToPlain('Giá \\$100, lãi $r^{2}$ và \\(x_{1}\\)'), 'Giá $100, lãi r² và x₁');
    assert.equal(latexToPlain('$$\\frac{a}{b}$$'), 'a/b');
    assert.equal(latexToPlain('biến$CF_{t}$abc'), 'biếnCFₜabc');
});

test('Đáp án cuối: in đậm, xuống dòng, chữ có dấu dạng tách rời', () => {
    for (const t of ['**ĐÁP ÁN CUỐI**: 12', '**ĐÁP ÁN CUỐI:** 12', '**ĐÁP ÁN CUỐI: 12**', '__Đáp án cuối cùng__ : 12', '**ĐÁP ÁN CUỐI:**\n\n12', 'ĐÁP ÁN CUỐI: 12'.normalize('NFD')]) assert.deepEqual(G.finalAnswer('Bước 1: 99\n' + t), { text: '12', explicit: true }, t);
    assert.equal(G.finalAnswer('dòng 1\ndòng 2').explicit, false);
});

test('Trắc nghiệm: chữ thường, loại trừ, nhiều phương án', () => {
    const g = (a, e) => G.gradeAnswer('ĐÁP ÁN CUỐI: ' + a, e);
    for (const a of ['B', 'b', '(b)', 'b)', 'B. Chi phí vốn của công ty A', 'Chọn b', 'Đáp án đúng là B', 'Không phải A mà là B', 'A sai nên chọn B', 'B vì NPV dương', 'Loại A, loại C, chọn B']) assert.equal(g(a, 'B').got, 'B', a);
    assert.equal(g('b', 'B').verdict, 'dung');
    assert.equal(g('A và C', 'A').verdict, 'khong_ro');
    assert.equal(g('Chấp nhận dự án', 'A').verdict, 'khong_ro');
    assert.equal(g('a dua theo số đông', 'A').verdict, 'khong_ro');
});

test('Đáp án chuẩn nhiều số: khớp đủ mới đúng', () => {
    const v = a => G.gradeAnswer('ĐÁP ÁN CUỐI: ' + a, 'NPV = 100; IRR = 12%').verdict;
    assert.equal(v('NPV = 100, IRR = 12%'), 'dung');
    assert.equal(v('IRR 0,12 và NPV 100'), 'dung');
    assert.equal(v('NPV = 100, IRR = 15%'), 'khong_ro');
    assert.equal(v('NPV = 70, IRR = 15%'), 'sai');
});
