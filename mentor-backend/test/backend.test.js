'use strict';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { generate, createGen, LlmError } = require('../src/gemini');
const { fileProblem } = require('../src/validate');
const { runTranscribe } = require('../src/pipelines');

/* ---------- Gemini ---------- */
const res = (status, body, headers = {}) => ({ ok: status < 400, status, headers: { get: k => headers[k] ?? null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const say = text => res(200, { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });
const setup = (replies, extra = {}) => {
    const seen = [], waits = [];
    return { seen, waits, opt: { apiKey: 'k', baseUrl: 'http://x', body: {}, model: 'm1', random: () => 0.5, sleep: async ms => { waits.push(ms); }, fetchImpl: async url => { seen.push(/models\/([^:]+)/.exec(url)[1]); return replies[Math.min(seen.length, replies.length) - 1]; }, ...extra } };
};

test('Gemini: không ngủ sau lần thử cuối, theo Retry-After, chờ quá lâu thì thôi', async () => {
    let s = setup([res(503, {})]);
    await assert.rejects(generate(s.opt), e => e.status === 503);
    assert.deepEqual([s.seen.length, s.waits], [3, [800, 3200]]);
    s = setup([res(429, {}, { 'retry-after': '3' }), say('ok')]);
    await generate(s.opt); assert.deepEqual(s.waits, [3000]);
    s = setup([res(429, { error: { details: [{ retryDelay: '40s' }] } })]);
    await assert.rejects(generate(s.opt)); assert.deepEqual([s.seen.length, s.waits.length], [1, 0]);
});

test('Gemini: hạn chung và hết giờ', async () => {
    let s = setup([res(503, {})], { deadline: Date.now() + 2500 });
    await assert.rejects(generate(s.opt)); assert.deepEqual([s.seen.length, s.waits.length], [1, 0]);
    s = setup([say('ok')], { deadline: Date.now() + 100 });
    await assert.rejects(generate(s.opt), e => e.status === 504); assert.equal(s.seen.length, 0);
    let n = 0;
    const hang = (_, { signal }) => { n++; return new Promise((_, no) => signal.addEventListener('abort', () => no(Object.assign(new Error('x'), { name: 'AbortError' })))); };
    await assert.rejects(createGen({ ...s.opt, deadline: Infinity, timeoutMs: 20, models: ['a', 'b'], fetchImpl: hang })({}), e => e.status === 504);
    assert.equal(n, 1); // hết giờ thì không thử lại, không đổi model
});

test('Gemini: đổi model dự phòng rồi giữ nguyên, key sai thì dừng ngay', async () => {
    let s = setup([res(404, {}), say('1'), res(503, {}), say('2')]);
    const gen = createGen({ ...s.opt, models: ['a', 'b', 'a'] });
    await gen({}); await gen({});
    assert.deepEqual(s.seen, ['a', 'b', 'b', 'b']);
    assert.deepEqual(gen.state, { model: 'b', calls: 2 });
    s = setup([res(400, { error: { message: 'API key not valid' } })]);
    await assert.rejects(createGen({ ...s.opt, models: ['a', 'b'] })({})); assert.equal(s.seen.length, 1);
});

test('Gemini: nguyên văn lỗi không nằm trong câu báo cho người dùng', async () => {
    for (const r of [res(200, '<html>nội bộ</html>'), res(500, 'nội bộ stack'), res(400, { error: { message: 'nội bộ' } })]) {
        await assert.rejects(generate({ ...setup([r]).opt, attempts: 1 }), e => e instanceof LlmError && !e.message.includes('nội bộ') && e.detail.includes('nội bộ'));
    }
});

test('File: kiểm base64, cỡ và nội dung thật', () => {
    const b = x => Buffer.from(x, 'latin1').toString('base64'), M = 1024;
    assert.equal(fileProblem('application/pdf', b('%PDF-1.7 x'), M), '');
    assert.equal(fileProblem('image/webp', b('RIFF1234WEBPVP8 '), M), '');
    assert.equal(fileProblem('image/png', b('\x89PNG\r\n\x1a\n123'), M), '');
    assert.equal(fileProblem('image/jpeg', b('\xff\xd8\xff\xe0'), M), '');
    assert.match(fileProblem('image/png', b('%PDF-1.7'), M), /không đúng/);
    for (const bad of ['', '===', '====', 'JVBERi0', 'JVBE=i0x', 'JVBE i0x']) assert.match(fileProblem('application/pdf', bad, M), /không hợp lệ/, bad);
    assert.match(fileProblem('application/pdf', b('%PDF-' + 'x'.repeat(2000)), M), /quá lớn/);
    assert.match(fileProblem('constructor', b('x'), M), /Chỉ nhận/);
});

test('XML của file Word nằm giữa hai mốc ngẫu nhiên', async () => {
    let sent;
    await runTranscribe({ docxXml: '<w:t>x</w:t>', gen: async b => { sent = b; return { candidates: [{ content: { parts: [{ text: 'x' }] } }] }; } });
    assert.match(sent.contents[0].parts[1].text, /<(TL-[0-9a-f]{12})>\n<w:t>x<\/w:t>\n<\/\1>$/);
    assert.ok(sent.generationConfig.maxOutputTokens > 0);
});

/* ---------- index.js với Firebase giả ---------- */
const store = new Map(), reads = [];
const INC = Symbol('inc');
const merge = (old, v) => { const o = { ...old }; for (const [k, x] of Object.entries(v)) o[k] = x && x[INC] !== undefined ? (o[k] || 0) + x[INC] : x; return o; };
const snapOf = (path, fields) => {
    const v = store.get(path);
    return { id: path.split('/').pop(), ref: docRef(path), exists: !!v, data: () => (!v ? undefined : fields ? Object.fromEntries(fields.filter(f => f in v).map(f => [f, v[f]])) : { ...v }) };
};
const docRef = path => ({
    path, id: path.split('/').pop(), collection: n => query(path + '/' + n),
    get: async () => { reads.push(path); return snapOf(path); },
    set: async (v, o) => { store.set(path, merge(o?.merge ? store.get(path) : {}, v)); },
    update: async v => { store.set(path, merge(store.get(path), v)); },
});
let auto = 0;
function query(path, q = { where: [], fields: null, limit: Infinity, after: null, order: '__name__', dir: 1 }) {
    const next = p => query(path, { ...q, ...p });
    return {
        doc: id => docRef(path + '/' + (id || 'auto' + ++auto)),
        where: (f, _, v) => next({ where: [...q.where, [f, v]] }), select: (...fields) => next({ fields }), limit: limit => next({ limit }),
        orderBy: (order, dir) => next({ order, dir: dir === 'desc' ? -1 : 1 }), startAfter: a => next({ after: typeof a === 'string' ? a : a.id }),
        get: async () => {
            reads.push(path + '?' + (q.fields || '*'));
            const key = p => (q.order === '__name__' ? p : store.get(p)[q.order]);
            let ps = [...store.keys()].filter(p => p.startsWith(path + '/') && !p.slice(path.length + 1).includes('/')).filter(p => q.where.every(([f, v]) => store.get(p)[f] === v)).sort((a, b) => (key(a) < key(b) ? -1 : 1) * q.dir);
            if (q.after) ps = ps.slice(ps.indexOf(path + '/' + q.after) + 1);
            return { docs: ps.slice(0, q.limit).map(p => snapOf(p, q.fields)) };
        },
    };
}
const db = {
    collection: n => query(n),
    batch: () => { const ops = []; return { set: (r, v, o) => ops.push(() => r.set(v, o)), delete: r => ops.push(() => store.delete(r.path)), commit: async () => { for (const f of ops) await f(); } }; },
    runTransaction: async fn => fn({ get: r => r.get(), set: (r, v, o) => r.set(v, o) }),
};
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const params = { GEMINI_API_KEY: 'k', MENTOR_EMAILS: 'ban@gmail.com, moi@khaidayyhub.com' };
const param = (name, o) => ({ value: () => params[name] ?? o?.default });
const fakes = {
    'firebase-functions/v2/https': { HttpsError, onCall: (opts, run) => ({ opts, run }) },
    'firebase-functions/params': { defineSecret: param, defineString: param, defineInt: param },
    'firebase-admin/app': { initializeApp() { } },
    'firebase-admin/firestore': { getFirestore: () => db, FieldPath: { documentId: () => '__name__' }, FieldValue: { serverTimestamp: () => ++auto, increment: n => ({ [INC]: n }) } },
};
const load = Module._load;
Module._load = function (id, ...rest) { return fakes[id] || load.call(this, id, ...rest); };
const { mentor_api: api } = require('../index.js');
Module._load = load;
const ME = { uid: 'u1', token: { email: 'moi@khaidayyhub.com' } };
const call = (action, data = {}, auth = ME) => api.run({ auth, data: { action, ...data } });
const usage = who => [...store].find(([p]) => p.includes('/usage/' + who))?.[1].count;
let reply;
beforeEach(() => { store.clear(); reads.length = 0; reply = () => say('ĐÁP ÁN CUỐI: B'); globalThis.fetch = async (...a) => reply(...a); console.warn = () => { }; });

test('Quyền: email thật phải xác minh, email nội bộ dùng được', async () => {
    const as = (email, more) => call('kb.list', {}, { uid: 'x', token: { email, ...more } });
    await assert.rejects(as('ban@gmail.com'), /chưa được xác minh/);
    await assert.rejects(as('la@khaidayyhub.com'), /chỉ dành cho/);
    await assert.rejects(as('la@gmail.com', { email_verified: true }), /chỉ dành cho/);
    await as('ban@gmail.com', { email_verified: true }); await as('moi@khaidayyhub.com'); await as('khaianhxuanai@khaidayyhub.com'); await as('a@b.c', { admin: true });
    await assert.rejects(call('kb.list', {}, null), e => e.code === 'unauthenticated');
});

test('Hàm chỉ nhận trang UEHNEST và bật App Check', () => {
    assert.deepEqual(api.opts.cors, ['https://uehnest.id.vn']);
    assert.equal(api.opts.enforceAppCheck, true);
});

test('Lượt AI: tính theo số lần gọi thật, lỗi thì hoàn', async () => {
    const r = await call('compare', { question: 'NPV là gì', expected: 'B' }); // kho trống: cột B từ chối, không gọi AI
    assert.equal(r.b.refused, true); assert.equal(r.a.model, 'gemini-3.5-flash-lite');
    assert.deepEqual([usage('u1'), usage('_all_')], [1, 1]);
    reply = () => res(400, { error: { message: 'bí mật nội bộ' } });
    const bad = await call('compare', { question: 'NPV là gì' });
    assert.equal(usage('u1'), 1);
    assert.ok(!JSON.stringify([...store.values(), bad]).includes('bí mật'));
    const pdf = Buffer.from('%PDF-1.7').toString('base64');
    await assert.rejects(call('transcribe', { mimeType: 'application/pdf', dataBase64: pdf })); assert.equal(usage('u1'), 1);
    await assert.rejects(call('transcribe', { mimeType: 'image/png', dataBase64: pdf }), /không đúng/);
    params.GEMINI_API_KEY = ''; try { await assert.rejects(call('compare', { question: 'x' }), /Chưa cấu hình/); } finally { params.GEMINI_API_KEY = 'k'; }
    assert.equal(usage('u1'), 1);
});

test('Lượt AI: gọi nhiều vòng thì tính thêm; giới hạn ngày, phút, cả nhóm', async () => {
    await call('kb.save', { title: 'NPV', source: 'S', content: 'NPV là hiện giá thuần', verified: true });
    let n = 0;
    reply = (_, o) => (JSON.parse(o.body).tools && n++ < 2 ? res(200, { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'calc', args: { expression: '1+1' } } }] } }] }) : say('ĐÁP ÁN CUỐI: 2 [S1]'));
    await call('compare', { question: 'NPV' });
    assert.equal(usage('u1'), 4); // cột A 1 lần, cột B 3 lần
    params.MENTOR_DAILY_LIMIT = 5; await assert.rejects(call('compare', { question: 'NPV' }), /hết 5 lượt/); delete params.MENTOR_DAILY_LIMIT;
    params.MENTOR_GLOBAL_DAILY_LIMIT = 5; await assert.rejects(call('compare', { question: 'NPV' }), /Cả nhóm/); delete params.MENTOR_GLOBAL_DAILY_LIMIT;
    params.MENTOR_PER_MINUTE = 1; await assert.rejects(call('compare', { question: 'NPV' }), /quá nhanh/); delete params.MENTOR_PER_MINUTE;
});

