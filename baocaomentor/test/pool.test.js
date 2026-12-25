import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gatherSources, isPoolAdmin, createPool, POOL_RULES } from '../lib/pool.js';
import { buildIndex, search } from '../lib/retrieval.js';
import { onRequest } from '../../functions/_middleware.js';

const data = { chapters: [{ name: 'NPV', questions: [{ question: 'NPV là gì?', options: ['Giá trị hiện tại ròng', 'Lãi suất'], correctIndex: 0 }] }] };
const pool = [{ id: 'p1', title: 'Đề K49', content: 'Câu 1. Tính giá trị trái phiếu coupon 8%.' }];
const mine = [{ id: 'm1', title: 'File của tôi', content: 'Độ co giãn của cầu theo giá.' }, { id: 'm2', title: 'Tắt', content: 'x', on: false }];
const args = { subject: 'TCDN', subjectData: data, pool, mine };

test('bể: chỉ lấy nguồn được tích', () => {
    assert.deepEqual(gatherSources({ ...args, useBank: true }).map(s => s.id), ['pool:p1', 'bank:npv']);
    assert.deepEqual(gatherSources({ ...args, useMine: true }).map(s => s.id), ['mine:m1']);
    assert.equal(gatherSources({ ...args, useBank: true, useMine: true }).length, 3);
    assert.equal(gatherSources(args).length, 0);
    assert.equal(search(buildIndex(gatherSources({ ...args, useBank: true })), 'giá trị trái phiếu coupon')[0].docId, 'pool:p1');
});
test('bể: chỉ đúng tài khoản admin chính', () => {
    assert.ok(isPoolAdmin({ email: 'KhaiAnhXuanAI@khaidayyhub.com' }));
    for (const email of ['khaianhxuanai@gmail.com', 'photuong@khaidayyhub.com', '', undefined]) assert.ok(!isPoolAdmin({ email }));
});
test('bể: từ chối bộ đề trống hoặc quá dài', async () => {
    const p = createPool({ setDoc: async () => { }, doc: () => ({}) }, {});
    await assert.rejects(p.put({ title: 'a', content: '<!-- Trang 1 -->' }), /chưa có nội dung/);
    await assert.rejects(p.put({ title: 'a', content: 'đ'.repeat(500000) }), /quá dài/);
    assert.equal((await p.put({ title: 'a', content: 'b' })).published, false);
});
test('bể: rules hiện trên trang giống rules trong repo', () => {
    assert.ok(readFileSync(new URL('../../m9-backend/firestore.rules', import.meta.url), 'utf8').replace(/\r/g, '').includes(POOL_RULES));
});
test('middleware: Gia sư AI chỉ mở app.js và lib', async () => {
    const go = p => onRequest({ request: new Request('https://x.test' + p), env: { ASSETS: { fetch: async r => new Response(new URL(r.url).pathname, { headers: { 'content-type': 'application/javascript' } }) } }, next: async () => new Response('NEXT') });
    assert.equal(await (await go('/giasuai/app.js')).text(), '/giasuai/app.js');
    for (const f of ['onthi', 'onthiview', 'giang', 'giangview', 'khung']) assert.equal(await (await go('/giasuai/' + f + '.js')).text(), '/giasuai/' + f + '.js');
    const lib = await go('/giasuai/lib/ai.js');
    assert.equal(await lib.text(), '/baocaomentor/lib/ai.js');
    assert.equal(lib.headers.get('cache-control'), 'no-store');
    for (const p of ['/giasuai/', '/giasuai/lib/../app.js/x', '/giasuai/lib/x.test.js', '/giasuai/test/ai.test.js', '/giasuai/lib/..%2fapp.js']) assert.equal((await go(p)).status, 404, p);
});
