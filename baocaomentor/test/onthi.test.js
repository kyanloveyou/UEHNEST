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

/* ---- Tưởng là biết: độ chắc ---- */
test('Độ chắc: bốn ô bản đồ, câu làm từ bản cũ không bị xếp bừa', () => {
    const p = T.newPlan('M'), ids = [...bank.q.keys()], r = (i, ok, sure, chosen) => T.record(p, ids[i], ok, D, i + 1, { sure, chosen });
    r(0, false, T.SURE, 1); r(1, false, T.GUESS, 2); r(2, true, T.UNSURE, 0); r(3, true, T.SURE, 0); T.record(p, ids[4], true, D);
    const b = T.quadrants(p, bank);
    assert.deepEqual([b.trap, b.gap, b.lucky, b.solid], [[ids[0]], [ids[1]], [ids[2]], [ids[3]]]);
    assert.equal(T.wrongPick(bank.q.get(ids[0]), p.q[ids[0]].x), bank.q.get(ids[0]).options[1]);
    assert.equal(T.wrongPick(bank.q.get(ids[0]), 0), ''); assert.equal(T.wrongPick(bank.q.get(ids[0]), undefined), '');
    assert.ok(!JSON.stringify(p).includes('undefined') && Object.values(p.q).every(x => Object.values(x).every(v => v !== undefined))); // Firestore từ chối undefined
});

test('Độ chắc: đúng nhờ đoán ở ngày khác chưa tính là vá, mai hỏi lại', () => {
    const p = T.newPlan('M'), id = [...bank.q.keys()][0], n = k => T.addDays(D, k), s = () => T.summary(p, bank);
    T.record(p, id, false, D, 1, { sure: T.SURE, chosen: 1 }); assert.deepEqual([s().trap, s().trapFixed], [1, 0]);
    T.record(p, id, true, n(1), 2, { sure: T.GUESS }); assert.equal(s().open, 1); assert.ok(T.buildPack(p, bank, n(2), rand).ids.includes(id));
    T.record(p, id, true, n(2), 3, { sure: T.UNSURE }); assert.deepEqual([s().open, s().trapFixed, p.q[id].due], [0, 1, n(3)]); assert.equal(T.quadrant(p.q[id]), 'lucky');
    T.record(p, id, true, n(3), 4, { sure: T.SURE }); assert.equal(T.quadrant(p.q[id]), 'solid');
});

test('Độ chắc: câu chắc mà sai vào gói trước, đoán trúng không làm chương xanh', () => {
    const p = T.newPlan('M'); p.minutes = 10; p.exam = T.addDays(D, 20); const ids = bank.chapters[1].ids;
    ids.slice(0, 10).forEach((id, i) => T.record(p, id, false, D, i, { sure: i >= 7 ? T.SURE : T.GUESS, chosen: 1 }));
    const k = T.buildPack(p, bank, T.addDays(D, 1), rand); assert.equal(k.traps, 3); assert.ok(ids.slice(7, 10).every(id => k.ids.includes(id)));
    const g = T.newPlan('M'); bank.chapters[0].ids.forEach((id, i) => T.record(g, id, true, D, i, { sure: T.GUESS })); assert.notEqual(T.chapterStats(g, bank)[0].level, 'green');
    const m = T.newPlan('M'); T.record(m, ids[0], false, D, 5, { sure: T.SURE, chosen: 2 }); T.markTaught(m, ids[0], D, 9); T.markTaught(m, 'khong-co', D);
    assert.deepEqual([m.q[ids[0]].g, m.q[ids[0]].x, m.q[ids[0]].at], [D, 2, 9]); assert.equal(Object.keys(m.q).length, 1);
});

test('Giảng lại một câu: linh vật giữ đáp án sai của người học, câu mở đầu không gọi AI', async () => {
    const id = bank.chapters[0].ids[3], q = bank.q.get(id), src = G.chapterSources(bank, 0, rand, id), f = { id, q, wrong: q.options[1], whyWrong: q.why[1] }, sent = [];
    assert.equal(src[0].id, id); assert.equal(src.filter(s => s.id === id).length, 1);
    const gen = async b => { sent.push(b); return { candidates: [{ content: { parts: [{ text: JSON.stringify({ nhan_xet: 'thieu', phan_hoi: 'ừ', trich: ['S1'], hoi_tiep: 'Sao?', xong: false }) }] } }] }; };
    const b = G.createAiBrain({ gen, subject: 'M', chapter: 'C', sources: src, focus: f });
    assert.ok((await b.start()).ask.includes(q.options[1])); await b.start(); assert.equal(sent.length, 0);
    await b.reply('vì sai'); assert.deepEqual(sent[0].contents.map(c => c.role), ['user', 'model', 'user']);
    const sys = sent[0].systemInstruction.parts[0].text; assert.ok(sys.includes(`"${q.options[1]}"`) && sys.includes('Sai vì nhầm') && sys.includes('[S1]'));
    const s = G.createSelfBrain({ sources: src, focus: f }); assert.ok((await s.start()).ask.includes(q.options[1])); const r = await s.reply('x'); assert.ok(r.done); assert.equal(r.cites[0].id, id);
});

test('Các file giao diện không sai cú pháp', async () => {
    // node --check bỏ sót lỗi của module .js, nên nạp thật; giangview cần ./lib/ chỉ có trên web nên lỗi thiếu file là bình thường.
    for (const f of ['onthiview', 'khung', 'giangview']) await import(`../../giasuai/${f}.js`).catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
});

test('ôn một chương: chỉ lấy câu của chương đó, giữ số thứ tự chương', () => {
    const mk = (c, n) => ({ name: c, questions: Array.from({ length: n }, (_, i) => ({ question: `${c} hỏi ${i}`, options: ['A. x', 'B. y'], correctIndex: 0 })) });
    const bank = T.buildBank({ chapters: [mk('C1', 12), mk('C2', 15), mk('C3', 9)] }), one = T.scopeBank(bank, 'C2'), plan = T.newPlan('M');
    assert.equal(one.q.size, 15); assert.equal(T.diagSize(one), 10);
    assert.ok(T.pickExam(plan, one, 10).every(id => one.q.get(id).ch === 1));
    const pack = T.buildPack(plan, one, '2026-12-28');
    assert.ok(pack.ids.length && pack.ids.every(id => bank.q.get(id).ch === 1));
    assert.deepEqual(T.priorities(plan, one).map(c => c.name), ['C2']);
    assert.equal(T.scopeBank(bank, 'đã xoá'), bank); assert.equal(T.scopeBank(bank, undefined), bank);
});
