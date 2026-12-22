import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeTcvn3, decodeVni, autoDecode, decodeSymbol, fixPrivateUse, fontKind } from '../lib/vnfont.js';
import { parseXml } from '../lib/xml.js';
import { ommlToLatex, tidyLatex } from '../lib/omml.js';
import { docxToMarkdown } from '../lib/docx.js';
import { layoutPage } from '../lib/pdf.js';
import { attachScript, latexToPlain, mergeAdjacentMath } from '../lib/textfix.js';
import { renderMarkdown, analyze } from '../lib/markdown.js';
import { buildIndex } from '../lib/retrieval.js';
import { npv, irr } from '../lib/finance.js';
import { runDeep } from '../lib/ai.js';
import { expertPrompt, NEEDS } from '../lib/prompts.js';

test('giải mã TCVN3 và VNI', () => {
    assert.equal(decodeTcvn3('Tµi chÝnh doanh nghiÖp'), 'Tài chính doanh nghiệp');
    assert.equal(decodeTcvn3('thÈm ®Þnh', { upper: true }), 'THẨM ĐỊNH');
    assert.equal(decodeVni('Taøi chính doanh nghieäp, ñöôïc tính baèng'), 'Tài chính doanh nghiệp, được tính bằng');
    assert.equal(decodeVni('Ngöôøi hoïc öôùc löôïng'), 'Người học ước lượng');
    // byte dạng vùng riêng (PDF)
    assert.equal(decodeTcvn3('T\uF0B5i'), 'Tài');
});

test('tự nhận diện bảng mã cũ, không phá chữ Unicode đúng', () => {
    assert.deepEqual(autoDecode('Gi¸ trÞ hiÖn t¹i rßng cña dù ¸n'), { text: 'Giá trị hiện tại ròng của dự án', enc: 'tcvn3' });
    assert.equal(autoDecode('Giaù trò hieän taïi roøng cuûa döï aùn').enc, 'vni');
    const ok = 'Giá trị hiện tại ròng của dự án, khuyến nghị đầu tư';
    assert.deepEqual(autoDecode(ok), { text: ok, enc: null });
    assert.equal(autoDecode('Café résumé naïve').enc, null);
});

test('phông Symbol và vùng riêng', () => {
    assert.equal(decodeSymbol('S'), 'Σ');
    assert.equal(fixPrivateUse('NPV \uF0B3 0, \uF0E5 CF'), 'NPV ≥ 0, ∑ CF');
    assert.deepEqual(fontKind('ABCDEF+.VnTimeH'), { enc: 'tcvn3', upper: true });
    assert.deepEqual(fontKind('.VnTime'), { enc: 'tcvn3', upper: false });
    assert.equal(fontKind('VNI-Times').enc, 'vni');
    assert.equal(fontKind('TimesNewRomanPSMT'), null);
});

const omml = x => tidyLatex(ommlToLatex(parseXml(x).children[0]));
test('OMML → LaTeX: phân số, tổng, mũ, chỉ số, căn, ngoặc', () => {
    assert.equal(omml('<m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath>'), '\\frac{a}{b}');
    const npvXml = '<m:oMath><m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub><m:r><m:t>t=1</m:t></m:r></m:sub><m:sup><m:r><m:t>n</m:t></m:r></m:sup><m:e><m:f><m:num><m:sSub><m:e><m:r><m:t>CF</m:t></m:r></m:e><m:sub><m:r><m:t>t</m:t></m:r></m:sub></m:sSub></m:num><m:den><m:sSup><m:e><m:d><m:e><m:r><m:t>1+r</m:t></m:r></m:e></m:d></m:e><m:sup><m:r><m:t>t</m:t></m:r></m:sup></m:sSup></m:den></m:f></m:e></m:nary></m:oMath>';
    const tex = omml(npvXml);
    assert.match(tex, /^\\sum_\{t=1\}\^\{n\}/);
    assert.match(tex, /\\frac\{\{\\text\{CF\}\}_\{t\}\}\{\{\(1\+r\)\}\^\{t\}\}/);
    assert.equal(omml('<m:oMath><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e><m:r><m:t>x</m:t></m:r></m:e></m:rad></m:oMath>'), '\\sqrt{x}');
    assert.equal(omml('<m:oMath><m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:d></m:oMath>'), '\\left\\{x\\right.');
    assert.equal(omml('<m:oMath><m:r><m:t>r ≥ 10%</m:t></m:r></m:oMath>'), 'r\\ge 10\\%');
    assert.equal(omml('<m:oMath><m:r><m:t>Lãi suất</m:t></m:r></m:oMath>'), '\\text{Lãi suất}');
});

