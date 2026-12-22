import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, analyze, setKatex } from '../lib/markdown.js';
import { autoDecode, fixPrivateUse, fontKind, decodeByFont } from '../lib/vnfont.js';
import { attachScript } from '../lib/textfix.js';
import { mathText, ommlToLatex } from '../lib/omml.js';
import { parseXml } from '../lib/xml.js';
import { docxToMarkdown } from '../lib/docx.js';
import { pdfToMarkdown } from '../lib/pdf.js';
import { calc, runTool, safeRunTool } from '../lib/finance.js';
import { chunkText, buildIndex } from '../lib/retrieval.js';
import { runDeep, withDocs } from '../lib/ai.js';
import { expertPrompt } from '../lib/prompts.js';
import { questionToMarkdown, subjectToSources, matchesSubject } from '../lib/library.js';
import { createLocalStore } from '../lib/store.js';
import { onRequest } from '../../functions/_middleware.js';

const html = md => renderMarkdown(md).html.replace(/ data-line="\d+"/g, '').replace(/\n/g, '');
const flags = md => analyze('', md, renderMarkdown(md), null).flags.filter(f => f.where === 'ai').map(f => f.msg);

test('Markdown: khối mã, trích dẫn, link, danh sách nhiều cấp', () => {
    assert.equal(html('```js\na < b **x** $y$\n```\nsau'), '<pre><code>a &lt; b **x** $y$</code></pre><p>sau</p>');
    assert.equal(html('> một\n> **hai**'), '<blockquote>một<br><strong>hai</strong></blockquote>');
    assert.equal(html('[UEH](https://ueh.edu.vn)'), '<p><a href="https://ueh.edu.vn" target="_blank" rel="noopener noreferrer">UEH</a></p>');
    assert.ok(!html('[x](javascript:alert(1))').includes('<a'));
    assert.match(html('[x](https://a.vn/"onclick="alert)'), /href="https:\/\/a\.vn\/&quot;onclick=&quot;alert" target/); // dấu nháy không thoát ra khỏi href
    assert.equal(html('- a\n  - b\n  - c\n- d'), '<ul><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ul>');
    assert.equal(html('1. a\n   - b\n2. c'), '<ol><li>a<ul><li>b</li></ul></li><li>c</li></ol>');
    assert.equal(html('1. a\n\nchữ\n\n2. b'), '<ol><li>a</li></ol><p>chữ</p><ol start="2"><li>b</li></ol>');
    assert.equal(html('  - a\n- b'), '<ul><li>a</li></ul><ul><li>b</li></ul>');
});

test('Markdown: mã và công thức trong chữ đậm, dấu \\ thoát, ghi chú, $$', () => {
    assert.equal(html('`a **b** $c$`'), '<p><code>a **b** $c$</code></p>');
    assert.equal(html('**NPV $x$ là**'), '<p><strong>NPV <code>x</code> là</strong></p>');
    assert.equal(html('\\1. Mở đầu'), '<p>1. Mở đầu</p>');
    assert.equal(html('\\> Trích'), '<p>&gt; Trích</p>');
    assert.equal(html('a\n<!-- ghi\nchú -->\nb'), '<p>a</p><p>b</p>');
    assert.equal(html('$$a$$ + b'), '<p><code>a</code> + b</p>');
    assert.equal(html('$$\na\n$$ rồi b'), '<div><code>a</code></div><p>rồi b</p>'.replace('<p>rồi', '<p> rồi'));
    const r = renderMarkdown('$$a\n\nphần sau');
    assert.ok(r.html.includes('phần sau</p>')); assert.equal(r.errors.length, 1);
    assert.match(html('|a|b|\n|-|-|\n|1|2|'), /<thead>.*<tbody><tr class=""><td>1/);
    assert.match(html('|a|b|\n|---|---|\n|x|1|\n|-|-|\n|y|2|'), /<td>-<\/td>/);
});

