import test from 'node:test';
import assert from 'node:assert/strict';
import { withSample, QUESTIONS, CHAPTER, SUBJECT } from '../../giasuai/chuongvimo.js';
import { buildBank, scopeBank } from '../../giasuai/onthi.js';

const isOpen = n => /vi mô/i.test(n);

test('chương mẫu có đủ 50 câu máy chấm được và lời giải cho từng đáp án', () => {
    const bank = scopeBank(buildBank(withSample({}, isOpen)[SUBJECT]), CHAPTER);
    assert.equal(bank.q.size, 50);
    for (const q of bank.q.values()) { assert.equal(q.options.length, 4); assert.ok(q.why.every(Boolean)); }
});

test('chương mẫu được thêm sau các chương có sẵn, không sửa dữ liệu gốc', () => {
    const db = { 'Kinh Tế vi mô K51': { image: 'a', chapters: [{ name: 'C1', questions: [] }] } }, out = withSample(db, isOpen);
    assert.deepEqual(Object.keys(out), ['Kinh Tế vi mô K51']);
    assert.deepEqual(out['Kinh Tế vi mô K51'].chapters.map(c => c.name), ['C1', CHAPTER]);
    assert.equal(db['Kinh Tế vi mô K51'].chapters.length, 1);
});

test('đã nạp chương này rồi thì không thêm lần nữa', () => {
    const db = { [SUBJECT]: { chapters: [{ name: 'Tên khác', questions: [QUESTIONS[0]] }] } };
    assert.equal(withSample(db, isOpen), db);
});

test('hai môn vi mô trùng nhau thì môn đang trống cũng có đề', () => {
    const db = { 'Kinh tế vi mô': { chapters: [{ name: 'C1', questions: [{ question: 'x' }] }] }, 'Vi mô 1': { chapters: [] }, 'Vi mô 2': { chapters: [{ name: 'C2', questions: [{ question: 'y' }] }] } }, out = withSample(db, isOpen);
    assert.deepEqual(Object.values(out).map(s => s.chapters.length), [2, 1, 1]);
});
