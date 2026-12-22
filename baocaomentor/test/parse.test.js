import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoDecode, isLegacyText, fontKind, mapOutsideMath, escapeCell, decodeTcvn3 } from '../lib/vnfont.js';
import { docxToMarkdown } from '../lib/docx.js';
import { pdfToMarkdown, layoutPage } from '../lib/pdf.js';
import { renderMarkdown } from '../lib/markdown.js';
import { texToPlain } from '../lib/textfix.js';

const STYLES = '<w:styles><w:style w:type="paragraph" w:styleId="Cu"><w:name w:val="Cu"/><w:rPr><w:rFonts w:ascii=".VnTime"/></w:rPr></w:style></w:styles>';
const p = x => '<w:p>' + x + '</w:p>';
const r = (t, font) => '<w:r>' + (font ? '<w:rPr><w:rFonts w:ascii="' + font + '"/></w:rPr>' : '') + '<w:t xml:space="preserve">' + t + '</w:t></w:r>';
const word = async body => {
    const files = { 'word/document.xml': '<w:document><w:body>' + body + '</w:body></w:document>', 'word/styles.xml': STYLES };
    return (await docxToMarkdown({ file: n => n in files ? { async: async () => files[n] } : null })).markdown;
};
/* pages: mỗi trang là danh sách [chữ, tên phông, x, y] */
const pdf = async pages => (await pdfToMarkdown({
    getDocument: () => ({ promise: Promise.resolve({
        numPages: pages.length,
        getPage: async i => ({
            getTextContent: async () => ({ styles: {}, items: pages[i - 1].map(([str, fontName, x, y]) => ({ str, fontName, transform: [10, 0, 0, 10, x, y], width: str.length * 5, hasEOL: true })) }),
            getOperatorList: async () => { }, commonObjs: { get: n => ({ name: 'ABCDEF+' + n }) },
        }),
    }) }),
}, null)).markdown.replace(/<!-- Trang \d+ -->\n/g, '');

test('chữ Unicode có × ÷ · không bị coi là TCVN3', () => {
    for (const s of ['Tính lãi: 100 × 1,1 × 1,1 · 3 với lãi kép', '100 × 1,1 × 1,1', 'PMT × [1 − (1 + r)^(−n)] / r = 140 × 2 ÷ 3, n = 12 tháng', 'Café × 2 × 3', 'lãi giá có là má của'])
        assert.deepEqual(autoDecode(s), { text: s, enc: null }, s);
    // Mã cũ thật, kể cả nằm cạnh chữ Unicode, vẫn được sửa và giữ dấu nhân.
    assert.equal(autoDecode('Tµi chÝnh doanh nghiÖp 2 × 3').text, 'Tài chính doanh nghiệp 2 × 3');
    assert.equal(autoDecode('Giá trị hiÖn t¹i rßng cña dù ¸n').text, 'Giá trị hiện tại ròng của dự án');
    assert.equal(decodeTcvn3('×'), 'ì');
});

test('nhận biết chữ khai báo phông cũ nhưng đã là Unicode', () => {
    const k = fontKind('.VnTime');
    assert.equal(isLegacyText('lãi suất', k), false);
    assert.equal(isLegacyText('l·i suÊt', k), true);
    assert.equal(isLegacyText('cã', k), null);
});

test('PDF phông .VnTime: Unicode giữ nguyên, mã cũ thật vẫn giải mã', async () => {
    assert.equal(await pdf([[['lá có nó má 2 × 3 = 6 ÷ 2', '.VnTime', 30, 700]]]), 'lá có nó má 2 × 3 = 6 ÷ 2');
    // "cã" một mình thì không rõ, nhưng trang sau cho thấy phông này là mã cũ.
    assert.equal(await pdf([[['cã', '.VnTime', 30, 700]], [['Gi¸ trÞ hiÖn t¹i rßng', '.VnTime', 30, 700]]]), 'có\n\nGiá trị hiện tại ròng');
    assert.equal(await pdf([[['c©u 1', '.VnTimeH', 30, 700]]]), 'CÂU 1');
});

