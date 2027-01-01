import { renderMarkdown, esc, setKatex, linkCites } from './lib/markdown.js';
import { docxToMarkdown } from './lib/docx.js';
import { pdfToMarkdown } from './lib/pdf.js';
import { autoDecode, fixPrivateUse, normalizeText } from './lib/vnfont.js';
import { buildIndex, search } from './lib/retrieval.js';
import { makeGeminiGen, runDeep, runTranscribe } from './lib/ai.js';
import { NEEDS } from './lib/prompts.js';
import { describeCall } from './lib/toolview.js';
import { createLocalStore } from './lib/store.js';
import { fileKind, decodeText, MAX_FILE_BYTES } from './lib/files.js';
import { defaultSubject } from './lib/library.js';
import { createPool, gatherSources, isPoolAdmin, POOL_RULES, COMMON } from './lib/pool.js';

const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
const PDF = CDN + 'pdf.js/3.11.174/pdf.min.js', PDF_WORKER = '/assets/vendor/pdf-worker-3.11.174.min.js', ZIP = CDN + 'jszip/3.10.1/jszip.min.js';
const KATEX = CDN + 'KaTeX/0.16.9/katex.min.js', KATEX_CSS = CDN + 'KaTeX/0.16.9/katex.min.css';
const SRI = {
    [PDF]: 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e',
    [ZIP]: 'sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG',
    [KATEX]: 'sha384-XjKyOOlGwcjNTAIQHIpgOno0Hl1YQqzUOEleOLALmuqehneUG+vnGctmUb0ZY0l8',
    [KATEX_CSS]: 'sha384-n8MVd4RsNIU0tAv4ct0nTaAbDJwPJzDEaqSD1odI+WdtXRGWt2kTvGFasHpSy3SV',
};
const loaded = new Map();
function load(url) {
    if (!loaded.has(url)) loaded.set(url, new Promise((ok, fail) => {
        const css = url.endsWith('.css'), el = document.createElement(css ? 'link' : 'script');
        el.integrity = SRI[url]; el.crossOrigin = 'anonymous'; el.referrerPolicy = 'no-referrer';
        el.onload = () => ok();
        el.onerror = () => { el.remove(); loaded.delete(url); fail(new Error('Không tải được thư viện, kiểm tra mạng rồi thử lại.')); };
        if (css) { el.rel = 'stylesheet'; el.href = url; } else el.src = url;
        document.head.appendChild(el);
    }));
    return loaded.get(url);
}
const katexReady = () => Promise.all([load(KATEX), load(KATEX_CSS)]).then(() => setKatex(window.katex)).catch(() => { });

const MAX_QUESTION = 12000, MAX_FILES = 10, MAX_SCAN_BYTES = 10 * 1024 * 1024;
const ACCEPT = '.pdf,.docx,.txt,.md,image/png,image/jpeg,image/webp';
const chars = s => String(s || '').length.toLocaleString('vi-VN');
const hasText = md => !!md.replace(/<!--[\s\S]*?-->/g, '').trim();
const say = e => String(e?.message || e).replace(/“Cài đặt AI”( ở đầu trang)?/g, 'mục API Key AI');
const base64 = buf => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => fail(new Error('Không đọc được file.')); r.readAsDataURL(new Blob([buf])); });

