import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileKind, decodeText } from '../lib/files.js';
import { createFirestoreStore } from '../lib/store.js';

test('nhận dạng file: không nhận .doc, file lạ', () => {
    for (const [name, type, want] of [['a.PDF', '', 'pdf'], ['a.docx', '', 'docx'], ['a.md', '', 'text'], ['ghi chu', 'text/plain', 'text'], ['a.png', 'image/png', 'image'], ['a.doc', 'application/msword', null], ['a.xlsx', '', null], ['a.gif', 'image/gif', null]]) assert.equal(fileKind({ name, type }), want, name);
});

test('đọc file chữ: UTF-8, UTF-16, bảng mã cũ, từ chối file nhị phân', () => {
    const s = 'Giá trị hiện tại';
    assert.equal(decodeText(Buffer.from('\uFEFF' + s, 'utf8')), s);
    assert.equal(decodeText(Buffer.from('\uFEFF' + s, 'utf16le')), s);
    assert.equal(decodeText(Buffer.from('\uFEFF' + s, 'utf16le').swap16()), s);
    assert.equal(decodeText(Buffer.from('éèàùé', 'latin1')), 'éèàùé');
    assert.throws(() => decodeText(Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0, 0, 1, 0])), /không phải file chữ/);
});

test('ghi theo lô: một lần commit, có đủ id và thời gian; lỗi thì ném ra', async () => {
    const log = []; let fail = false;
    const F = { doc: (db, ...p) => p.join('/'), writeBatch: () => { const ops = []; return { set: (r, d) => ops.push([r, d]), delete: r => ops.push([r]), commit: async () => { if (fail) throw new Error('mất mạng'); log.push(ops); } }; } };
    const st = createFirestoreStore(F, {});
    await st.batch([{ put: 'ailog', obj: { id: 'x', shotCount: 1 } }, { put: 'shots', obj: { id: 'x_0', data: 'd' } }, { del: 'shots', id: 'y_0' }]);
    assert.equal(log.length, 1);
    assert.deepEqual(log[0].map(o => o[0]), ['mentorLab/root/ailog/x', 'mentorLab/root/shots/x_0', 'mentorLab/root/shots/y_0']);
    assert.ok(log[0][0][1].createdAt > 0 && log[0][0][1].updatedAt > 0);
    fail = true;
    await assert.rejects(st.batch([{ del: 'ailog', id: 'x' }]), /mất mạng/);
});
