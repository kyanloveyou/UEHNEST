import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../giasuai/onthi.js';
import * as L from '../../giasuai/luyen.js';
import { register } from 'node:module';
import { QUESTIONS } from '../../giasuai/chuongvimo.js';

register('data:text/javascript,' + encodeURIComponent(`export const resolve=(s,c,n)=>n(s.startsWith('./lib/')&&c.parentURL.includes('/giasuai/')?new URL('../baocaomentor/lib/'+s.slice(6),c.parentURL).href:s,c)`));
const S = await import('../../giasuai/sinhde.js');

const bank = T.buildBank({ chapters: [{ name: 'Chương 1', questions: QUESTIONS }] }), ids = [...bank.q.keys()], day = '2026-12-29';

test('gợi ý loại dần đáp án sai, chừa lại hai lựa chọn', () => {
    for (const q of bank.q.values()) {
        const order = L.hintOrder(q);
        assert.equal(order.length, 2);
        assert.ok(!order.includes(q.correct));
    }
});
test('đúng nhờ gợi ý không được tính là đã vá', () => {
    const plan = T.newPlan('Vi mô');
    T.record(plan, ids[0], false, '2026-12-28', 1, { chosen: 0 });
    T.record(plan, ids[0], true, day, 2, { sure: L.sureAfterHints(2) });
    assert.ok(plan.q[ids[0]].w && !plan.q[ids[0]].f);
    T.record(plan, ids[1], false, day, 3, { sure: L.sureAfterHints(0), chosen: 0 });
    assert.equal(T.quadrant(plan.q[ids[1]]), 'gap');
    assert.deepEqual(new Set(L.pickHintSet(plan, bank, 2)), new Set([ids[0], ids[1]]));
});
test('chặn gợi ý AI làm lộ đáp án', () => {
    const q = { kind: 'mcq', options: ['Lượng cầu giảm', 'Cầu giảm', 'Cung tăng', 'Cung giảm'], correct: 0, why: [] };
    assert.ok(L.leaksAnswer('Khi giá tăng thì lượng cầu giảm.', q));
    assert.ok(L.leaksAnswer('Bạn nên chọn B nhé', q));
    assert.ok(!L.leaksAnswer('Hãy phân biệt trượt dọc đường cầu với dịch chuyển đường cầu.', q));
});
test('thẻ nhớ rõ giãn dần, chưa nhớ quay về ngày mai', () => {
    const plan = T.newPlan('Vi mô'), id = L.dueCards(plan, bank, day)[0];
    assert.equal(L.rateCard(plan, id, 2, day).due, '2026-12-30');
    assert.equal(L.rateCard(plan, id, 2, '2026-12-30').due, '2027-01-02');
    assert.ok(!L.dueCards(plan, bank, '2026-12-31', 99).includes(id));
    assert.equal(L.dueCards(plan, bank, '2027-01-02')[0], id);
    assert.equal(L.rateCard(plan, id, 0, '2027-01-02').due, '2027-01-03');
});
test('gộp thẻ từ hai máy, giữ lần đánh giá mới hơn', () => {
    const a = { ...T.newPlan('x', 1), upd: 5, cards: { p: { b: 1, due: day, at: 5 }, r: { b: 2, due: day, at: 1 } } }, b = { ...T.newPlan('x', 1), upd: 9, cards: { p: { b: 3, due: day, at: 2 } } };
    const m = T.mergePlans(a, b);
    assert.equal(m.cards.p.b, 1); assert.equal(m.cards.r.b, 2);
    assert.ok(!('cards' in T.mergePlans(T.newPlan('x', 1), T.newPlan('x', 2))));
});
test('bài tìm chỗ hiểu nhầm có đúng một lời khớp', () => {
    const tasks = L.reasonTasks(T.newPlan('x'), bank, 50);
    assert.ok(tasks.length >= 40);
    for (const t of tasks) { assert.equal(t.choices[t.answer], t.q.why[t.pick]); assert.equal(new Set(t.choices).size, 3); assert.notEqual(t.pick, t.q.correct); }
});
test('báo cáo tốc độ tách sai vì vội và sai vì chưa nắm', () => {
    const r = L.paceReport([{ ok: true, sec: 90 }, { ok: false, sec: 10 }, { ok: false, sec: 100 }, { ok: true, sec: 40 }]);
    assert.deepEqual([r.right, r.average, r.slow.length, r.rushed.length, r.stuck.length, r.finish], [2, 60, 1, 1, 1, 50]);
    assert.equal(L.clock(75), '1:15');
});
test('ước lượng điểm cần đủ câu và luôn nằm trong thang 10', () => {
    const plan = T.newPlan('x');
    ids.slice(0, 19).forEach(id => T.record(plan, id, true, day, 1, { sure: T.SURE }));
    assert.equal(L.forecast(plan, bank).point, undefined);
    T.record(plan, ids[19], false, day, 1, { sure: T.SURE });
    const f = L.forecast(plan, bank);
    assert.equal(f.point, 9.5); assert.ok(f.low < 9.5 && f.high <= 10 && f.low >= 0);
    assert.match(L.sureAdvice(f.levels), /khớp/);
    plan.q[ids[0]].h = 1;
    assert.equal(L.forecast(plan, bank).levels[0].n, 19);
    T.record(plan, ids[0], true, day, 2, { sure: T.SURE });
    assert.equal(L.forecast(plan, bank).levels[0].n, 20);
});
test('tờ ôn xếp điểm mù lên đầu, bỏ câu đã nắm', () => {
    const plan = T.newPlan('x');
    T.record(plan, ids[0], true, day, 1, { sure: T.SURE }); T.record(plan, ids[1], true, day, 2, { sure: T.GUESS });
    T.record(plan, ids[2], false, day, 3, { sure: T.GUESS, chosen: 0 }); T.record(plan, ids[3], false, day, 4, { sure: T.SURE, chosen: 0 });
    assert.deepEqual(L.reviewSheet(plan, bank).map(x => x.kind), ['trap', 'gap', 'lucky']);
});