test('DOCX: phông cũ theo tên, phông trong Style, Symbol, OMML, chỉ số, bảng gộp ô', async () => {
    const doc = `<w:document><w:body>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii=".VnTimeH"/></w:rPr><w:t>c©u 1</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Cu"/></w:pPr><w:r><w:t>Gi¸ trÞ hiÖn t¹i rßng</w:t></w:r></w:p>
<w:p><w:r><w:rPr><w:rFonts w:ascii="VNI-Times"/></w:rPr><w:t xml:space="preserve">Neáu NPV </w:t></w:r><w:r><w:sym w:font="Symbol" w:char="F0B3"/></w:r><w:r><w:t xml:space="preserve"> 0. Lãi (1 + r)</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>n</w:t></w:r><w:r><w:t xml:space="preserve">, CF</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="subscript"/></w:rPr><w:t>0</w:t></w:r></w:p>
<w:p><m:oMathPara><m:oMath><m:r><m:t>x=</m:t></m:r><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Năm</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>0</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>CF</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>400</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:r><w:object><o:OLEObject ProgID="Equation.DSMT4"/></w:object></w:r></w:p>
</w:body></w:document>`;
    const styles = `<w:styles><w:style w:type="paragraph" w:styleId="Cu"><w:name w:val="Cu"/><w:rPr><w:rFonts w:ascii=".VnTime"/></w:rPr></w:style></w:styles>`;
    const files = { 'word/document.xml': doc, 'word/styles.xml': styles };
    const zip = { file: n => (n in files ? { async: async () => files[n] } : null) };
    const r = await docxToMarkdown(zip);
    const lines = r.markdown.split('\n\n');
    assert.equal(lines[0], '# CÂU 1');
    assert.equal(lines[1], 'Giá trị hiện tại ròng');
    assert.equal(lines[2], 'Nếu NPV ≥ 0. Lãi $(1+r)^{n}$, $\\text{CF}_{0}$');
    assert.equal(lines[3], '$$x=\\frac{1}{2}$$');
    assert.equal(lines[4], '| Năm | 0 | 1 |\n| --- | --- | --- |\n| CF |   | 400 |');
    assert.match(lines[5], /MathType/);
    assert.equal(r.stats.omml, 1);
    assert.equal(r.stats.mathtype, 1);
    assert.equal(r.warns.length, 1);
    assert.match(r.raw, /Gi¸ trÞ/); // bản thô vẫn là chữ lỗi như công cụ khác thấy
});

test('PDF: chữ nhỏ lệch dòng thành mũ/chỉ số, cột căn theo toạ độ', () => {
    const it = (x, y, text, size = 12) => ({ x, y, w: text.length * size * 0.5, size, text });
    const items = [
        it(50, 700, 'NPV = CF'), it(98, 697, '0', 8), it(104, 700, ' + CF'), it(134, 697, '1', 8), it(140, 700, '/(1 + r)'), it(188, 706, '1', 8),
        it(50, 660, 'Năm'), it(150, 660, '0'), it(250, 660, '1'), it(350, 660, '2'),
        it(50, 645, 'Dòng tiền'), it(150, 645, '-1.000'), it(250, 645, '600'), it(350, 645, '700'),
        it(50, 630, 'Hệ số'), it(250, 630, '0,909'), it(350, 630, '0,826'),
    ];
    const stats = { scripts: 0, tables: 0 };
    const md = layoutPage(items, stats);
    assert.match(md, /^NPV = \$\\text\{CF\}_\{0\} \+ \\text\{CF\}_\{1\} \/ \(1\+r\)\^\{1\}\$/);
    assert.match(md, /\| Hệ số \|   \| 0,909 \| 0,826 \|/);
    assert.equal(stats.scripts, 3);
    assert.equal(stats.tables, 1);
});

