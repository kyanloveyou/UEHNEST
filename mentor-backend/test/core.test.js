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

test('AI bị chặn hoặc cạn vòng gọi công cụ thì báo lỗi, không trả câu trống', async () => {
    const idx = R.buildIndex([{ id: 'd', title: 'NPV', content: 'NPV là hiện giá thuần.' }]);
    const blocked = async () => ({ candidates: [{ finishReason: 'SAFETY' }] });
    await assert.rejects(P.runGeneral({ gen: blocked, question: 'x' }), /SAFETY/);
    await assert.rejects(P.runGrounded({ gen: blocked, question: 'NPV', index: idx, subjectName: 'TCDN' }), /SAFETY/);
    await assert.rejects(P.runTranscribe({ gen: blocked, mimeType: 'image/png', dataBase64: 'AAAA' }), /SAFETY/);
    const loop = async () => ({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'calc', args: { expression: '1+1' } } }] } }] });
    await assert.rejects(P.runGrounded({ gen: loop, question: 'NPV', index: idx, subjectName: 'TCDN', maxToolRounds: 2 }), /2 lần/);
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