test('Dò lỗi: không báo nhầm giá tiền, khoảng nửa mở, chữ in hoa', () => {
    for (const s of ['Giá $100', 'Giá 100$ mỗi cổ phiếu', '$x \\in (0, 1]$', 'Ý KIẾN WACC NPV EBITDA', '100 × 1,1 × 1,1']) assert.deepEqual(flags(s), [], s);
    assert.match(flags('Tính $x^2 + 1')[0], /không khép/);
    assert.match(flags('$\\frac{\\text{a}}{}$')[0], /Phân số thiếu/);
    assert.deepEqual(flags('$\\frac{\\text{a}}{b}$ và $\\frac12$'), []);
    assert.match(flags('$(1 + r$')[0], /ngoặc không khớp/);
    assert.match(flags('Tµi chÝnh')[0], /phông cũ/);
    assert.equal(analyze('bao_cao_1.docx', 'file bao_cao_1.docx', renderMarkdown('x'), null).sym.find(s => /dưới/.test(s[0])).slice(1).join(), '0,0');
});

test('Phông: dấu đầu dòng Wingdings, chữ in hoa .VnTimeH', () => {
    assert.equal(fixPrivateUse('\uF0A7 Mục\n\uF0D8 Hai'), '• Mục\n• Hai');
    assert.equal(fixPrivateUse('Đúng \uF0FC'), 'Đúng ✓');
    assert.equal(fixPrivateUse('x \uF0B3 1'), 'x ≥ 1');
    assert.equal(decodeByFont('\u00FC', fontKind('Wingdings')), '✓');
    assert.equal(autoDecode('TµI CHÝNH DOANH NGHIÖP').text, 'TÀI CHÍNH DOANH NGHIỆP');
    assert.equal(autoDecode('Tµi chÝnh doanh nghiÖp').text, 'Tài chính doanh nghiệp');
});

test('Chỉ số: không cắt chữ Việt hay link, không sinh công thức lỗi', () => {
    assert.equal(attachScript('Năm', '2', 'sup'), 'Năm${}^{2}$');
    assert.equal(attachScript('xem https://a.vn/b', '1', 'sup'), 'xem https://a.vn/b${}^{1}$');
    assert.equal(attachScript('CF', '1', 'sub'), '$CF_{1}$'.replace('CF', mathText('CF')));
    assert.equal(attachScript('$x_{1}$', '2', 'sub'), '$x_{12}$');
    assert.equal(attachScript('$x_{1}$', '2', 'sup'), '$x_{1}^{2}$');
    assert.equal(attachScript('$x_{1}^{a}$', '2', 'sub'), '$x_{12}^{a}$');
    assert.equal(attachScript('β', 'i', 'sub'), '$\\beta _{i}$');
    assert.equal(attachScript('(\\$5)', '2', 'sup'), '$(\\$5)^{2}$');
});

test('Công thức Word: ln x, ngoặc phân số ngang, dấu ngăn trống, nhiều dòng', () => {
    const T = (x, n = 'm:oMath') => ommlToLatex(parseXml('<' + n + '>' + x + '</' + n + '>').children[0]).replace(/ +/g, ' ').trim();
    const r = t => '<m:r><m:t>' + t + '</m:t></m:r>';
    assert.equal(mathText('ln x').replace(/ +/g, ' '), '\\ln x');
    assert.equal(mathText('chi phí vốn'), '\\text{chi phí vốn}');
    const lin = (a, b) => T('<m:f><m:fPr><m:type m:val="lin"/></m:fPr><m:num>' + r(a) + '</m:num><m:den>' + r(b) + '</m:den></m:f>');
    assert.equal(lin('a+b', 'c'), '\\left(a+b\\right)/c');
    assert.equal(lin('a', 'b'), 'a/b');
    assert.ok(!T('<m:d><m:dPr><m:sepChr m:val=""/></m:dPr><m:e>' + r('a') + '</m:e><m:e>' + r('b') + '</m:e></m:d>').includes('.'));
    assert.equal(T('<m:oMath>' + r('a') + '</m:oMath><m:oMath>' + r('b') + '</m:oMath>', 'm:oMathPara'), '\\begin{gathered}a \\\\ b\\end{gathered}');
});

