import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { onRequest } from '../../functions/_middleware.js';

const ROOT = new URL('../../', import.meta.url), M = '/ef22f1y62zcs777r';
/* Một lần deploy: file thật trong repo, có thể sửa vài file. */
const deploy = (patch = {}) => {
    const ASSETS = { fetch: async r => {
        let p = new URL(r.url).pathname; if (p.endsWith('/')) p += 'index.html';
        if (r.headers.get('if-none-match')) return new Response(null, { status: 304 });
        const f = new URL('.' + p, ROOT);
        if (patch[p] === null || !existsSync(f)) return new Response('<html>trang chủ</html>', { headers: { 'content-type': 'text/html; charset=utf-8' } }); // Pages làm vậy thật
        return new Response(readFileSync(f, 'utf8') + (patch[p] || ''), { headers: { 'content-type': p.endsWith('.js') ? 'application/javascript' : 'text/html', etag: '"x"', 'cache-control': 'public, max-age=14400' } });
    } };
    return (path, init) => onRequest({ request: new Request('https://x.test' + M + path, init), env: { ASSETS }, next: async () => new Response('NEXT') });
};
const verOf = async (go, init) => /src="\.\/v-([0-9a-f]{12})\/app\.js"/.exec(await (await go('/', init)).text())?.[1];

test('Phiên bản: đổi bất kỳ file JS nào của trang thì địa chỉ đổi', async () => {
    const base = await verOf(deploy()); assert.ok(base);
    assert.equal(await verOf(deploy()), base);
    const seen = new Set([base]);
    const files = ['app.js', ...readdirSync(new URL('baocaomentor/lib/', ROOT)).filter(f => f !== 'pool.js').map(f => 'lib/' + f)] /* pool.js: chỉ Gia sư AI của dashboard dùng */;
    for (const f of files) seen.add(await verOf(deploy({ ['/baocaomentor/' + f]: '\n// đổi' })));
    assert.equal(seen.size, files.length + 1);
});

test('Phiên bản: trang luôn hỏi lại máy chủ, kể cả khi HTML không đổi', async () => {
    const go = deploy(), res = await go('/', { headers: { 'if-none-match': '"x"' } });
    assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-cache'); assert.equal(res.headers.get('etag'), null);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    const head = await go('/', { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(await head.text(), '');
});

test('Phiên bản: file có mã tải được, mã lệch thì không lưu lại, đường chặn vẫn chặn', async () => {
    const go = deploy(), v = await verOf(go);
    for (const f of ['app.js', 'lib/ai.js']) {
        const ok = await go('/v-' + v + '/' + f);
        assert.equal(await ok.text(), readFileSync(new URL('baocaomentor/' + f, ROOT), 'utf8')); assert.match(ok.headers.get('cache-control'), /max-age/);
        assert.equal((await go('/v-000000000000/' + f)).headers.get('cache-control'), 'no-store');
    }
    for (const p of ['/test/lib.test.js', '/package.json', '/README.md', '/..%2f..%2fmentor-backend/index.js', '/../../mentor-backend/index.js', '/']) assert.equal((await go('/v-' + v + p)).status, 404, p);
});

test('Phiên bản: file code không có thật thì 404 và không lưu lại', async () => {
    const go = deploy(), v = await verOf(go);
    for (const p of ['/lib/khong-co.js', '/v-' + v + '/lib/khong-co.js', '/v-000000000000/lib/khong-co.js']) {
        const res = await go(p); assert.equal(res.status, 404, p); assert.equal(res.headers.get('cache-control'), 'no-store');
    }
});

test('Phiên bản: không tính được mã thì trang vẫn chạy như cũ', async () => {
    const err = console.error; console.error = () => { };
    try { assert.match(await (await deploy({ '/baocaomentor/lib/ai.js': null })('/')).text(), /src="\.\/app\.js"/); } finally { console.error = err; }
});