const source = 'Khi giá trần thấp hơn giá cân bằng, thị trường xảy ra tình trạng thiếu hụt hàng hóa. ' + 'Nội dung khác. '.repeat(20);
const raw = (over = {}) => ({ cau: 'Giá trần thấp hơn giá cân bằng gây ra gì?', dap_an: ['Thiếu hụt', 'Dư thừa', 'Không đổi', 'Cung tăng'], dung: 0, giai_thich: ['a', 'b', 'c', 'd'], trich: 'thị trường xảy ra tình trạng thiếu hụt hàng hóa', ...over });
const reply = o => ({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(o) }] }, finishReason: 'STOP' }] });
test('bỏ câu AI bịa trích dẫn, trùng đáp án hoặc sai định dạng', () => {
    const list = [raw(), raw({ cau: 'Câu 2', trich: 'đoạn này không hề có trong tài liệu' }), raw({ cau: 'Câu 3', dap_an: ['a', 'A', 'b', 'c'] }), raw({ cau: 'Câu 4', dung: 7 }), raw()];
    const out = S.readMade({ cau_hoi: list }, source);
    assert.equal(out.length, 1);
    assert.equal(out[0].options[out[0].correct], 'Thiếu hụt'); assert.equal(out[0].why[out[0].correct], 'a');
    assert.equal(S.readMade({ cau_hoi: [raw()] }, source, ['Giá trần thấp hơn giá cân bằng gây ra gì']).length, 0);
    assert.deepEqual(S.readMade(null, source), []);
});
test('chỉ giữ câu mà lượt giải lại ra cùng đáp án', async () => {
    const calls = [];
    const gen = async body => {
        const text = body.contents[0].parts[0].text; calls.push(text);
        if (calls.length === 1) return reply({ cau_hoi: [raw(), raw({ cau: 'Câu khác về giá trần?' })] });
        const k = Number(text.split('CÂU HỎI:')[1].split('\n1. ')[0].match(/\((\d)\) Thiếu hụt/)[1]);
        return reply({ tra_loi: [{ so: 0, chon: k, mo_ho: false }, { so: 1, chon: 0, mo_ho: true }] });
    };
    const r = await S.makeQuiz({ gen, source, n: 2 });
    assert.equal(r.questions.length, 1); assert.equal(r.dropped, 1);
    assert.ok(!calls[1].includes('giai_thich'));
    await assert.rejects(S.makeQuiz({ gen: async () => reply({ cau_hoi: [] }), source }), /Chưa soạn được/);
});
test('cắt tài liệu dài ở cuối dòng', () => {
    const s = S.cutSource(('dòng chữ '.repeat(10) + '\n').repeat(600));
    assert.ok(s.cut && s.text.length <= S.MAX_SOURCE && /dòng chữ ?$/.test(s.text));
});