async function readFile(file, { gen, status }) {
    if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name}: file lớn hơn 15 MB.`);
    const kind = fileKind(file);
    if (!kind) throw new Error(`${file.name}: chỉ nhận PDF, DOCX, TXT/MD, PNG, JPG, WEBP. File .doc cũ hãy lưu lại thành .docx.`);
    status(`Đang đọc ${file.name}…`);
    const buf = await file.arrayBuffer();
    let md = '', warns = [], scan = kind === 'image';
    if (kind === 'pdf') {
        await load(PDF);
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
        const r = await pdfToMarkdown(window.pdfjsLib, new Uint8Array(buf.slice(0)), { maxPages: 300, onProgress: (p, n) => status(`${file.name}: trang ${p}/${n}…`) });
        md = r.markdown; scan = r.scanned; warns = r.warns.filter(w => /Chỉ đọc/.test(w));
        if (r.stats.brokenMath && !scan) warns.push(`${r.stats.brokenMath} công thức nhiều tầng có thể bị tách dòng, hãy xem lại`);
    } else if (kind === 'docx') {
        await load(ZIP);
        const r = await docxToMarkdown(await window.JSZip.loadAsync(buf));
        md = r.markdown; warns = r.warns || [];
    } else if (kind === 'text') {
        md = normalizeText(decodeText(buf).replace(/\r\n?/g, '\n').split('\n').map(l => fixPrivateUse(autoDecode(l).text)).join('\n'));
    }
    if (scan) {
        if (file.size > MAX_SCAN_BYTES) throw new Error(`${file.name}: file ảnh hoặc bản scan lớn hơn 10 MB, AI không đọc được. Hãy tách nhỏ hoặc giảm chất lượng ảnh.`);
        status(`${file.name}: đang nhờ AI đọc ảnh (20–90 giây)…`);
        const r = await runTranscribe({ gen, mimeType: kind === 'pdf' ? 'application/pdf' : file.type, dataBase64: await base64(buf) });
        md = r.markdown; warns = ['AI chép từ ảnh, nên soát lại'];
        if (r.truncated) warns.push(`phần cuối có thể thiếu (${r.stopNote})`);
    }
    if (!hasText(md)) throw new Error(`${file.name}: không có nội dung chữ.`);
    return { title: file.name.replace(/\.[^.]+$/, ''), content: md, warns };
}

const CSS = `
.gs{--l:#e2e8f0;--s:#f8fafc;--c:#fff;--i:#0f172a;--m:#64748b;--t:#005f69;--ts:#e6f4f5;--w:#fff7e0;--wi:#8a5200;--b:#be123c;color:var(--i);font-size:14px;line-height:1.55;text-align:left}
html.dark .gs{--l:#334155;--s:#0f172a;--c:#1e293b;--i:#e2e8f0;--m:#94a3b8;--t:#5eead4;--ts:#12353a;--w:#3a2c0c;--wi:#fcd34d;--b:#fda4af}
.gs *{box-sizing:border-box}.gs [hidden]{display:none!important}
.gs h4{font-weight:700;margin:0 0 8px;font-size:14px}.gs .mut{color:var(--m);font-size:12.5px}.gs .err{color:var(--b)}
.gs input[type=text],.gs select,.gs textarea{width:100%;background:var(--s);color:var(--i);border:1px solid var(--l);border-radius:10px;padding:9px 11px;font:inherit}
.gs textarea{resize:vertical}.gs input[type=checkbox]{width:17px;height:17px;accent-color:#005f69;flex:none;margin:2px 0 0}
.gs :is(button,input,select,textarea,label.btn:focus-within,summary):focus-visible{outline:2px solid var(--t);outline-offset:1px}
.gs .btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 14px;border-radius:10px;border:1px solid var(--l);background:var(--c);color:var(--i);font-weight:600;font-size:13px;cursor:pointer;white-space:nowrap}
.gs .btn.pri{background:#005f69;border-color:#005f69;color:#fff}.gs .btn.sm{min-height:32px;padding:0 10px;font-size:12px}.gs .btn.bad{color:var(--b)}.gs .btn:disabled{opacity:.5;cursor:not-allowed}
.gs .btn input[type=file]{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}.gs label.btn{position:relative}
.gs .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.gs .pick{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:12px}
.gs .box{border:1px solid var(--l);border-radius:14px;padding:14px;background:var(--c);min-width:0}.gs .box.on{border-color:var(--t);background:var(--ts)}
.gs .hd{display:flex;gap:10px;cursor:pointer;margin-bottom:10px}.gs .hd b{display:block}
.gs ul.files{list-style:none;margin:8px 0 0;padding:0;max-height:170px;overflow:auto}.gs ul.files li{display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-top:1px solid var(--l)}
.gs ul.files li>span{flex:1;min-width:0;overflow-wrap:anywhere}
.gs .sec{margin-top:16px}.gs .q{background:#005f69;color:#fff;border-radius:14px 14px 4px 14px;padding:10px 14px;margin:14px 0 8px auto;width:fit-content;max-width:88%;white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto}
.gs .warn{background:var(--w);color:var(--wi);border-radius:10px;padding:8px 12px;margin:0 0 8px;font-size:13px}
.gs .md{overflow-wrap:anywhere}.gs .md p{margin:6px 0}.gs .md :is(h1,h2,h3,h4){font-weight:700;margin:14px 0 6px;font-size:15px}.gs .md ul{list-style:disc;padding-left:20px}.gs .md ol{list-style:decimal;padding-left:20px}
.gs .md table{border-collapse:collapse;margin:8px 0;display:block;overflow-x:auto;max-width:100%}.gs :is(.md,.tl) :is(th,td){border:1px solid var(--l);padding:5px 8px;text-align:left}.gs .katex-display{overflow-x:auto;overflow-y:hidden}
.gs .cite{border:0;background:var(--ts);color:var(--t);border-radius:6px;padding:0 6px;font-weight:700;font-size:12px;cursor:pointer}
.gs details{margin-top:10px}.gs summary{cursor:pointer;font-weight:600}.gs details.src{border-top:1px solid var(--l);padding-top:8px}
.gs pre.rules{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;background:var(--s);padding:10px;border-radius:10px}
.gs-tl{overflow-x:auto}`;
function frame(root, html) {
    if (!document.getElementById('gs-css')) { const s = document.createElement('style'); s.id = 'gs-css'; s.textContent = CSS; document.head.appendChild(s); }
    root.innerHTML = `<div class="gs">${html}</div>`;
    const el = root.firstElementChild;
    return { el, $: n => el.querySelector(`[data-x="${n}"]`) };
}

export function mountTutor(root, ctx) {
    const { el, $ } = frame(root, `
      <h4>1. Chọn nguồn để tra và hỏi</h4>
      <div class="pick">
        <div class="box" data-x="box-bank">
          <label class="hd"><input type="checkbox" data-x="use-bank"><span><b>Ngân hàng đề UEHNEST</b><span class="mut">Không có tài liệu vẫn tra được</span></span></label>
          <select data-x="subject" aria-label="Chọn môn"></select>
          <p class="mut" data-x="bank-info" style="margin:8px 0 0" aria-live="polite"></p>
        </div>
        <div class="box" data-x="box-mine">
          <label class="hd"><input type="checkbox" data-x="use-mine"><span><b>Tài liệu của tôi</b><span class="mut">Tự nạp đề, giáo trình, ngân hàng đề</span></span></label>
          <label class="btn sm">Nạp file<input type="file" multiple accept="${ACCEPT}" data-x="mine-file"></label>
          <ul class="files" data-x="mine-list"></ul><button type="button" class="btn sm" data-x="mine-clear" hidden>Xoá toàn bộ tài liệu đã nạp</button>
          <p class="mut" style="margin:8px 0 0">File lưu trên trình duyệt này. Đoạn liên quan được gửi tới Gemini khi bạn hỏi.</p>
        </div>
      </div>
      <form class="sec" data-x="form">
        <h4>2. Đặt câu hỏi</h4>
        <textarea rows="4" data-x="q" aria-label="Câu hỏi" placeholder="Dán câu hỏi, hoặc nạp file / ảnh chụp đề rồi để lại câu cần hỏi"></textarea>
        <div class="row" style="margin-top:8px">
          <label class="btn">Nạp đề / ảnh<input type="file" accept="${ACCEPT}" data-x="q-file"></label>
          <select data-x="need" aria-label="Kiểu trả lời" style="width:auto;flex:1 1 170px">${Object.entries(NEEDS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select>
          <button class="btn" type="button" data-x="find">Tra nhanh</button>
          <button class="btn pri" type="submit" data-x="ask">Hỏi AI</button>
        </div>
        <p class="mut" data-x="status" role="status" style="min-height:20px;margin:8px 0 0"></p>
      </form>
      <div data-x="thread"></div>`);
    const abort = new AbortController(), F = ctx.F;
    const store = createLocalStore(`uehnest_giasu_${ctx.user.uid}`), pool = createPool(F, ctx.db);
    const PREF = `uehnest_giasu_${ctx.appId}_${ctx.user.uid}`;
    let pref = {}; try { pref = JSON.parse(localStorage.getItem(PREF) || '{}') || {}; } catch { }
    const savePref = () => { try { localStorage.setItem(PREF, JSON.stringify({ bank: $('use-bank').checked, mine: $('use-mine').checked, subject: $('subject').value })); } catch { } };
    let alive = true, busy = false, key = '', mine = [], poolItems = [], poolRun = 0, poolJob = Promise.resolve(), history = [], cached = null;
    const gen = (body, opt) => makeGeminiGen({ getKey: () => key })(body, { ...opt, signal: abort.signal });
    const status = (t, bad = false) => { if (alive) { $('status').textContent = t; $('status').classList.toggle('err', bad); } };
    const lock = on => { busy = on; ['find', 'ask', 'q-file', 'mine-file', 'subject', 'use-bank', 'use-mine', 'need'].forEach(n => { $(n).disabled = on; }); };
    async function needKey() {
        key = await ctx.getKey() || '';
        if (!key) { ctx.openKey(); throw new Error('Bạn cần gắn Gemini API Key trước khi dùng Gia sư AI.'); }
    }
    async function run(fn) {
        if (busy) return;
        lock(true);
        try { await needKey(); if (alive) await fn(); }
        catch (e) { status(say(e), true); }
        finally { key = ''; if (alive) lock(false); }
    }

    const names = Object.keys(ctx.subjects()).sort((a, b) => a.localeCompare(b, 'vi'));
    const first = names.includes(pref.subject) ? pref.subject : defaultSubject(names);
    $('subject').innerHTML = names.map(n => `<option ${n === first ? 'selected' : ''}>${esc(n)}</option>`).join('') || '<option value="">(chưa có môn)</option>';
    $('use-bank').checked = pref.bank !== false;
    $('use-mine').checked = !!pref.mine;
    const boxes = () => { $('box-bank').classList.toggle('on', $('use-bank').checked); $('box-mine').classList.toggle('on', $('use-mine').checked); };
    const changed = () => { cached = null; boxes(); savePref(); };
    async function loadPool() {
        const n = ++poolRun, subject = $('subject').value;
        poolItems = []; cached = null;
        $('bank-info').textContent = 'Đang tải ngân hàng đề…';
        let items = [], failed = false;
        try { items = await pool.forSubject(subject); } catch (e) { failed = true; console.warn('[Gia sư AI] bể ngân hàng đề:', e.message); }
        if (!alive || n !== poolRun) return;
        poolItems = items; cached = null;
        const qs = gatherSources({ useBank: true, subject, subjectData: ctx.subjects()[subject] }).reduce((s, x) => s + (x.count || 0), 0);
        $('bank-info').textContent = `${qs} câu có sẵn` + (failed ? ' · bể đề chưa mở được' : ` · ${items.length} bộ đề trong bể`);
    }
    function drawMine() {
        $('mine-clear').hidden = !mine.length;
        $('mine-list').innerHTML = mine.map(m => `<li><input type="checkbox" data-on="${esc(m.id)}" ${m.on === false ? '' : 'checked'} aria-label="Dùng ${esc(m.title)}"><span>${esc(m.title)}<br><span class="mut">${chars(m.content)} ký tự${m.note ? ` · ${esc(m.note)}` : ''}</span></span><button type="button" class="btn sm bad" data-rm="${esc(m.id)}">Xoá</button></li>`).join('');
    }
    const loadMine = async () => { const all = await store.list('sources'); if (alive) { mine = all; cached = null; drawMine(); } };
    loadMine().catch(e => status('Trình duyệt không cho lưu tài liệu: ' + e.message, true));
    poolJob = loadPool();
    boxes();
    $('use-bank').onchange = $('use-mine').onchange = changed;
    $('subject').onchange = () => { history = []; $('thread').innerHTML = ''; changed(); poolJob = loadPool(); };
    $('mine-file').onchange = e => {
        const files = [...e.target.files]; e.target.value = '';
        if (files.length > MAX_FILES) return status(`Mỗi lần nạp tối đa ${MAX_FILES} file.`, true);
        if (files.length) run(async () => {
            const errs = []; let ok = 0;
            for (const f of files) {
                try {
                    const r = await readFile(f, { gen, status });
                    if (!alive) return;
                    await store.put('sources', { title: r.title, content: r.content, note: r.warns.join('; '), on: true }); ok++;
                } catch (err) { errs.push(say(err)); }
                if (!alive) return;
            }
            if (ok) { $('use-mine').checked = true; changed(); await loadMine(); }
            status([ok && `Đã nạp ${ok} file.`, ...errs].filter(Boolean).join(' '), !!errs.length);
        });
    };
    $('mine-list').onchange = async e => {
        const m = mine.find(x => x.id === e.target.dataset.on); if (!m) return;
        m.on = e.target.checked; cached = null;
        try { await store.put('sources', m); } catch (err) { status(say(err), true); }
    };
    $('mine-clear').onclick = async () => {
        if (!mine.length || !confirm(`Xoá cả ${mine.length} tài liệu đã nạp khỏi trình duyệt này?`)) return;
        try { await store.batch(mine.map(m => ({ del: 'sources', id: m.id }))); await loadMine(); status('Đã xoá tài liệu đã nạp.'); } catch (err) { status(say(err), true); }
    };
    $('mine-list').onclick = async e => {
        const id = e.target.closest('[data-rm]')?.dataset.rm;
        if (!id || !confirm('Xoá tài liệu này khỏi trình duyệt?')) return;
        try { await store.del('sources', id); await loadMine(); } catch (err) { status(say(err), true); }
    };

    async function prepare() {
        const question = $('q').value.trim(), useBank = $('use-bank').checked, useMine = $('use-mine').checked;
        if (!question) throw new Error('Bạn chưa nhập câu hỏi.');
        if (question.length > MAX_QUESTION) throw new Error(`Câu hỏi dài ${chars(question)} ký tự. Hãy chỉ để lại câu cần hỏi (tối đa ${MAX_QUESTION.toLocaleString('vi-VN')} ký tự).`);
        if (!useBank && !useMine) throw new Error('Hãy tích ít nhất một nguồn: ngân hàng đề UEHNEST hoặc tài liệu của bạn.');
        if (useBank) { status('Đang tải ngân hàng đề…'); await poolJob; }
        await katexReady();
        if (!cached) {
            const subject = $('subject').value;
            const docs = gatherSources({ useBank, useMine, subject, subjectData: ctx.subjects()[subject], pool: poolItems, mine });
            if (!docs.length) throw new Error(useBank ? 'Nguồn đang chọn chưa có nội dung. Hãy chọn môn khác hoặc nạp tài liệu của bạn.' : 'Bạn chưa nạp hoặc chưa tích tài liệu nào.');
            cached = buildIndex(docs);
        }
        return { question, index: cached };
    }
    function bubble(question, html) {
        const d = document.createElement('div');
        d.innerHTML = `<div class="q">${esc(question)}</div><div class="box">${html}</div>`;
        $('thread').appendChild(d);
        d.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return d.lastElementChild;
    }
    const excerpt = (s, tag = '') => `<details class="src" data-src="${tag}"><summary>${tag ? tag + ' · ' : ''}${esc(s.title)} <span class="mut">${esc(s.source || '')}</span></summary><div class="md">${renderMarkdown(s.excerpt ?? s.text).html}</div></details>`;
    const nothing = () => `<p class="warn">Chưa tìm thấy nội dung khớp trong nguồn đang chọn.</p><p>Thử tích thêm ${$('use-bank').checked && $('use-mine').checked ? 'tài liệu khác' : $('use-bank').checked ? '“Tài liệu của tôi” và nạp file của bạn' : '“Ngân hàng đề UEHNEST”'}, chọn môn khác, hoặc chép câu hỏi đầy đủ hơn.</p>`;
    $('find').onclick = () => run(async () => {
        const { question, index } = await prepare();
        if (!alive) return;
        const hits = search(index, question, { k: 8 });
        const box = bubble(question, hits.length ? `<b>${hits.length} đoạn giống nhất</b>${hits.map(h => excerpt(h)).join('')}` : nothing());
        if (hits.length) box.querySelector('details').open = true;
        status('');
    });
    const ask = () => run(async () => {
        const { question, index } = await prepare();
        if (!alive) return;
        const box = bubble(question, '<span class="mut">Đang tìm trong nguồn và giải từng bước…</span>'), hist = history;
        status('');
        try {
            const r = await runDeep({ gen, question, history: hist.slice(), index, subjectName: $('use-bank').checked ? $('subject').value : 'môn học trong tài liệu', need: $('need').value });
            if (!alive) return;
            if (r.refused) { box.innerHTML = nothing(); return; }
            const tags = new Set(r.sources.map(s => s.tag)), warns = [];
            if (r.stopNote) warns.push(`Câu trả lời có thể thiếu: ${r.stopNote}.`);
            if (r.suspiciousNumbers.length) warns.push(`Nên kiểm tra lại các số này, AI có thể đã tự nhẩm: ${r.suspiciousNumbers.join(', ')}.`);
            box.innerHTML = warns.map(w => `<p class="warn">${esc(w)}</p>`).join('')
                + `<div class="md">${linkCites(renderMarkdown(r.answer).html, t => tags.has(t) ? `<button type="button" class="cite" data-cite="${t}">${t}</button>` : `[${t}]`)}</div>`
                + (r.toolCalls.length ? `<details><summary>Phép tính đã chạy bằng code (${r.toolCalls.length})</summary><div class="gs-tl"><table class="tl">${r.toolCalls.map(t => { const d = describeCall(t); return `<tr><td>${renderMarkdown(d.call).html}</td><td>${esc(d.result)}</td></tr>`; }).join('')}</table></div></details>` : '')
                + `<details data-all><summary>Nguồn đã dùng (${r.sources.length})</summary>${r.sources.map(s => excerpt(s, s.tag)).join('')}</details>`;
            if (hist === history) hist.push({ q: question, a: r.answer });
            if ($('q').value.trim() === question) $('q').value = '';
        } catch (e) { if (alive) box.innerHTML = `<p class="err">${esc(say(e))}</p>`; }
    });
    $('form').onsubmit = e => { e.preventDefault(); ask(); };
    $('q').onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ask(); } };
    $('q-file').onchange = e => {
        const f = e.target.files[0]; e.target.value = '';
        if (f) run(async () => {
            const r = await readFile(f, { gen, status });
            if (!alive) return;
            $('q').value = r.content.replace(/<!--[\s\S]*?-->\n?/g, '').trim();
            $('q').rows = 10;
            status(`Đã đọc ${f.name}${r.warns.length ? ` (${r.warns.join('; ')})` : ''}. Đề nhiều câu thì chỉ để lại câu cần hỏi.`);
        });
    };
    $('thread').onclick = e => {
        const c = e.target.closest('[data-cite]'); if (!c) return;
        const all = c.closest('.box').querySelector('[data-all]'), d = all.querySelector(`[data-src="${c.dataset.cite}"]`);
        all.open = d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    async function add(turns) {
        await katexReady();
        if (!alive) return;
        turns.forEach(t => { bubble(t.q, `<div class="md">${renderMarkdown(t.a).html}</div>`); history.push(t); });
    }
    return { add, destroy() { alive = false; abort.abort(); root.innerHTML = ''; } };
}

export function mountPool(root, ctx) {
    if (!isPoolAdmin(ctx.user)) { root.textContent = 'Chỉ admin chính mới vào được bể ngân hàng đề.'; return { destroy() { root.innerHTML = ''; } }; }
    const { el, $ } = frame(root, `
      <p class="mut">Chỉ tài khoản của bạn thêm, sửa, xoá được. Bộ đề đang mở được Gia sư AI dùng cho mọi người đã đăng nhập, nên đừng để tài liệu mật ở trạng thái mở.</p>
      <div data-x="blocked" class="warn" hidden><b>Firebase chưa cho phép dùng bể.</b> Vào Firebase Console → Firestore → Rules, dán đoạn dưới đây vào <b>bên trong</b> khối <code>match /databases/{database}/documents { … }</code>, giữ nguyên rules cũ, rồi bấm Publish. <button type="button" class="btn sm" data-x="copy">Chép</button><pre class="rules">${esc(POOL_RULES)}</pre></div>
      <div class="row sec"><label class="btn pri">Nạp file vào bể<input type="file" multiple accept="${ACCEPT}" data-x="file"></label><button type="button" class="btn" data-x="new">Nhập tay</button><input type="text" data-x="filter" placeholder="Tìm bộ đề" aria-label="Tìm bộ đề" style="flex:1 1 160px;width:auto"></div>
      <p class="mut" data-x="status" role="status" style="min-height:20px"></p>
      <form class="box" data-x="form" hidden>
        <h4 data-x="form-title"></h4>
        <div class="pick"><label>Tên bộ đề<input type="text" data-x="title" required maxlength="200"></label><label>Môn<select data-x="subject"></select></label><label>Nguồn (tuỳ chọn)<input type="text" data-x="source" maxlength="200" placeholder="VD: Đề K49, giáo trình trang 20"></label></div>
        <label style="display:block;margin-top:10px">Nội dung<textarea rows="12" data-x="content"></textarea></label>
        <label class="hd" style="margin:10px 0"><input type="checkbox" data-x="published"><span>Mở cho Gia sư AI tra cứu</span></label>
        <div class="row"><button class="btn pri" data-x="save">Lưu</button><button type="button" class="btn" data-x="cancel">Huỷ</button><button type="button" class="btn" data-x="preview">Xem thử</button></div>
        <div class="md sec" data-x="view"></div>
      </form>
      <ul class="files" data-x="list" style="max-height:none"></ul>`);
    const pool = createPool(ctx.F, ctx.db), abort = new AbortController();
    let alive = true, items = [], cur = null, queue = [], key = '', busy = false;
    const gen = (body, opt) => makeGeminiGen({ getKey: () => key })(body, { ...opt, signal: abort.signal });
    const status = (t, bad = false) => { if (alive) { $('status').textContent = t; $('status').classList.toggle('err', bad); } };
    const fail = e => { if (!alive) return; if (e.code === 'permission-denied') { $('blocked').hidden = false; status('Firebase từ chối. Hãy dán rules ở trên.', true); } else status(say(e), true); };
    function draw() {
        const f = $('filter').value.trim().toLowerCase(), show = items.filter(i => !f || `${i.title} ${i.subject} ${i.source}`.toLowerCase().includes(f));
        $('list').innerHTML = show.map(i => `<li><span><b>${esc(i.title)}</b><br><span class="mut">${esc(i.subject)} · ${chars(i.content)} ký tự · ${i.published ? 'Đang mở' : 'Đang ẩn'}${i.source ? ` · ${esc(i.source)}` : ''}</span></span><button type="button" class="btn sm" data-edit="${esc(i.id)}">Xem / sửa</button><button type="button" class="btn sm" data-pub="${esc(i.id)}">${i.published ? 'Ẩn' : 'Mở'}</button><button type="button" class="btn sm bad" data-rm="${esc(i.id)}">Xoá</button></li>`).join('')
            || `<li><span class="mut">${items.length ? 'Không có bộ đề khớp.' : 'Bể chưa có bộ đề nào.'}</span></li>`;
    }
    async function refresh() {
        try { const all = await pool.all(); if (!alive) return; items = all; $('blocked').hidden = true; draw(); } catch (e) { fail(e); }
    }
    function edit(item) {
        cur = item;
        const names = Object.keys(ctx.subjects()).sort((a, b) => a.localeCompare(b, 'vi')), subj = item.subject || $('subject').value || defaultSubject(names) || COMMON;
        $('subject').innerHTML = [...new Set([COMMON, ...names, subj])].map(n => `<option ${n === subj ? 'selected' : ''}>${esc(n)}</option>`).join('');
        $('form-title').textContent = item.id ? 'Sửa bộ đề' : `Thêm bộ đề${queue.length ? ` (còn ${queue.length} file chờ)` : ''}`;
        ['title', 'source', 'content'].forEach(n => { $(n).value = item[n] || ''; });
        $('published').checked = item.published !== false;
        $('view').innerHTML = ''; $('form').hidden = false;
        $('form').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    async function nextFile() {
        const f = queue.shift();
        if (!f) return;
        busy = true; $('file').disabled = true;
        try {
            key = await ctx.getKey() || '';
            const r = await readFile(f, { gen, status });
            if (!alive) return;
            edit({ title: r.title, content: r.content });
            status(`Đã đọc ${f.name}${r.warns.length ? ` (${r.warns.join('; ')})` : ''}. Soát lại rồi bấm Lưu.`);
        } catch (e) { if (alive) { status(say(e), true); if (queue.length) { const m = say(e); await nextFile(); if (alive) status(`${m} ${$('status').textContent}`, true); } } }
        finally { busy = false; if (alive) $('file').disabled = false; }
    }
    const leave = () => $('form').hidden || confirm('Bỏ nội dung đang sửa?');
    const done = () => { cur = null; $('form').hidden = true; if (queue.length) nextFile(); };
    $('file').onchange = e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length && !busy && leave()) { $('form').hidden = true; queue = fs; nextFile(); } };
    $('new').onclick = () => { if (!busy && leave()) { queue = []; edit({}); } };
    $('cancel').onclick = done;
    $('filter').oninput = draw;
    $('copy').onclick = async () => { try { await navigator.clipboard.writeText(POOL_RULES); $('copy').textContent = 'Đã chép'; } catch { status('Không chép được, hãy bôi đen để chép.', true); } };
    $('preview').onclick = async () => { await katexReady(); if (alive) $('view').innerHTML = renderMarkdown($('content').value).html; };
    $('form').onsubmit = async e => {
        e.preventDefault();
        if ($('save').disabled) return;
        $('save').disabled = true;
        try {
            await pool.put({ id: cur.id, createdAt: cur.createdAt, title: $('title').value, subject: $('subject').value, source: $('source').value, content: $('content').value, published: $('published').checked });
            if (!alive) return;
            status('Đã lưu.'); done(); await refresh();
        } catch (err) { fail(err); }
        finally { if (alive) $('save').disabled = false; }
    };
    $('list').onclick = async e => {
        const b = e.target.closest('button'); if (!b) return;
        const { edit: ed, pub, rm } = b.dataset, item = items.find(i => i.id === (ed || pub || rm)); if (!item) return;
        if (ed) { if (!busy && leave()) { queue = []; edit(item); } return; }
        if (rm && !confirm(`Xoá vĩnh viễn “${item.title}”?`)) return;
        b.disabled = true;
        try {
            if (rm) await pool.del(item.id); else await pool.put({ ...item, published: !item.published });
            if (rm && cur?.id === rm) { cur = null; $('form').hidden = true; }
            status(rm ? 'Đã xoá.' : 'Đã đổi trạng thái.'); await refresh();
        } catch (err) { b.disabled = false; fail(err); }
    };
    refresh();
    return { destroy() { alive = false; abort.abort(); root.innerHTML = ''; } };
}
