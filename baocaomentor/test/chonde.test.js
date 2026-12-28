import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`export const resolve=(s,c,n)=>n(s.startsWith('./lib/')&&c.parentURL.includes('/giasuai/')?new URL('../baocaomentor/lib/'+s.slice(6),c.parentURL).href:s,c)`));
const D = await import('../../giasuai/chonde.js');

const ch = (name, n) => ({ name, questions: Array.from({ length: n }, (_, i) => ({ question: `${name} ${i}`, options: ['A', 'B'], correctIndex: 0 })) });
const facts = n => D.examFacts('Kinh tế vi mô', [ch('Cung cầu', n), ch('Rỗng', 0)]);

test('không có AI: định dạng mặc định theo số câu đang có', () => {
  assert.deepEqual([75, 45, 33, 7].map(n => { const r = D.ruleFormat(facts(n)); return [r.n, r.minutes]; }), [[50, 60], [40, 50], [30, 40], [7, 10]]);
});

test('AI trả số vô lý thì bị kéo về khoảng cho phép', () => {
  const read = (o, n = 75) => D.readFormat(JSON.stringify(o), facts(n));
  assert.deepEqual(read({ so_cau: 50, phut: 60, ly_do: ' hợp ' }), { by: 'ai', n: 50, minutes: 60, why: 'hợp' });
  assert.deepEqual([read({ so_cau: 900, phut: 1 }).n, read({ so_cau: 900, phut: 1 }).minutes], [60, 50]);
  assert.equal(read({ so_cau: 50, phut: 60 }, 20).n, 20);
  assert.equal(read({ so_cau: -4, phut: 999 }).n, 10);
  assert.throws(() => D.readFormat('xin chào', facts(75))); assert.throws(() => read({ so_cau: '50' }));
});

test('gửi AI đúng dữ liệu môn, không kèm người dùng', async () => {
  let sent, opt;
  const gen = async (b, o) => { sent = b; opt = o; return { candidates: [{ content: { parts: [{ text: '{"so_cau":50,"phut":60,"ly_do":"x"}' }] } }] }; };
  const r = await D.aiFormat(gen, facts(75));
  assert.deepEqual([r.n, r.minutes], [50, 60]); assert.ok(opt.totalMs <= 15000);
  const data = JSON.parse(sent.contents[0].parts[0].text.split('DỮ LIỆU:\n')[1]);
  assert.deepEqual(Object.keys(data), ['mon', 'tong_so_cau', 'loai_cau', 'chuong']);
});

test('môn đã có định dạng thì dùng luôn, không hỏi AI; vi mô không lẫn với vĩ mô', async () => {
  const get = async (subject, n = 80) => { const out = []; await D.pickFormat({ subject, chapters: [ch('A', n)], key: 'k', storage: { getItem: () => null, setItem() {} }, paint: f => out.push(f), gen: () => assert.fail('không được hỏi AI') }); return out.map(f => [f.label, f.minutes]); };
  assert.deepEqual(await get('Luật Kinh Doanh'), [['50 câu', 60]]);
  assert.deepEqual(await get('Nguyên Lý Kế Toán'), [['40 câu', 60]]);
  assert.deepEqual(await get('Tâm Lý Học'), [['30 câu', 30]]);
  assert.deepEqual(await get('Kinh Tế Vĩ Mô'.normalize('NFD'), 20), [['20 câu', 25]]);
  assert.equal(D.knownFormat('Thống Kê Ứng Dụng').kind, 'thongke');
  assert.deepEqual(await get('Kinh tế vi mô'), [['50 câu', 60]]);
  assert.equal(D.knownFormat('Tài chính doanh nghiệp'), null);
});

test('môn chưa có định dạng: AI chọn một lần rồi nhớ, lỗi thì về mặc định', async () => {
  const box = {}, storage = { getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = v; } }; let calls = 0;
  const ok = async () => { calls++; return { candidates: [{ content: { parts: [{ text: '{"so_cau":45,"phut":55,"ly_do":"x"}' }] } }] }; };
  const run = async (gen, st = storage) => { const out = []; await D.pickFormat({ subject: 'Tài chính doanh nghiệp', chapters: [ch('A', 80)], key: 'k', storage: st, paint: f => out.push(f), gen }); return out; };
  assert.deepEqual((await run(ok)).map(f => [f.by, f.n]), [['wait', 50], ['ai', 45]]);
  assert.deepEqual((await run(ok)).map(f => f.n), [45]); assert.equal(calls, 1);
  const bad = await run(async () => { throw new Error('lỗi'); }, { getItem: () => null, setItem() {} });
  assert.deepEqual([bad.at(-1).by, bad.at(-1).n], ['rule', 50]);
});