test('Kho: danh sách không đọc nội dung, có trang sau', async () => {
    for (let i = 0; i < 103; i++) store.set('mentorLab/root/kb/d' + i, { title: 't' + i, source: 's', content: 'x'.repeat(9), updatedAt: i, ...(i ? { chars: 9 } : {}) });
    const p1 = await call('kb.list');
    assert.equal(p1.items.length, 100); assert.equal(p1.items[0].id, 'd102');
    assert.ok(reads.every(r => !/\*|content/.test(r)));
    const p2 = await call('kb.list', { cursor: p1.nextCursor });
    assert.deepEqual(p2.items.map(x => [x.id, x.chars]), [['d2', 9], ['d1', 9], ['d0', null]]); assert.equal(p2.nextCursor, null);
    await assert.rejects(call('kb.list', { cursor: 'mat' }), /tải lại/);
});

test('Kho: chỉ mục nạp lại ngay khi instance khác sửa, dừng khi quá lớn', async () => {
    const { id } = await call('kb.save', { title: 'A', source: 'S', content: 'nội dung', verified: true });
    assert.equal((await call('whoami')).kbVerified, 1);
    reads.length = 0; await call('whoami'); assert.deepEqual(reads, ['mentorLab/root/meta/kb']); // không đọc lại kho
    // instance khác thêm tài liệu: chỉ thấy qua rev
    for (let i = 0; i < 45; i++) store.set('mentorLab/root/kb/k' + i, { title: 'k', subject: 'tcdn', verified: true, content: 'c' + i });
    store.set('mentorLab/root/meta/kb', { rev: 99 });
    assert.equal((await call('whoami')).kbVerified, 46);
    await call('kb.delete', { id }); assert.equal((await call('whoami')).kbVerified, 45);
    for (let i = 0; i < 10; i++) store.set('mentorLab/root/kb/k' + i, { title: 'k', subject: 'tcdn', verified: true, content: 'dài '.repeat(225000) });
    store.set('mentorLab/root/meta/kb', { rev: 200 });
    const big = await call('whoami'); assert.equal(big.kbTruncated, true); assert.ok(big.kbVerified < 45);
});