const word = async (body, extra = {}) => { const files = { 'word/document.xml': '<w:document>' + body + '</w:document>', ...extra }; return docxToMarkdown({ file: n => n in files ? { async: async () => files[n] } : null }); };
const P = (t, pr = '') => '<w:p>' + (pr ? '<w:pPr>' + pr + '</w:pPr>' : '') + '<w:r><w:t>' + t + '</w:t></w:r></w:p>';
const N = (id, l) => '<w:numPr><w:ilvl w:val="' + l + '"/><w:numId w:val="' + id + '"/></w:numPr>';

test('Word: đánh số tự động, nhiều cấp', async () => {
    const lvl = (i, f, t) => '<w:lvl w:ilvl="' + i + '"><w:start w:val="1"/><w:numFmt w:val="' + f + '"/><w:lvlText w:val="' + t + '"/></w:lvl>';
    const num = '<w:numbering><w:abstractNum w:abstractNumId="0">' + lvl(0, 'decimal', 'Câu %1.') + lvl(1, 'upperLetter', '%2.') + '</w:abstractNum><w:abstractNum w:abstractNumId="1">' + lvl(0, 'decimal', '%1.') + lvl(1, 'bullet', '·') + '</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>';
    const md = async b => (await word('<w:body>' + b + '</w:body>', { 'word/numbering.xml': num })).markdown;
    assert.equal(await md(P('NPV?', N(1, 0)) + P('Lỗ', N(1, 1)) + P('Lãi', N(1, 1)) + P('IRR?', N(1, 0)) + P('Cao', N(1, 1))), 'Câu 1. NPV?\n\n  - A. Lỗ\n  - B. Lãi\n\nCâu 2. IRR?\n\n  - A. Cao');
    assert.equal(await md(P('a', N(2, 0)) + P('b', N(2, 1)) + P('c', N(2, 0))), '1. a\n  - b\n2. c');
    assert.equal(await md(P('thường', N(0, 0))), 'thường');
    assert.equal((await word('<w:body>' + P('x', N(9, 0)) + '</w:body>')).markdown, '- x');
});

test('Word: khung chữ, chú thích, file thiếu nội dung', async () => {
    const box = '<w:txbxContent>' + P('trong khung') + '</w:txbxContent>';
    const ac = '<w:p><w:r><w:t>ngoài</w:t></w:r><w:r><mc:AlternateContent><mc:Choice><w:drawing>' + box + '</w:drawing></mc:Choice><mc:Fallback><w:pict>' + box + '</w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>';
    assert.equal((await word('<w:body>' + ac + '</w:body>')).markdown, 'ngoài\n\ntrong khung');
    const fn = '<w:body><w:p><w:r><w:t>WACC</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="2"/></w:r></w:p></w:body>';
    assert.equal((await word(fn, { 'word/footnotes.xml': '<w:footnotes><w:footnote w:id="2">' + P('Chi phí vốn') + '</w:footnote></w:footnotes>' })).markdown, 'WACC [chú thích 1]\n\nChú thích 1: Chi phí vốn');
    await assert.rejects(word('<w:x/>'), /w:body/);
});

test('PDF: bỏ hình mờ nằm xiên', async () => {
    const it = (str, y, t) => ({ str, fontName: 'F', transform: [...t, 50, y], width: str.length * 5, hasEOL: true });
    const page = { getTextContent: async () => ({ styles: {}, items: [it('Dòng một', 700, [10, 0, 0, 10]), it('BẢN NHÁP', 690, [30, 30, -30, 30]), it('Dòng hai', 680, [10, 0, 0, 10])] }), getOperatorList: async () => { }, commonObjs: { get: () => ({ name: 'Arial' }) } };
    const r = await pdfToMarkdown({ getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: async () => page }) }) }, null);
    assert.ok(!r.markdown.includes('NHÁP') && r.markdown.includes('Dòng hai'));
    assert.ok(r.warns.some(w => /nằm xiên/.test(w)));
});