test('LaTeX → chữ thường và gộp công thức', () => {
    assert.equal(latexToPlain('NPV = $\\sum_{t=0}^{n} \\frac{CF_{t}}{(1+r)^{t}}$'), 'NPV = Σₜ₌₀ⁿ CFₜ/((1+r)ᵗ)');
    assert.equal(latexToPlain('$\\sqrt{x}$, giá 100\\$'), '√x, giá 100$');
    assert.equal(attachScript('Lãi (1 + r)', 't', 'sup'), 'Lãi $(1+r)^{t}$');
    assert.equal(mergeAdjacentMath('$a$ + $b$ và $c$'), '$a + b$ và $c$');
});

test('dò lỗi: chữ phông cũ ở bản thô, công thức vỡ và bảng lệch ở bản đã sửa', () => {
    const md = 'Công thức $\\frac{a}{(1+r}$\n\n| A | B |\n| --- | --- |\n| 1 | 2 | 3 |';
    const { flags } = analyze('Gi¸ trÞ hiÖn t¹i rßng cña dù ¸n', md, renderMarkdown(md), {});
    assert.ok(flags.some(f => f.where === 'raw' && /TCVN3/.test(f.msg)));
    assert.ok(flags.some(f => f.where === 'ai' && /ngoặc không khớp/.test(f.msg)));
    assert.ok(flags.some(f => f.where === 'ai' && /Bảng lệch cột/.test(f.msg)));
});

