import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGeminiGen, runDeep, runGeneral, runTranscribe, FALLBACK_MODELS } from '../lib/ai.js';
import { buildIndex } from '../lib/retrieval.js';
import { sourceTooLong, MAX_SOURCE_BYTES } from '../lib/store.js';
import { linkCites } from '../lib/markdown.js';

const reply = (status, body) => ({ ok: status === 200, status, text: async () => JSON.stringify(body) });
const err = (status, message, reason) => reply(status, { error: { message, details: reason ? [{ reason }] : undefined } });
const OK = reply(200, { candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] });
/* answers: danh sách phản hồi theo thứ tự gọi (phần tử cuối lặp lại); trả về số lần đã gọi */
const setup = (answers, opt = {}) => {
    const s = { n: 0 };
    s.gen = makeGeminiGen({ getKey: () => 'AQ.12345678901234567890', wait: async () => { }, fetchImpl: async (u, o) => { const a = answers[Math.min(s.n++, answers.length - 1)]; return typeof a === 'function' ? a(u, o) : a; }, ...opt });
    return s;
};
const hang = (u, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(Object.assign(new Error('x'), { name: 'AbortError' }))));

test('key sai: dừng ngay, không thử lần lượt các model', async () => {
    for (const a of [err(400, 'Request failed', 'API_KEY_INVALID'), err(400, 'API_KEY_INVALID'), err(400, 'API key expired. Please renew the API key.'), err(401, 'no')]) {
        const s = setup([a]);
        await assert.rejects(s.gen({}), /key không hợp lệ/);
        assert.equal(s.n, 1);
    }
    const s = setup([err(403, 'Requests from referer are blocked.', 'API_KEY_HTTP_REFERRER_BLOCKED')]);
    await assert.rejects(s.gen({}), /không được phép/);
    assert.equal(s.n, 1);
});

test('lỗi yêu cầu (400) không bị lỗi quá tải của model khác che mất', async () => {
    await assert.rejects(setup([err(503, 'busy'), err(503, 'busy'), err(400, 'Unsupported field abc')]).gen({}), /Unsupported field abc/);
    await assert.rejects(setup([err(503, 'busy'), err(503, 'busy'), err(404, 'not found')]).gen({}), /quá tải/);
    await assert.rejects(setup([err(429, 'quota')]).gen({}), /hết lượt/);
    assert.ok(await setup([err(400, 'model này không hỗ trợ'), OK]).gen({}));
});

test('hạn thời gian chung cho cả chuỗi thử lại; mất mạng thì dừng sớm; huỷ được', async () => {
    const t0 = Date.now(), s = setup([hang]);
    await assert.rejects(s.gen({}, { timeoutMs: 60, totalMs: 90 }), /quá lâu/);
    assert.ok(Date.now() - t0 < 1000);
    assert.ok(s.n < FALLBACK_MODELS.length, 'không chờ đủ mọi model');
    await assert.rejects(setup([OK]).gen({}, { deadline: Date.now() - 1 }), /quá lâu/);
    const off = setup([() => { throw new TypeError('Failed to fetch'); }]);
    await assert.rejects(off.gen({}), /Không kết nối/);
    assert.equal(off.n, 2);
    const ctrl = new AbortController(), c = setup([hang]);
    setTimeout(() => ctrl.abort(), 20);
    await assert.rejects(c.gen({}, { signal: ctrl.signal }), /huỷ/);
    assert.equal(c.n, 1);
});

const index = buildIndex([{ id: 'd', title: 'NPV', content: 'NPV là hiện giá thuần của dự án.' }]);
const cand = (text, finishReason, extra = []) => ({ candidates: [{ content: { role: 'model', parts: [...(text ? [{ text }] : []), ...extra] }, finishReason }] });
const seq = list => { let i = 0; const f = async () => list[Math.min(i++, list.length - 1)]; f.count = () => i; return f; };

test('AI bị chặn hoặc trả trống: báo lý do, không trả câu trống', async () => {
    for (const [reason, re] of [['SAFETY', /an toàn/], ['RECITATION', /bản quyền/], ['MAX_TOKENS', /độ dài/], ['STOP', /trống/]]) {
        await assert.rejects(runGeneral({ gen: seq([cand('', reason)]), question: 'x' }), re, reason);
        await assert.rejects(runDeep({ gen: seq([cand('', reason)]), question: 'NPV', index }), re, reason);
        await assert.rejects(runTranscribe({ gen: seq([cand('', reason)]), mimeType: 'image/png', dataBase64: 'AAAA' }), re, reason);
    }
    // Có chữ nhưng dừng giữa chừng: vẫn trả lời, kèm cảnh báo.
    const r = await runDeep({ gen: seq([cand('Một phần', 'RECITATION')]), question: 'NPV', index });
    assert.equal(r.answer, 'Một phần'); assert.match(r.stopNote, /bản quyền/);
    assert.equal((await runGeneral({ gen: seq([cand('x', 'MAX_TOKENS')]), question: 'x' })).truncated, true);
    assert.equal((await runDeep({ gen: seq([cand('x', 'STOP')]), question: 'NPV', index })).stopNote, null);
});

test('hết vòng gọi công cụ thì báo rõ; gọi công cụ hỏng cú pháp thì hỏi lại một lần', async () => {
    const call = { functionCall: { name: 'calc', args: { expression: '1+1' } } };
    await assert.rejects(runDeep({ gen: seq([cand('', 'STOP', [call])]), question: 'NPV', index, maxToolRounds: 3 }), /3 lần/);
    assert.equal((await runDeep({ gen: seq([cand('', 'MALFORMED_FUNCTION_CALL'), cand('xong', 'STOP')]), question: 'NPV', index })).answer, 'xong');
    const bad = seq([cand('', 'MALFORMED_FUNCTION_CALL')]);
    await assert.rejects(runDeep({ gen: bad, question: 'NPV', index }), /sai cách/);
    assert.equal(bad.count(), 2);
});

test('giới hạn nguồn tính theo byte UTF-8, không theo số ký tự', () => {
    assert.equal(sourceTooLong('a'.repeat(MAX_SOURCE_BYTES)), null);
    assert.match(sourceTooLong('ế'.repeat(400000)), /ít nhất 2 nguồn/); // 400.000 ký tự nhưng 1,2 MB
    assert.equal(sourceTooLong(''), null);
});

test('nhãn [S1] chỉ thành nút ở chữ thường', () => {
    const f = h => linkCites(h, t => '<b>' + t + '</b>');
    assert.equal(f('<p>theo [S1] và [S2; S3]</p>'), '<p>theo <b>S1</b> và <b>S2</b><b>S3</b></p>');
    for (const h of ['<span title="lỗi [S1]">x</span>', '<code>arr[S1]</code>', '<pre><code>a[S1]</code> [S1]</pre>', '<span class="katex"><span>x</span>[S1]</span>', '<span class="tex-err" title="[S1]">[S1]</span>']) assert.equal(f(h), h);
    assert.equal(f('<code>a[S1]</code> [S1]<br>[S2]'), '<code>a[S1]</code> <b>S1</b><br><b>S2</b>');
    assert.equal(f('<span class="katex"><span><span>a</span></span></span> [S1]'), '<span class="katex"><span><span>a</span></span></span> <b>S1</b>');
});
