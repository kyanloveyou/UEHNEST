import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../../functions/_middleware.js';

const M = '/ef22f1y62zcs777r';
const go = async p => {
    const res = await onRequest({
        request: new Request('https://x.test' + p),
        env: { ASSETS: { fetch: async r => new Response('ASSET ' + new URL(r.url).pathname) } },
        next: async () => new Response('NEXT'),
    });
    return res.status === 200 ? await res.text() : res.status;
};

test('middleware: không vòng ra ngoài thư mục được', async () => {
    for (const p of ['/..%2fmentor-backend/index.js', '/..%2fm9-backend/index.js', '/..%2ffunctions/_middleware.js', '/..%5cmentor-backend/index.js', '/%252e%252e/mentor-backend/index.js', '/%252e%252e%252fmentor-backend/index.js',
        '/..%252fmentor-backend/index.js', '/.%09.%2fmentor-backend/index.js', '/%2e%2e%2fueh-dashboard.html', '/lib/..%2f..%2fmentor-backend/index.js', '/.%2ftest/lib.test.js', '/%2ftest/lib.test.js']) assert.equal(await go(M + p), 404, p);
    for (const p of ['/assets/..%2fbaocaomentor/app.js', '/mentor-backend/index.js', '/%6dentor-backend/index.js', '/baocaomentor/', '/mentor-backend/.env']) assert.equal(await go(p), 404, p);
});

test('middleware: các trang thật vẫn mở được', async () => {
    assert.equal(await go(M + '/'), 'ASSET /baocaomentor/');
    assert.equal(await go(M + '/app.js'), 'ASSET /baocaomentor/app.js');
    assert.equal(await go(M + '/lib/ai.js?v=1'), 'ASSET /baocaomentor/lib/ai.js');
    assert.equal(await go('/dp2c64b1t9oetqwe'), 'ASSET /ueh-dashboard');
    assert.equal(await go('/'), 'NEXT');
    assert.equal(await go('/assets/' + encodeURIComponent('ảnh bìa 1.png')), 'NEXT');
});

test('middleware: www và đường dẫn dashboard cũ chuyển hẳn về một địa chỉ', async () => {
    const at = async u => { const r = await onRequest({ request: new Request(u), env: {}, next: async () => new Response('NEXT') }); return [r.status, r.headers.get('location')]; };
    assert.deepEqual(await at('https://www.uehnest.id.vn/dieu-khoan?a=1'), [301, 'https://uehnest.id.vn/dieu-khoan?a=1']);
    assert.deepEqual(await at('https://uehnest.id.vn/ueh-dashboard.html'), [301, 'https://uehnest.id.vn/']);
    assert.equal((await at('https://uehnest.id.vn/robots.txt'))[0], 200);
});