test('prompt chuyên gia được gửi ngầm theo nhu cầu, kèm công cụ tính', async () => {
    assert.equal(Object.keys(NEEDS).length, 4);
    assert.match(expertPrompt('TCDN', 'goi_y'), /KHÔNG đưa ra kết quả số cuối cùng/);
    const index = buildIndex([{ id: 'c5', title: 'Chương 5: Thẩm định dự án', source: 'Giáo trình tr.112', content: 'Giá trị hiện tại ròng NPV bằng tổng dòng tiền chiết khấu theo chi phí vốn. Nếu NPV dương thì chấp nhận dự án.' }]);
    const calls = [];
    const gen = async body => {
        calls.push(body);
        if (calls.length === 1) return { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'npv', args: { rate: 0.1, cashflows: [-1000, 400, 400, 400] } } }] } }] };
        return { candidates: [{ content: { role: 'model', parts: [{ text: 'NPV = -5,2592 [S1]\n\nĐÁP ÁN CUỐI: -5,26' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } };
    };
    const r = await runDeep({ gen, question: 'Tính NPV dự án, chi phí vốn 10%, đầu tư 1000, thu 400 mỗi năm trong 3 năm', index, subjectName: 'TCDN', need: 'giai_chi_tiet' });
    assert.match(calls[0].systemInstruction.parts[0].text, /chuyên gia TCDN/);
    assert.match(calls[0].contents[0].parts[0].text, /^TÀI LIỆU:[\s\S]*\[S1\] Chương 5/);
    assert.equal(r.toolCalls[0].ok, true);
    assert.ok(Math.abs(r.toolCalls[0].result.value - npv(0.1, [-1000, 400, 400, 400])) < 1e-9);
    assert.deepEqual(r.suspiciousNumbers, []);
    assert.equal(r.sources[0].tag, 'S1');
    // hỏi ngoài thư viện → từ chối, không gọi AI
    const n = calls.length;
    const r2 = await runDeep({ gen, question: 'Lịch sử chiến tranh thế giới thứ hai', index, subjectName: 'TCDN' });
    assert.equal(r2.refused, true);
    assert.equal(calls.length, n);
    assert.ok(Math.abs(irr([-1000, 400, 400, 400]).irr - 0.0970) < 1e-3);
});

test('Gemini key dạng mới AQ.… và dạng cũ AIza… đều gửi nguyên vẹn', async () => {
    const { makeGeminiGen } = await import('../lib/ai.js');
    for (const key of ['AQ.Ab8RN6Lx_example-Key.123456789', 'AIzaSyExampleExampleExample_123-45']) {
        let sent = null;
        const gen = makeGeminiGen({ getKey: () => ` ${key} `, fetchImpl: async (url, opt) => { sent = opt.headers['x-goog-api-key']; return { ok: true, status: 200, text: async () => '{"candidates":[]}' }; } });
        await gen({ contents: [] });
        assert.equal(sent, key);
    }
});

test('thư viện nguồn lấy từ ngân hàng đề và kho tài liệu có sẵn', async () => {
    const { subjectToSources, documentsToSources, matchesSubject, defaultSubject } = await import('../lib/library.js');
    const data = { chapters: [
        { name: 'Chương 3: Giá trị thời gian của tiền', questions: [
            { type: 'multiple-choice', question: 'NPV dương nghĩa là gì?', options: ['A. Lỗ', 'B. Tạo giá trị', 'C. Hoà vốn', 'D. Không rõ'], correctIndex: 1, rationales: ['', 'Dự án tạo thêm giá trị cho cổ đông.', '', ''] },
            { type: 'fill-in', question: 'PV của 110 sau 1 năm, r = 10%?', exactAnswer: '100', rationale: 'PV = 110/1,1' },
        ] },
        { name: 'Chương trống', questions: [] },
    ] };
    const src = subjectToSources('Tài chính doanh nghiệp', data);
    assert.equal(src.length, 1);
    assert.equal(src[0].id, 'bank:chuong-3-gia-tri-thoi-gian-cua-tien');
    assert.equal(src[0].count, 2);
    assert.ok(src[0].verified);
    assert.match(src[0].content, /- D\. Không rõ\nĐáp án đúng: B\nGiải thích: Dự án tạo thêm/);
    assert.match(src[0].content, /Đáp án: 100\nLời giải: PV = 110\/1,1/);
    assert.ok(matchesSubject('tài chính doanh nghiệp 1', 'Tài chính doanh nghiệp'));
    assert.ok(matchesSubject('TCDN', 'Tài chính doanh nghiệp'));
    assert.ok(!matchesSubject('Kinh tế vi mô', 'Tài chính doanh nghiệp'));
    const kho = documentsToSources([
        { id: 'a', title: 'Đề cương TCDN', subject: 'TCDN', status: 'approved', url: 'https://drive.google.com/x', type: 'Đề cương', verified: true },
        { id: 'b', title: 'Chờ duyệt', subject: 'TCDN', status: 'pending' },
        { id: 'c', title: 'Vi mô', subject: 'Kinh tế vi mô', status: 'approved' },
        { id: 'd', title: 'Lạ', subject: 'TCDN', status: 'approved', url: 'javascript:alert(1)' },
    ], 'Tài chính doanh nghiệp');
    assert.deepEqual(kho.map(k => k.id), ['kho:a', 'kho:d']);
    assert.ok(kho[0].linkOnly && kho[0].verified && kho[0].url.startsWith('https://'));
    assert.equal(kho[1].url, '');
    assert.equal(defaultSubject(['Kinh tế vi mô', 'Tài chính doanh nghiệp']), 'Tài chính doanh nghiệp');
});

test('PDF: công thức nhiều tầng bị tách dòng thì báo, không biến thành bảng giả', () => {
    const it = (x, y, text, size = 10) => ({ x, y, w: text.length * size * 0.5, size, text });
    // F15: DOL = %ΔEBIT / %ΔQ ,   DFL = EBIT / (EBIT − I) — tử và mẫu cách dòng chính chưa tới 1 cỡ chữ
    const items = [
        it(30, 500, 'F15 – Đòn bẩy hoạt động và đòn bẩy tài chính.'),
        it(70, 476, '%ΔEBIT'), it(200, 476, 'EBIT'),
        it(30, 469, 'DOL ='), it(110, 469, ','), it(150, 469, 'DFL ='),
        it(74, 462, '%ΔQ'), it(196, 462, 'EBIT − I'),
        it(30, 430, 'Lãi suất 10%/năm, thuế suất 20%.'),
    ];
    const stats = { scripts: 0, tables: 0 };
    const md = layoutPage(items, stats);
    assert.doesNotMatch(md, /\|/);
    assert.equal(stats.tables, 0);
    assert.equal(stats.brokenMath, 1);
    assert.match(stats.brokenMathAt[0], /DOL =/);
});

test('PDF: bảng số liệu sát cột, ô chữ xuống dòng và số âm vẫn thành bảng đúng', () => {
    const it = (x, y, text, size = 10) => ({ x, y, w: text.length * size * 0.5, size, text });
    const items = [
        it(30, 600, 'Năm'), it(120, 600, '0'), it(170, 600, '1'), it(220, 600, '2'),
        it(30, 585, 'Dòng tiền'), it(105, 578, '(1.000)'), it(160, 578, '250'), it(210, 578, '300'),
        it(30, 571, '(CF)'),
        it(30, 556, 'Chênh lệch'), it(105, 556, '−0,20'), it(160, 556, '1,29'), it(210, 556, '−1,5'),
        it(30, 520, 'Đoạn văn thường sau bảng.'),
    ];
    const stats = { scripts: 0, tables: 0 };
    const md = layoutPage(items, stats);
    assert.equal(stats.tables, 1);
    assert.match(md, /\| Dòng tiền \(CF\) \| \(1\.000\) \| 250 \| 300 \|/);
    assert.match(md, /\| Chênh lệch \| −0,20 \| 1,29 \| −1,5 \|/);
    assert.ok(!stats.brokenMath);
});

test('Dò lỗi: chỉ vào dòng công thức bị tách', () => {
    const md = 'Đề bài\nn CF\nNPV = ∑ − C0\nt=1 (1+r)';
    const { flags } = analyze('', md, renderMarkdown(md), { brokenMath: ['NPV = ∑ − C0'] });
    const f = flags.find(f => /tách dòng/.test(f.msg));
    assert.equal(f.line, 3);
});

test('Gemini: model quá tải thì thử lại rồi chuyển sang model dự phòng', async () => {
    const { makeGeminiGen } = await import('../lib/ai.js');
    const calls = [];
    const fetchImpl = async url => {
        const m = /models\/([^:]+):/.exec(url)[1];
        calls.push(m);
        if (m === 'gemini-3.5-flash-lite') return { ok: false, status: 503, text: async () => JSON.stringify({ error: { message: 'high demand' } }) };
        if (m === 'gemini-3.1-flash-lite') return { ok: false, status: 404, text: async () => JSON.stringify({ error: { message: 'not found' } }) };
        return { ok: true, status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }) };
    };
    let used = null;
    const gen = makeGeminiGen({ getKey: () => 'AQ.12345678901234567890', fetchImpl, wait: async () => {}, onModel: m => { used = m; } });
    const r = await gen({ contents: [] });
    assert.equal(r.candidates[0].content.parts[0].text, 'ok');
    assert.deepEqual(calls, ['gemini-3.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash']);
    assert.equal(used, 'gemini-3.6-flash');
    const busy = makeGeminiGen({ getKey: () => 'AQ.12345678901234567890', fetchImpl: async () => ({ ok: false, status: 503, text: async () => '{}' }), wait: async () => {} });
    await assert.rejects(busy({ contents: [] }), /quá tải/);
    const bad = makeGeminiGen({ getKey: () => 'AQ.12345678901234567890', fetchImpl: async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: { message: 'API key not valid' } }) }), wait: async () => {} });
    await assert.rejects(bad({ contents: [] }), /key không hợp lệ/);
});