test('Máy tính: làm tròn, vượt giới hạn, dấu cách lạ', () => {
    for (const [e, v] of [['round(2.345, 2)', 2.35], ['round(-2.5)', -3], ['round(0.0000001, 2)', 0], ['round(1234, -2)', 1200], ['1\u00a0+\n2', 3]]) assert.equal(calc(e), v, e);
    assert.throws(() => calc('round(1, 0.5)'), /số nguyên/);
    assert.throws(() => runTool('fv', { rate: 1, nper: 1000, pv: 1e300 }), /giới hạn/);
    assert.equal(safeRunTool('npv', null).ok, false);
});

test('Tìm nguồn: không cắt giữa từ, bỏ đoạn trùng, tiêu đề trống', () => {
    const text = Array.from({ length: 400 }, (_, i) => 'từ' + i).join(' '), all = new Set(text.split(' '));
    const c = chunkText(text);
    assert.ok(c.length > 1 && c.every(x => x.length <= 900 && x.split(' ').every(w => all.has(w))));
    assert.deepEqual(new Set(c.join(' ').split(' ')), all);
    assert.ok(chunkText('x'.repeat(2000)).join('').length === 2000);
    const i = buildIndex([{ id: 'a', content: 'NPV là hiện giá' }, { id: 'b', title: 'B', content: 'NPV  là hiện giá' }]);
    assert.equal(i.N, 1); assert.ok(!i.df.has('undefined'));
});

test('AI: mốc tài liệu, lịch sử cũ không làm căn cứ', async () => {
    const [a, b] = [withDocs('x', 'q'), withDocs('x', 'q')]; assert.notEqual(a, b); assert.match(a, /CÂU HỎI: q$/);
    const index = buildIndex([{ id: 'd', title: 'NPV', content: 'NPV là hiện giá thuần' }]);
    const run = (answer, opt = {}) => runDeep({ index, question: 'NPV', ...opt, gen: async () => ({ candidates: [{ content: { parts: [{ text: answer }] }, finishReason: 'STOP' }] }) });
    const history = [{ q: 'x', a: 'số 98765' }, ...Array(6).fill({ q: 'y', a: 'z' })];
    assert.deepEqual((await run('98765', { history })).suspiciousNumbers, ['98765']);
    assert.ok(!expertPrompt(undefined, 'cham_bai').includes('undefined'));
});

test('Thư viện: đáp án hỏng, câu rỗng, tên môn gần giống', () => {
    assert.ok(!questionToMarkdown({ question: 'x', options: ['a', 'b'], correctIndex: 7 }, 1).includes('Đáp án'));
    assert.equal(subjectToSources('M', { chapters: [{ name: 'C', questions: [null, { question: 'x' }] }] })[0].count, 1);
    const all = ['Kế toán', 'Kế toán tài chính', 'Thuế'];
    const of = d => all.filter(s => matchesSubject(d, s, all));
    assert.deepEqual(of('Kế toán'), ['Kế toán']);
    assert.deepEqual(of('Kế toán tài chính'), ['Kế toán tài chính']);
    assert.deepEqual(of('Kế toán tài chính 1'), ['Kế toán tài chính']);
    assert.deepEqual(of('T'), ['Thuế']); // viết tắt đúng một chữ cái đầu
    assert.deepEqual(of('Th'), []);
});

test('Kho trên máy: mở lỗi rồi mở lại được', async () => {
    let n = 0;
    globalThis.indexedDB = { open: () => { const req = {}; queueMicrotask(() => { if (n++ === 0) { req.error = new Error('bận'); req.onerror(); } else { req.result = {}; req.onsuccess(); } }); return req; } };
    try { const st = createLocalStore(); await assert.rejects(st.probe(), /bận/); await st.probe(); } finally { delete globalThis.indexedDB; }
});

test('Trang mentor không cho trang khác nhúng', async () => {
    const res = await onRequest({ request: new Request('https://x.vn/ef22f1y62zcs777r/app.js'), env: { ASSETS: { fetch: async () => new Response('ok') } }, next: () => new Response('next') });
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});
