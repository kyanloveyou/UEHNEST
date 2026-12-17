'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/finance');
const R = require('../src/retrieval');
const G = require('../src/grade');
const P = require('../src/pipelines');

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('NPV / IRR khớp kết quả tính tay', () => {
    // -1000 + 400/1.1 + 400/1.1^2 + 400/1.1^3 = -5.2592...
    near(F.npv(0.1, [-1000, 400, 400, 400]), -5.259203606311015, 1e-9);
    const r = F.irr([-1000, 400, 400, 400]);
    near(F.npv(r.irr, [-1000, 400, 400, 400]), 0, 1e-7);
    near(r.irr, 0.09701, 1e-4);
    assert.throws(() => F.npv(10, [-1, 2]), /thập phân/);
    assert.throws(() => F.irr([100, 200]), /âm và số dương/);
});

test('PV / FV / PMT nhất quán với nhau', () => {
    const pv = F.pv(0.08, 10, 1000);
    near(pv, 6710.081399, 1e-5);
    near(F.pmt(0.08, 10, pv), 1000, 1e-9);
    near(F.fv(0.05, 3, 0, 1000), 1157.625, 1e-9);
    near(F.pv(0.1, 1, 0, 110), 100, 1e-9);
    near(F.pv(0.1, 3, 100, 0, 'begin'), F.pv(0.1, 3, 100) * 1.1, 1e-9);
});

test('Hoàn vốn thường và có chiết khấu', () => {
    near(F.payback([-1000, 400, 400, 400]).years, 2.5, 1e-12);
    assert.equal(F.payback([-1000, 400, 400, 400], 0.1).years, null);
});

test('calc an toàn, không chạy code lạ', () => {
    near(F.calc('(1+12%)^3 - 1'), 0.404928, 1e-9);
    near(F.calc('sqrt(16) + round(2.345, 2) * 2'), 8.7, 1e-9);
    near(F.calc('-2^2'), -4);
    assert.throws(() => F.calc('process.exit(1)'), /Hàm không hỗ trợ|Ký tự/);
    assert.throws(() => F.calc('1/0'), /Chia cho 0/);
    const bad = F.safeRunTool('calc', { expression: 'constructor' });
    assert.equal(bad.ok, false);
});

test('Tìm tài liệu: khớp cả câu hỏi không dấu', () => {
    const idx = R.buildIndex([
        { id: 'd1', title: 'Chương 5: Thẩm định dự án', source: 'GT TCDN tr.112', content: 'NPV là hiện giá thuần của dòng tiền dự án.\n\nDự án được chấp nhận khi NPV > 0.' },
        { id: 'd2', title: 'Chương 7: Chi phí vốn', source: 'GT TCDN tr.180', content: 'WACC là chi phí sử dụng vốn bình quân có trọng số.' },
    ]);
    assert.equal(R.search(idx, 'hien gia thuan la gi')[0].docId, 'd1');
    assert.equal(R.search(idx, 'chi phí vốn bình quân')[0].docId, 'd2');
    assert.equal(R.search(idx, 'giá cổ phiếu Apple hôm nay').length, 0);
});

test('Chấm đáp án: trắc nghiệm, số kiểu Việt/Anh, phần trăm', () => {
    assert.equal(G.gradeAnswer('...\nĐÁP ÁN CUỐI: B', 'B').verdict, 'dung');
    assert.equal(G.gradeAnswer('ĐÁP ÁN CUỐI: Chọn (C)', 'b').verdict, 'sai');
    assert.equal(G.gradeAnswer('ĐÁP ÁN CUỐI: NPV = -5,26 triệu', '-5.259').verdict, 'dung');
    assert.equal(G.gradeAnswer('ĐÁP ÁN CUỐI: 1.234.567 đồng', '1,234,567').verdict, 'dung');
    assert.equal(G.gradeAnswer('ĐÁP ÁN CUỐI: IRR ≈ 9,70%', '0.097').verdict, 'dung');
    assert.equal(G.gradeAnswer('ĐÁP ÁN CUỐI: IRR ≈ 12%', '9.7%').verdict, 'sai');
    assert.equal(G.gradeAnswer('không có dòng cuối', '').verdict, 'khong_ro');
});

test('Soát số tự nhẩm: số không có nguồn bị đánh dấu', () => {
    const ok = G.auditNumbers('NPV = -5,2592 [S1]; IRR = 9,70%', { allowedText: 'đầu tư 1000, thu 400', toolValues: [-5.259203606, 0.0970102] });
    assert.deepEqual(ok, []);
    const bad = G.auditNumbers('NPV = 123,45', { allowedText: 'đầu tư 1000', toolValues: [-5.2592] });
    assert.deepEqual(bad, ['123,45']);
});

/* Giả lập Gemini để kiểm vòng gọi công cụ mà không cần mạng/key. */
test('Cột B: gọi công cụ, ghi nguồn, không trả lời khi thiếu tài liệu', async () => {
    const idx = R.buildIndex([{ id: 'd1', title: 'Thẩm định dự án', source: 'GT TCDN tr.112', content: 'Công thức NPV: tổng CF_t/(1+r)^t, dự án đáng làm khi NPV dương.' }]);
    const seen = [];
    const gen = async body => {
        seen.push(body);
        const last = body.contents[body.contents.length - 1];
        if (last.parts[0].functionResponse) {
            const v = last.parts[0].functionResponse.response.result.value;
            return { candidates: [{ content: { role: 'model', parts: [{ text: `Bước 1: NPV = ${v.toFixed(4)} [S1]\n\nĐÁP ÁN CUỐI: ${v.toFixed(2)}` }] } }] };
        }
        return { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'npv', args: { rate: 0.1, cashflows: [-1000, 400, 400, 400] } }, thoughtSignature: 'sig' }] } }] };
    };
    const out = await P.runGrounded({ gen, question: 'Tính NPV dự án đầu tư 1000, thu 400 mỗi năm trong 3 năm, r = 10%', index: idx, subjectName: 'TCDN' });
    assert.equal(out.toolCalls.length, 1);
    assert.equal(out.toolCalls[0].ok, true);
    assert.match(out.answer, /-5\.2592 \[S1\]/);
    assert.deepEqual(out.suspiciousNumbers, []);
    assert.equal(out.sources[0].tag, 'S1');
    assert.equal(seen[1].contents[1].parts[0].thoughtSignature, 'sig', 'phải trả lại thoughtSignature cho Gemini');
    assert.equal(G.gradeAnswer(out.answer, '-5.26').verdict, 'dung');

    let called = false;
    const none = await P.runGrounded({ gen: async () => { called = true; }, question: 'Thủ đô nước Pháp?', index: idx, subjectName: 'TCDN' });
    assert.equal(none.refused, true);
    assert.equal(called, false);
});
