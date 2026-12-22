import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calc, safeRunTool } from '../lib/finance.js';
import { gradeAnswer, auditNumbers } from '../lib/grade.js';
import { chunkText, buildIndex, search } from '../lib/retrieval.js';
import { makeGeminiGen, runTranscribe } from '../lib/ai.js';
import { fontKind, decodeVni, decodeSymbol, normalizeText } from '../lib/vnfont.js';
import { texToPlain, mergeAdjacentMath } from '../lib/textfix.js';
import { parseXml, textOf } from '../lib/xml.js';
import { subjectToSources } from '../lib/library.js';
import { RULES_SNIPPET } from '../lib/store.js';

test('Máy tính: kiểm số tham số, when không phân biệt hoa thường', () => {
    assert.throws(() => calc('sqrt(4, 999)'), /sqrt cần 1 tham số, nhận được 2/);
    assert.throws(() => calc('min()'), /min cần ít nhất 1 tham số/);
    assert.throws(() => calc('pow(2)'), /pow cần 2/);
    assert.equal(calc('round(2.345, 2) + max(1, 2, 3) + pow(2, 3) + round(1.6)'), 2.35 + 3 + 8 + 2);
    const pv = when => JSON.stringify(safeRunTool('pv', { rate: 0.1, nper: 3, pmt: 100, when }));
    assert.equal(pv('BEGIN'), pv('begin')); assert.equal(pv(' End '), pv('end')); assert.notEqual(pv('begin'), pv('end'));
});

test('Chấm điểm: sai số hỏng lấy 1%, soát số bỏ qua dấu', () => {
    for (const t of [NaN, -5]) assert.equal(gradeAnswer('**ĐÁP ÁN CUỐI:** 100,5', '100', t).verdict, 'dung');
    assert.equal(gradeAnswer('**ĐÁP ÁN CUỐI:** 100,5', '100', 0).verdict, 'sai');
    const bad = r => JSON.stringify(r);
    assert.ok(!bad(auditNumbers('Dòng tiền là -12345', { allowedText: 'bỏ ra 12345' })).includes('12345'));
    assert.ok(bad(auditNumbers('Dòng tiền là 54321', { allowedText: 'bỏ ra 12345' })).includes('54321'));
});

test('Tìm nguồn: không cắt đôi emoji, chỉ mục trống không lỗi', () => {
    for (const c of chunkText('😀'.repeat(3000), 501)) assert.ok(c.isWellFormed());
    assert.deepEqual(search(null, 'x'), []); assert.deepEqual(search({}, 'x'), []);
    const idx = buildIndex([{ id: '1', title: 'NPV', content: 'NPV là giá trị hiện tại thuần của dự án' }]);
    assert.doesNotThrow(() => search(idx, 'NPV '.repeat(50000))); assert.deepEqual(search(idx, null), []);
});

test('AI: bỏ model rỗng, địa chỉ có dấu / cuối', async () => {
    const urls = [];
    const gen = makeGeminiGen({ getKey: () => 'k', model: null, baseUrl: 'https://x//', fallbacks: ['m1'], fetchImpl: async u => { urls.push(u); return { ok: true, status: 200, text: async () => '{}' }; } });
    await gen({}); assert.deepEqual(urls, ['https://x/v1beta/models/m1:generateContent']);
});

test('AI đọc lại: gỡ dấu mã bao ngoài, kể cả khi bài bị cắt', async () => {
    const run = async text => (await runTranscribe({ mimeType: 'image/png', dataBase64: 'x', gen: async () => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }) })).markdown;
    const T = '```';
    assert.equal(await run(T + 'markdown\n# A\nb\n' + T), '# A\nb');
    assert.equal(await run(T + 'markdown\n# A\nb'), '# A\nb');
    const code = T + '\nx = 1\n' + T + '\nchữ sau';
    assert.equal(await run(code), code);
});

test('Phông: VNI gõ rời, ngoặc lớn, tên phông lạ, ký tự điều khiển', () => {
    assert.equal(decodeVni('Taøi chính'.normalize('NFD')), decodeVni('Taøi chính'));
    assert.equal(decodeSymbol('\uF0E6\uF0E7\uF0E8a\uF0F6\uF0F7\uF0F8'), '(α)');
    assert.equal(fontKind('.Vn3DH').enc, 'tcvn3'); assert.equal(fontKind('SymbolPS').enc, 'symbol'); assert.equal(fontKind('Symbola'), null);
    assert.equal(normalizeText('a\u0000b\u0007c\tđ\n\uD83Dx😀'), 'abc\tđ\nx😀');
});

test('Chữ thường: &, ma trận, ký hiệu, hai công thức liền nhau', () => {
    assert.match(texToPlain('\\text{R&D}'), /^R&D$/);
    assert.match(texToPlain('\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}'), /^\[1 2; ?3 4\]$/);
    assert.equal(texToPlain('A \\subseteq B'), 'A ⊆ B');
    assert.equal(mergeAdjacentMath('$x$ $y$'), '$x\\ y$');
});

test('XML: DOCTYPE có khai báo bên trong, mã ký tự hỏng', () => {
    const x = s => textOf(parseXml(s));
    assert.equal(x('<!DOCTYPE a [<!ENTITY b "c>d">]><a>chữ</a>'), 'chữ');
    assert.equal(x('<a>x&#0;&#xD800;y&#65;</a>'), 'xyA');
});

test('Ngân hàng đề: mã chương theo tên, không theo thứ tự', () => {
    const q = [{ question: 'Hỏi?', options: ['A. x', 'B. y'], answer: 0 }], ids = (...n) => subjectToSources('M', { chapters: n.map(name => ({ name, questions: q })) }).map(s => s.id);
    assert.deepEqual(ids('Mới', 'Chương A', 'Chương B').slice(1), ids('Chương A', 'Chương B'));
    assert.equal(new Set(ids('A', 'A', '', '')).size, 4);
});

test('Rules, trang và dashboard cùng một luật quyền', () => {
    const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
    for (const s of ["'mod', 'admin', 'main_admin'", 'khaianhxuanai']) { assert.ok(RULES_SNIPPET.includes(s), s); assert.ok(app.includes(s), s); }
    for (const c of ['sources', 'chats', 'ailog', 'shots']) assert.ok(RULES_SNIPPET.includes("'" + c + "'"));
    for (const c of ['kb', 'runs', 'usage', 'document=**', 'email_verified']) assert.ok(!RULES_SNIPPET.includes(c), c);
    assert.ok(RULES_SNIPPET.includes(/appId: '([^']+)'/.exec(app)[1]));
    assert.equal(RULES_SNIPPET.split('{').length, RULES_SNIPPET.split('}').length);
    assert.equal(RULES_SNIPPET.split('(').length, RULES_SNIPPET.split(')').length);
});