test('Word phông .VnTime: Unicode giữ nguyên, mã cũ thật vẫn giải mã', async () => {
    assert.equal(await word(p(r('lãi suất có giá 2 × 3', '.VnTime')) + p(r('có lá má', '.VnTime'))), 'lãi suất có giá 2 × 3\n\ncó lá má');
    assert.equal(await word(p(r('cã l·i', '.VnTime')) + p(r('cã', '.VnTime'))), 'có lãi\n\ncó');
    assert.equal(await word(p(r('cã', '.VnTime'))), 'có');
});

test('Word: phông của đoạn văn không áp vào công thức', async () => {
    const math = (t, font) => '<m:oMath><m:r>' + (font ? '<w:rPr><w:rFonts w:ascii="' + font + '"/></w:rPr>' : '') + '<m:t>' + t + '</m:t></m:r></m:oMath>';
    assert.equal(await word(p('<w:pPr><w:pStyle w:val="Cu"/></w:pPr>' + math('a×b÷c'))), '$a\\times b\\div c$');
    assert.equal(await word(p(math('a×b', '.VnTime'))), '$a\\times b$');
    assert.equal(await word(p(math('l·i suÊt', '.VnTime'))), '$\\text{lãi suất}$');
});

test('ký hiệu tiền $ không che chữ mã cũ nằm giữa', async () => {
    assert.equal(await word(p(r('Vèn $100 cho tµi chÝnh doanh nghiÖp $200'))), 'Vốn \\$100 cho tài chính doanh nghiệp \\$200');
    assert.equal(mapOutsideMath('a \\$1 b $x_{1}\\$$ c', s => s.toUpperCase()), 'A \\$1 B $x_{1}\\$$ C');
});

const row = (y, ...c) => c.map((text, i) => ({ x: 30 + i * 150, y, w: text.length * 5, size: 10, text }));
test('PDF: bảng tài chính có ô "-", "Doanh thu,", giá $ vẫn là bảng', () => {
    const stats = { scripts: 0, tables: 0 };
    const md = layoutPage([...row(700, 'Chỉ tiêu', '2024', '2025'), ...row(685, 'Doanh thu,', '$900', '$950'), ...row(670, 'Nợ vay', '-', '500'), ...row(655, '- Nợ dài hạn', '100', '–')], stats);
    assert.equal(stats.tables, 1);
    assert.match(md, /\| Nợ vay \| - \| 500 \|/);
    assert.match(md, /\| - Nợ dài hạn \| 100 \| – \|/);
    // Phân số nhiều tầng vẫn không bị dựng thành bảng giả.
    const s2 = { scripts: 0, tables: 0 };
    layoutPage([...row(500, 'EBIT', 'Q'), ...row(493, 'DOL =', '− EBIT')], s2);
    assert.equal(s2.tables, 0);
});

test('ô bảng: | trong công thức, mã, và $ tiền tệ không làm vỡ cột', async () => {
    assert.equal(escapeCell('a|b $|x|$ $\\|v\\|$'), 'a\\|b $\\vert x\\vert$ $\\Vert v\\Vert$');
    // Dấu cách trước $ đóng sẽ làm phần hiển thị không nhận ra công thức.
    assert.match(renderMarkdown('| ' + escapeCell('$|x|$') + ' | 2 |\n| --- | --- |').html, /<code>\\vert x\\vert<\/code>/);
    const cols = md => (renderMarkdown('| A | B |\n| --- | --- |\n' + md).html.match(/<td/g) || []).length;
    for (const row of ['| Giá \\$100 | \\$80 |', '| Giá $100 | $80 |', '| $|x|$ | 2 |', '| `a|b` | 2 |', '| a\\|b | 2 |', '| \\$5 | $x$ |']) assert.equal(cols(row), 2, row);
    assert.equal(texToPlain('\\vert x\\vert '), '|x|');
    // gridSpan vô lý trong file hỏng không làm tràn bộ nhớ.
    const md = await word('<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="999999999"/></w:tcPr>' + p(r('x')) + '</w:tc></w:tr></w:tbl>');
    assert.ok(md.length < 1000);
});
