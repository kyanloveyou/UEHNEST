import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../giasuai/onthi.js';
import * as G from '../../giasuai/giang.js';

const q = (n, extra = {}) => ({ question: `Câu ${n}: Nội dung câu hỏi số ${n}?`, options: ['A. đúng ' + n, 'B. sai ' + n, 'C. khác ' + n], correctIndex: 0, rationales: [`Vì đây là giải thích đủ dài cho câu số ${n}.`, 'Sai vì nhầm', ''], ...extra });
const subject = (chapters = 4, per = 12) => ({ chapters: Array.from({ length: chapters }, (_, c) => ({ name: 'Chương ' + (c + 1), questions: Array.from({ length: per }, (_, i) => q(c * 100 + i)) })) });
let seed = 1; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const D = '2026-12-25', bank = T.buildBank(subject());

test('Ngày: cộng, trừ, qua năm, ngày không có thật', () => {
    assert.equal(T.addDays('2026-12-31', 1), '2027-01-01'); assert.equal(T.dayGap('2026-12-25', '2027-01-08'), 14);
    assert.ok(!T.validDay('2026-02-30')); assert.ok(!T.validDay('')); assert.ok(T.validDay('2028-02-29'));
    assert.equal(T.dayOf(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('Đọc câu hỏi: bỏ câu không rõ đáp án, bỏ tự luận dài, câu trùng chỉ tính một lần', () => {
    assert.equal(T.readQuestion(q(1, { correctIndex: 9 })), null);
    assert.equal(T.readQuestion({ question: 'x', type: 'fill-in', exactAnswer: 'dài '.repeat(20) }), null);
    assert.equal(T.readQuestion({ question: 'x', type: 'fill-in', exactAnswer: '12,5' }).kind, 'fill');
    const it = T.readQuestion({ question: 'x?', options: [{ text: 'a' }, { text: 'b', isCorrect: true, rationale: 'vì b' }] });
    assert.equal(T.answerOf(it), 'b'); assert.equal(T.whyOf(it), 'vì b');
    const b = T.buildBank({ chapters: [{ name: 'X', questions: [q(1), q(1), null] }, { name: 'Y', questions: [q(1), q(2)] }] });
    assert.equal(b.q.size, 2); assert.deepEqual(b.chapters.map(c => c.ids.length), [1, 1]); assert.equal(b.skipped, 1);
    // Hai câu tiếng Việt khác nhau mà bỏ dấu giống nhau vẫn là hai câu.
    assert.notEqual(T.readQuestion(q(1, { question: 'Cầu là gì?' })).id, T.readQuestion(q(1, { question: 'Câu là gì?' })).id);
});

test('Chấm câu điền số: các cách ghi giống nhau', () => {
    for (const [u, e] of [['1.234,5', '1234.5'], ['1,234.5', '1234,5'], ['12,50', '12.5'], ['800', '800 triệu'], ['1000', '1.000'], ['-5', '−5'], ['  NPV ', 'npv'], ['1 000', '1000']]) assert.ok(T.sameAnswer(u, e), `${u} = ${e}`);
    for (const [u, e] of [['', '0'], ['801', '800'], ['800 tỷ', '800 triệu'], ['abc', 'npv'], ['5', '-5'], ['12,5', '125']]) assert.ok(!T.sameAnswer(u, e), `${u} ≠ ${e}`);
});

test('Luật vá: đúng lại cùng ngày chưa tính, ngày khác mới tính, sai lại thì hở lại', () => {
    const p = T.newPlan('M'), id = [...bank.q.keys()][0];
    T.record(p, id, false, D); T.record(p, id, true, D);
    assert.equal(T.summary(p, bank).open, 1); assert.equal(T.summary(p, bank).fixed, 0);
    T.record(p, id, true, T.addDays(D, 1));
    assert.deepEqual([T.summary(p, bank).open, T.summary(p, bank).fixed], [0, 1]);
    T.record(p, id, false, T.addDays(D, 4)); assert.deepEqual([T.summary(p, bank).open, T.summary(p, bank).fixed], [1, 0]);
});

test('Chẩn đoán phủ nhiều chương, không lặp câu', () => {
    const big = T.buildBank(subject(14, 5)), ids = T.pickExam(T.newPlan('M'), big, T.diagSize(big), rand);
    assert.equal(ids.length, 14); assert.equal(new Set(ids.map(i => big.q.get(i).ch)).size, 14);
    assert.equal(T.diagSize(bank), 10); assert.equal(T.diagSize(T.buildBank(subject(1, 4))), 4); assert.equal(T.diagSize(T.buildBank({})), 0);
});

test('Màu chương: xanh cần đủ bằng chứng và không còn câu hở', () => {
    const p = T.newPlan('M'), ids = bank.chapters[0].ids, level = () => T.chapterStats(p, bank)[0].level;
    assert.equal(level(), 'new');
    ids.slice(0, 4).forEach(i => T.record(p, i, true, D)); assert.equal(level(), 'yellow');
    T.record(p, ids[4], true, D); assert.equal(level(), 'green');
    T.record(p, ids[5], false, D); assert.equal(level(), 'yellow');
    ids.slice(6, 12).forEach(i => T.record(p, i, false, D)); assert.equal(level(), 'red');
});

test('Gói ôn: đủ số câu, có câu cần vá, không hỏi lại câu vừa làm hôm nay, ưu tiên chương yếu', () => {
    const p = T.newPlan('M'); p.exam = T.addDays(D, 10);
    const [c0, c1] = bank.chapters;
    c0.ids.slice(0, 6).forEach(i => T.record(p, i, false, D)); c1.ids.slice(0, 6).forEach(i => T.record(p, i, true, D));
    const today = T.buildPack(p, bank, D, rand), next = T.buildPack(p, bank, T.addDays(D, 1), rand);
    assert.equal(today.ids.length, 14); assert.equal(new Set(today.ids).size, 14); assert.ok(today.ids.every(i => !p.q[i]));
    assert.equal(next.gaps, 6); assert.equal(next.ids.length, 14);
    assert.ok(T.packChapters(today, bank)[0].i !== 1 && today.ids.some(i => bank.q.get(i).ch === 0));
    p.exam = T.addDays(D, 2); bank.chapters[2].ids.forEach(i => T.record(p, i, false, D));
    assert.equal(T.buildPack(p, bank, T.addDays(D, 1), rand).gaps, 10); // sát ngày thi: 70% gói là câu từng sai
});

test('Gói ôn: làm liên tục tới ngày thi vẫn vá hết và không treo khi hết câu', () => {
    const p = T.newPlan('M'); p.exam = T.addDays(D, 14); let day = D;
    for (let k = 0; k < 14; k++, day = T.addDays(day, 1)) for (const id of T.buildPack(p, bank, day, rand).ids) T.record(p, id, !!p.q[id] || rand() > 0.4, day);
    const s = T.summary(p, bank); assert.equal(s.seen, 48); assert.equal(s.open, 0); assert.ok(s.fixed > 5);
    for (const id of bank.q.keys()) T.record(p, id, true, day);
    assert.equal(T.buildPack(p, bank, day, rand).ids.length, 0);
});

test('Đọc nhanh không lộ đáp án của câu sắp hỏi', () => {
    const p = T.newPlan('M'), k = T.buildPack(p, bank, D, rand), r = T.quickRead(k, bank, 3, rand);
    assert.equal(r.length, 3); assert.ok(r.every(x => !k.ids.includes(x.id)));
});

test('Câu sai cũ: nhập một lần, vào được gói ngay hôm nay', () => {
    const p = T.newPlan('M'), raws = subject().chapters[0].questions.slice(0, 5);
    assert.equal(T.importMistakes(p, [...raws, null, q(999)], bank, D), 5); assert.equal(T.importMistakes(p, raws, bank, D), 0);
    const k = T.buildPack(p, bank, D, rand); assert.equal(k.gaps, 5);
    T.record(p, k.ids.find(i => p.q[i]?.w), true, D); assert.equal(T.summary(p, bank).fixed, 0);
});

test('Lịch dự kiến: ngày cuối là thi, trước đó là đề đo', () => {
    const p = T.newPlan('M'); p.exam = T.addDays(D, 3);
    assert.deepEqual(T.outline(p, bank, D).map(x => x.kind), ['study', 'study', 'test', 'exam']);
    p.exam = D; assert.deepEqual(T.outline(p, bank, D).map(x => x.kind), ['exam']);
    p.exam = T.addDays(D, -1); assert.deepEqual(T.outline(p, bank, D), []);
    p.exam = T.addDays(D, 90); assert.equal(T.outline(p, bank, D).length, 7);
});

test('Lưu: gộp hai máy theo câu làm sau, mất mạng vẫn còn bản trên máy', async () => {
    const mem = new Map(), storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }, docs = new Map(); let down = false, errs = 0;
    const F = { doc: (_, ...p) => p.join('/'), getDoc: async r => { if (down) throw Error('mạng'); return { exists: () => docs.has(r), data: () => docs.get(r) }; }, setDoc: async (r, d) => { if (down) throw Error('mạng'); docs.set(r, d); } };
    const mk = st => T.createPlanStore({ F, db: 0, appId: 'app', uid: 'u', storage: st, onError: () => errs++ }), s = mk(storage), [a, b] = [...bank.q.keys()];
    assert.equal(await s.load('M'), null);
    const p = T.newPlan('M', 1); T.record(p, a, false, D, 10); await s.save(p);
    assert.ok(docs.has('artifacts/app/users/u/mistakes/onthi_M'));
    down = true; T.record(p, b, true, D, 30); await s.save(p); assert.equal(errs, 1);
    assert.ok((await s.load('M')).q[b]); down = false;
    const other = mk({ getItem: () => null, setItem: () => { throw Error('đầy'); } }), p2 = await other.load('M');
    assert.ok(!p2.q[b]); T.record(p2, a, true, T.addDays(D, 1), 40); await other.save(p2);
    const m = await s.load('M'); assert.ok(m.q[b]); assert.ok(m.q[a].f);
});

/* ---- Giảng lại ---- */
test('Giảng lại: đọc câu trả lời của AI, bỏ nguồn bịa, chê sai mà không có nguồn thì hạ mức', () => {
    const src = G.chapterSources(bank, 0, rand); assert.equal(src.length, 12); assert.equal(src[0].tag, 'S1');
    const t = o => G.parseTurn(JSON.stringify({ nhan_xet: 'sai', phan_hoi: 'Sai ở chỗ này [S1].', trich: ['S1', 'S99'], hoi_tiep: 'Vì sao?', xong: false, ...o }), src);
    assert.equal(t().verdict, 'sai'); assert.deepEqual(t().cites.map(s => s.tag), ['S1']); assert.equal(t().say, 'Sai ở chỗ này.');
    assert.equal(t({ trich: ['S99'] }).verdict, 'thieu'); assert.ok(t({ trich: ['S99'] }).unsure);
    assert.throws(() => G.parseTurn('xin chào', src)); assert.throws(() => G.parseTurn('{}', src, true));
    assert.equal(G.parseTurn('```json\n{"hoi_tiep":"Hỏi?"}\n```', src, true).ask, 'Hỏi?');
});

test('Giảng lại: lượt lỗi không lưu vào hội thoại nên gửi lại không bị lặp', async () => {
    const src = G.chapterSources(bank, 0, rand), sent = []; let bad = false;
    const gen = async body => { sent.push(body); return { candidates: [{ content: { parts: [{ text: bad ? 'hỏng' : JSON.stringify({ nhan_xet: 'dung', phan_hoi: 'ok', trich: ['S2'], hoi_tiep: 'Tiếp?', xong: true }) }] } }] }; };
    const b = G.createAiBrain({ gen, subject: 'M', chapter: 'C', sources: src });
    await b.start(); bad = true; await assert.rejects(b.reply('abc')); bad = false; const r = await b.reply('abc');
    assert.equal(sent.at(-1).contents.length, 3); assert.ok(r.done); assert.match(sent[0].systemInstruction.parts[0].text, /\[S12\]/);
});

test('Giảng lại không AI và câu kiểm tra: không hỏi lại câu đã lộ đáp án', async () => {
    const src = G.chapterSources(bank, 0, rand), b = G.createSelfBrain({ sources: src });
    assert.match((await b.start()).ask, /Đáp án là/); await b.reply(''); await b.reply(''); assert.ok((await b.reply('')).done);
    const shown = new Set(src.slice(0, 3).map(s => s.id)), ids = G.pickChecks(bank, 0, shown, [], 3, rand);
    assert.equal(ids.length, 3); assert.ok(ids.every(i => !shown.has(i) && bank.q.get(i).ch === 0));
    const data = subject(); data.chapters[0].questions[7].question = 'Thặng dư tiêu dùng đo bằng gì?';
    const b2 = T.buildBank(data); assert.equal(G.pickChecks(b2, 0, new Set(), ['mình chưa rõ thặng dư tiêu dùng'], 1, rand)[0], b2.chapters[0].ids[7]);
});