test('Kho: không tạo lại tài liệu đã xoá', async () => {
    const doc = { title: 'A', source: 'S', content: 'x', verified: true };
    await assert.rejects(call('kb.save', { ...doc, id: 'mat' }), e => e.code === 'not-found');
    assert.equal(store.has('mentorLab/root/kb/mat'), false);
    const { id } = await call('kb.save', doc);
    await call('kb.save', { ...doc, id, title: 'B' }); assert.equal(store.get('mentorLab/root/kb/' + id).title, 'B');
});

test('Nhật ký: bỏ loại lỗi trùng, từ chối mức độ lạ, danh sách chia trang', async () => {
    const log = { tool: 'ChatGPT', errorTypes: ["Sai công thức", "Sai công thức"], severity: 'Nặng', prompt: 'p' };
    await call('ailog.add', log);
    const [saved] = [...store].filter(([p]) => p.startsWith('mentorLab/root/ailog/')).map(([, v]) => v);
    assert.deepEqual(saved.errorTypes, ["Sai công thức"]);
    await assert.rejects(call('ailog.add', { ...log, severity: 'Khủng khiếp' }), /Mức độ/);
    store.clear();
    for (const c of ['ailog', 'runs']) {
        for (let i = 0; i < 203; i++) store.set('mentorLab/root/' + c + '/d' + i, { createdAt: i });
        const p1 = await call(c + '.list'); assert.equal(p1.items.length, 200);
        const p2 = await call(c + '.list', { cursor: p1.nextCursor });
        assert.deepEqual([p2.items.map(x => x.id), p2.nextCursor], [['d2', 'd1', 'd0'], null]);
    }
});

test('Gemini: địa chỉ phải là https, không theo chuyển hướng', async () => {
    let opt; reply = (_, o) => { opt = o; return say('ĐÁP ÁN CUỐI: B'); };
    await call('compare', { question: 'x' }); assert.equal(opt.redirect, 'error');
    params.GEMINI_BASE_URL = 'http://la.vn'; try { await assert.rejects(call('compare', { question: 'x' }), /https/); } finally { delete params.GEMINI_BASE_URL; }
});
