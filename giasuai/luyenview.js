import * as T from './onthi.js';
import * as L from './luyen.js';
import { makeQuiz, cutSource, sourceOfQuestions, askHint, MIN_SOURCE } from './sinhde.js';
import { frame, at, esc, questionCard } from './khung.js';
import { makeGeminiGen } from './lib/ai.js';

const PAGE = 'https://www.facebook.com/profile.php?id=61585550338379', LETTERS = 'ABCDEF', MAX_SETS = 5;
const say = e => String(e?.message || e).replace(/“Cài đặt AI”( ở đầu trang)?/g, 'mục API Key AI');
const KIND = { trap: 'Điểm mù', gap: 'Chưa nắm', lucky: 'Chưa vững' };
const SURE_NAME = { [T.SURE]: 'Chắc', [T.UNSURE]: 'Hơi ngờ', [T.GUESS]: 'Đoán' };

export function mountLuyen(root, ctx) {
    const el = frame(root), SETS = `uehnest_onthi_${ctx.appId}_${ctx.user.uid}__cauai`;
    let alive = true, turn = 0, subject = '', chapter = ctx.chapter || '', full = null, bank = null, plan = null, abort = new AbortController(), timer = 0, warned = false;
    const store = T.createPlanStore({ F: ctx.F, db: ctx.db, appId: ctx.appId, uid: ctx.user.uid, storage: localStorage, onError: e => { console.warn('[Luyện tập]', e); if (alive && !warned) { warned = true; ctx.toast('Chưa đồng bộ được, tiến độ đang lưu trên máy này.', 'warn'); } } });
    const today = () => T.dayOf(), save = () => { store.save(plan); }, top = () => { window.scrollTo({ top: 0 }); };
    const names = () => Object.keys(ctx.subjects()).filter(n => (ctx.subjects()[n]?.chapters || []).length).sort((a, b) => a.localeCompare(b, 'vi'));
    const chapterOf = q => bank.chapters[q.ch]?.name || '';
    const on = (n, f) => { const b = at(el, n); if (b) b.onclick = f; };
    const head = (title, tip = '') => `<div class="row sp"><h2>${title}</h2><button type="button" class="link" data-x="menu">Về danh sách</button></div>${tip ? `<p class="mut" style="margin-top:6px">${tip}</p>` : ''}`;
    const progress = (i, n) => `<div class="bar" style="margin-top:12px"><i style="width:${Math.round(i / n * 100)}%"></i></div>`;
    const leave = () => { turn++; clearInterval(timer); abort.abort(); abort = new AbortController(); };
    const bindMenu = () => on('menu', () => { menu(); top(); });
    const empty = (title, text) => { el.innerHTML = `${head(title)}<div class="card">${text}</div>`; bindMenu(); top(); };
    const ending = (title, body, again) => {
        el.innerHTML = `${head(title)}${body}<div class="row" style="margin-top:16px"><button type="button" class="btn pri wide" data-x="again">Làm lượt nữa</button><button type="button" class="btn wide" data-x="plan">Mở kế hoạch ôn thi</button></div>`;
        bindMenu(); on('again', again); on('plan', () => ctx.openPlan(subject)); bindReport(); ctx.typeset(el); top();
    };

    async function boot() {
        el.innerHTML = '<p class="mut">Đang tải ngân hàng đề…</p>';
        for (let i = 0; i < 20 && alive && !names().length; i++) await new Promise(r => setTimeout(r, 300));
        if (!alive) return;
        const list = names();
        if (!list.length) { el.innerHTML = '<div class="card">Chưa tải được môn nào. Hãy kiểm tra mạng rồi mở lại trang này.</div>'; return; }
        await open(list.includes(ctx.subject) ? ctx.subject : list[0]);
    }
    async function open(name) {
        leave(); const mine = turn; subject = name;
        el.innerHTML = '<p class="mut">Đang mở môn học…</p>';
        const p = await store.load(name);
        if (!alive || mine !== turn) return;
        full = T.buildBank(ctx.subjects()[name]); plan = p || T.newPlan(name);
        if (!full.chapters.some(c => c.name === chapter && c.ids.length)) chapter = '';
        menu();
    }

    const ITEMS = [
        ['Tự luyện', [
            ['hint', 'Làm bài có gợi ý', 'Bí thì xin gợi ý từng bước, không hiện luôn đáp án.', hints],
            ['cards', 'Thẻ ghi nhớ', 'Nhớ lại trước, lật sau. Câu chưa nhớ sẽ quay lại sớm.', flash],
            ['reason', 'Tìm chỗ hiểu nhầm', 'Cho một đáp án sai, bạn chỉ ra người chọn nhầm ở đâu.', reasons],
            ['pace', 'Luyện tốc độ', '10 câu theo nhịp đề 50 câu, 60 phút. Xem câu nào làm quá chậm hoặc quá vội.', pace],
        ]],
        ['Trước ngày thi', [
            ['sheet', 'Tờ ôn nhanh', 'Gom câu sai và câu còn ngờ vào một tờ để đọc lại hoặc in.', sheet],
            ['score', 'Ước lượng điểm', 'Khoảng điểm dựa trên các câu bạn đã làm, kèm độ tự tin.', score],
        ]],
        ['Dùng AI, cần Gemini API key của bạn', [
            ['doc', 'Tạo câu hỏi từ tài liệu', 'Dán chữ hoặc chọn file. Mỗi câu kèm đoạn trích để bạn đối chiếu.', fromDoc],
            ['twin', 'Câu tương tự câu đã sai', 'Cùng kiến thức nhưng đổi tình huống, để chắc là hiểu chứ không thuộc đáp án.', similar],
        ]],
    ];
    function menu() {
        leave(); bank = T.scopeBank(full, chapter);
        const chs = full.chapters.filter(c => c.ids.length), sets = readSets();
        el.innerHTML = `<h2>Luyện tập</h2><p class="mut" style="margin-top:6px">Chọn cách luyện hợp với lúc này. Mỗi lượt khoảng 5 đến 15 phút.</p>
          <div class="grid2" style="margin-top:14px"><label class="f">Môn<select data-x="subject">${names().map(n => `<option ${n === subject ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
          <label class="f">Phạm vi<select data-x="chapter"><option value="">Cả môn (${full.q.size} câu)</option>${chs.map(c => `<option value="${esc(c.name)}" ${c.name === chapter ? 'selected' : ''}>${esc(c.name)} (${c.ids.length} câu)</option>`).join('')}</select></label></div>
          ${ITEMS.map(([title, list]) => `<div class="card"><h3>${title}</h3><ul class="chs">${list.map(([id, name, tip]) => `<li style="grid-template-columns:minmax(0,1fr) auto"><div><div class="nm">${name}</div><div class="mut">${tip}</div></div><button type="button" class="btn" data-go="${id}" aria-label="${name}">Mở</button></li>`).join('')}</ul></div>`).join('')}
          ${sets.length ? `<div class="card"><h3>Bộ câu AI đã tạo</h3><ul class="chs">${sets.map((s, i) => `<li style="grid-template-columns:minmax(0,1fr) auto"><div><div class="nm">${esc(s.title)}</div><div class="mut">${s.questions.length} câu, tạo ${T.dayVN(s.day)}</div></div><div class="row"><button type="button" class="link" data-drop="${i}">Xóa</button><button type="button" class="btn" data-set="${i}">Làm</button></div></li>`).join('')}</ul></div>` : ''}`;
        at(el, 'subject').onchange = e => { chapter = ''; open(e.target.value); };
        at(el, 'chapter').onchange = e => { chapter = e.target.value; menu(); };
        const run = Object.fromEntries(ITEMS.flatMap(g => g[1]).map(i => [i[0], i[3]]));
        el.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => { leave(); run[b.dataset.go](); top(); }; });
        el.querySelectorAll('[data-set]').forEach(b => { b.onclick = () => { leave(); playSet(sets[b.dataset.set]); }; });
        el.querySelectorAll('[data-drop]').forEach(b => { b.onclick = () => { if (!confirm('Xóa bộ câu này khỏi máy?')) return; sets.splice(b.dataset.drop, 1); writeSets(sets); menu(); }; });
    }

    const reportBtn = id => `<button type="button" class="link" data-report="${esc(id)}">Báo câu này sai</button>`;
    function bindReport() {
        el.querySelectorAll('[data-report]').forEach(b => {
            b.onclick = async () => {
                const q = bank.q.get(b.dataset.report), t = L.reportText(subject, chapterOf(q), q);
                try { await navigator.clipboard.writeText(t); ctx.toast('Đã chép nội dung báo lỗi. Dán vào tin nhắn cho trang Facebook UEHNEST nhé.', 'ok'); } catch { prompt('Chép nội dung này rồi gửi cho trang Facebook UEHNEST:', t); }
                b.outerHTML = `<a href="${PAGE}" target="_blank" rel="noopener" class="link">Mở trang Facebook UEHNEST để gửi</a>`;
            };
        });
    }
    const review = (q, chosen) => `<details><summary>${esc(q.text.length > 110 ? q.text.slice(0, 110) + '…' : q.text)}</summary>
      ${T.wrongPick(q, chosen) ? `<div class="note no"><b class="h">Bạn chọn: ${esc(T.wrongPick(q, chosen))}</b>${q.kind === 'mcq' && q.why[chosen] ? ctx.rich(q.why[chosen]) : ''}</div>` : ''}
      <div class="note ok"><b class="h">Đáp án đúng: ${esc(T.answerOf(q))}</b>${T.whyOf(q) ? ctx.rich(T.whyOf(q)) : ''}</div>${bank.q.has(q.id) ? reportBtn(q.id) : ''}</details>`;

    async function withKey(msg) {
        const mine = turn, key = await ctx.getKey();
        if (!alive || mine !== turn) return null;
        if (!key) { msg.textContent = 'Phần này cần Gemini API key của bạn. Gắn key rồi bấm lại.'; ctx.openKey(); return null; }
        const signal = abort.signal;
        return (body, opt = {}) => makeGeminiGen({ getKey: () => key, model: 'gemini-3.8-flash' })(body, { timeoutMs: 90000, ...opt, signal });
    }

    function hints() {
        const ids = L.pickHintSet(plan, bank), day = today(), stat = { right: 0, alone: 0, used: 0 }, wrong = [];
        if (!ids.length) return empty('Làm bài có gợi ý', 'Phạm vi này chưa có câu nào kèm lời giải cho đáp án sai. Hãy chọn chương khác.');
        let i = 0;
        const step = () => {
            if (i >= ids.length) return ending(`Đúng ${stat.right}/${ids.length} câu`, `<div class="card"><p>Tự làm đúng, không cần gợi ý: <b>${stat.alone} câu</b>. Đã dùng ${stat.used} gợi ý.</p><p class="mut" style="margin-top:6px">Câu đúng nhờ gợi ý được ghi là chưa vững, gói ôn sẽ hỏi lại sớm.</p></div>${wrong.length ? `<div class="card"><h3>Câu cần xem lại</h3>${wrong.map(w => review(...w)).join('')}</div>` : ''}`, hints);
            const q = bank.q.get(ids[i]), order = L.hintOrder(q); let used = 0, asked = false, answered = false;
            el.innerHTML = `${head('Làm bài có gợi ý')}${progress(i, ids.length)}<div class="card"><div class="row sp mut"><span>Câu ${i + 1}/${ids.length}</span><span>${esc(chapterOf(q))}</span></div><div data-x="q"></div>
              <div data-x="tips" aria-live="polite"></div><div class="row" data-x="ask" style="margin-top:14px"><button type="button" class="btn" data-x="cut">Loại một đáp án sai</button><button type="button" class="btn" data-x="think">Nhờ AI gợi ý cách nghĩ</button></div><p class="err" data-x="msg" role="alert"></p></div>`;
            bindMenu();
            const tip = html => { const d = document.createElement('div'); d.className = 'note info'; d.innerHTML = html; at(el, 'tips').append(d); ctx.typeset(d); };
            questionCard(at(el, 'q'), q, {
                rich: ctx.rich, typeset: ctx.typeset, nextLabel: i === ids.length - 1 ? 'Xem kết quả' : 'Câu tiếp',
                onGraded: (ok, chosen) => {
                    answered = true; at(el, 'ask').hidden = true; at(el, 'msg').textContent = '';
                    T.record(plan, q.id, ok, day, Date.now(), { sure: L.sureAfterHints(used), chosen }); if (used) plan.q[q.id].h = 1; save();
                    stat.used += used; if (ok) { stat.right++; if (!used) stat.alone++; } else wrong.push([q, chosen]);
                    at(el, 'fb').insertAdjacentHTML('beforeend', `<div style="margin-top:8px">${reportBtn(q.id)}</div>`); bindReport();
                }, onDone: () => { i++; step(); top(); }
            });
            on('cut', () => {
                const k = order.shift(); if (k === undefined) return;
                used++; const b = el.querySelector(`[data-o="${k}"]`); b.disabled = true; b.style.opacity = '.5';
                tip(`<b class="h">Không phải ${LETTERS[k]}</b>${q.why[k] ? ctx.rich(q.why[k]) : esc(q.options[k])}`);
                if (!order.length) at(el, 'cut').disabled = true;
            });
            on('think', async () => {
                const btn = at(el, 'think'), msg = at(el, 'msg'); if (asked) return;
                asked = true; btn.disabled = true; msg.textContent = '';
                const free = () => { asked = false; if (!answered && btn.isConnected) btn.disabled = false; };
                try {
                    const gen = await withKey(msg); if (!gen) return free();
                    btn.textContent = 'AI đang nghĩ…';
                    const text = await askHint(gen, q);
                    if (!btn.isConnected || answered) return;
                    if (!text || L.leaksAnswer(text, q)) { btn.textContent = 'Nhờ AI gợi ý cách nghĩ'; msg.textContent = 'Gợi ý của AI làm lộ đáp án nên không hiện ra. Bạn thử “Loại một đáp án sai” nhé.'; return free(); }
                    used++; btn.textContent = 'Đã nhận gợi ý'; tip(`<b class="h">AI gợi ý</b>${ctx.rich(text)}`);
                } catch (e) { if (btn.isConnected && !answered) { btn.textContent = 'Nhờ AI gợi ý cách nghĩ'; msg.textContent = say(e); free(); } }
            });
        };
        step();
    }

    function flash() {
        const day = today(), ids = L.dueCards(plan, bank, day), count = [0, 0, 0];
        if (!ids.length) return empty('Thẻ ghi nhớ', 'Hôm nay không còn thẻ nào tới hạn trong phạm vi này. Mai quay lại, hoặc chọn chương khác.');
        let i = 0;
        const step = () => {
            if (i >= ids.length) return ending('Xong lượt thẻ này', `<div class="card"><div class="stats"><div><b style="color:var(--r)">${count[0]}</b><span class="mut">chưa nhớ</span></div><div><b>${count[1]}</b><span class="mut">nhớ mang máng</span></div><div><b style="color:var(--g)">${count[2]}</b><span class="mut">nhớ rõ</span></div></div><p class="mut" style="margin-top:12px">Thẻ chưa nhớ và nhớ mang máng quay lại từ ngày mai. Thẻ nhớ rõ giãn dần tới 14 ngày.</p></div>`, flash);
            const q = bank.q.get(ids[i]);
            el.innerHTML = `${head('Thẻ ghi nhớ')}${progress(i, ids.length)}<div class="card"><div class="row sp mut"><span>Thẻ ${i + 1}/${ids.length}</span><span>${esc(chapterOf(q))}</span></div><div class="qt">${ctx.rich(q.text)}</div>
              <div data-x="back" hidden><div class="note ok"><b class="h">${esc(T.answerOf(q))}</b>${ctx.rich(T.whyOf(q))}</div></div>
              <div class="row" data-x="front" style="margin-top:14px"><button type="button" class="btn pri wide" data-x="flip">Lật thẻ</button><span class="mut">Tự trả lời trong đầu trước khi lật.</span></div>
              <div class="sure" data-x="rate" hidden role="group" aria-label="Bạn nhớ tới đâu?"><b>Bạn nhớ tới đâu?</b><div><button type="button" class="btn" data-r="0">Chưa nhớ</button><button type="button" class="btn" data-r="1">Mang máng</button><button type="button" class="btn" data-r="2">Nhớ rõ</button></div></div></div>`;
            bindMenu(); ctx.typeset(el);
            on('flip', () => { at(el, 'back').hidden = at(el, 'rate').hidden = false; at(el, 'front').hidden = true; at(el, 'rate').querySelector('button').focus({ preventScroll: true }); at(el, 'rate').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
            el.querySelectorAll('[data-r]').forEach(b => { b.onclick = () => { const r = Number(b.dataset.r); count[r]++; L.rateCard(plan, q.id, r, day); save(); i++; step(); top(); }; });
        };
        step();
    }

    function reasons() {
        const tasks = L.reasonTasks(plan, bank);
        if (!tasks.length) return empty('Tìm chỗ hiểu nhầm', 'Phạm vi này chưa đủ lời giải cho các đáp án sai. Hãy chọn chương khác.');
        let i = 0, right = 0;
        const step = () => {
            if (i >= tasks.length) return ending(`Chỉ đúng ${right}/${tasks.length} chỗ hiểu nhầm`, `<div class="card"><p>${right >= tasks.length * 0.8 ? 'Bạn phân biệt tốt các đáp án gây nhiễu.' : 'Khi làm bài, thử tự nói vì sao từng đáp án sai trước khi chọn.'}</p></div>`, reasons);
            const t = tasks[i];
            el.innerHTML = `${head('Tìm chỗ hiểu nhầm')}${progress(i, tasks.length)}<div class="card"><div class="row sp mut"><span>Câu ${i + 1}/${tasks.length}</span><span>${esc(chapterOf(t.q))}</span></div><div class="qt">${ctx.rich(t.q.text)}</div>
              <div class="note no"><b class="h">Có bạn chọn: ${esc(t.q.options[t.pick])}</b>Đáp án này sai. Lời nào chỉ đúng chỗ nhầm?</div>
              <div class="opts" style="margin-top:12px">${t.choices.map((c, k) => `<button type="button" class="opt" data-o="${k}"><b>${k + 1}.</b><span>${ctx.rich(c)}</span></button>`).join('')}</div><div data-x="fb" aria-live="polite"></div></div>`;
            bindMenu(); ctx.typeset(el);
            el.querySelectorAll('[data-o]').forEach(b => {
                b.onclick = () => {
                    const k = Number(b.dataset.o), ok = k === t.answer; if (ok) right++;
                    el.querySelectorAll('[data-o]').forEach(x => { x.disabled = true; if (Number(x.dataset.o) === t.answer) x.classList.add('ok'); else if (x === b) x.classList.add('no'); });
                    at(el, 'fb').innerHTML = `<div class="note ${ok ? 'ok' : 'warn'}"><b class="h">${ok ? 'Đúng chỗ nhầm rồi' : 'Lời đó nói về đáp án khác'}</b>Đáp án đúng của câu: ${esc(T.answerOf(t.q))}</div><div class="row" style="margin-top:14px"><button type="button" class="btn pri wide" data-x="next">${i === tasks.length - 1 ? 'Xem kết quả' : 'Câu tiếp'}</button></div>`;
                    on('next', () => { i++; step(); top(); }); at(el, 'next').focus({ preventScroll: true }); at(el, 'fb').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                };
            });
        };
        step();
    }

    function pace() {
        const ids = T.pickExam(plan, bank, Math.min(L.PACE_SIZE, bank.q.size)), day = today(), rows = [];
        if (!ids.length) return empty('Luyện tốc độ', 'Phạm vi này chưa có câu máy chấm được.');
        const start = () => { let i = 0; const step = () => {
            clearInterval(timer);
            if (i >= ids.length) return done();
            const q = bank.q.get(ids[i]), t0 = performance.now(), sec = () => (performance.now() - t0) / 1000;
            el.innerHTML = `${head('Luyện tốc độ')}${progress(i, ids.length)}<div class="card"><div class="row sp mut"><span>Câu ${i + 1}/${ids.length}</span><span class="tag" data-x="clock" role="timer">0:00</span></div><div data-x="q"></div></div>`;
            bindMenu();
            timer = setInterval(() => { const c = at(el, 'clock'); if (!c) return clearInterval(timer); c.textContent = L.clock(sec()); c.classList.toggle('red', sec() > L.PACE_SECONDS); }, 500);
            questionCard(at(el, 'q'), q, { rich: ctx.rich, typeset: ctx.typeset, quiet: true, onGraded: (ok, chosen) => { rows.push({ q, ok, chosen, sec: sec() }); T.record(plan, q.id, ok, day, Date.now(), { chosen }); save(); }, onDone: () => { i++; step(); top(); } });
        }; step(); };
        const done = () => {
            const r = L.paceReport(rows), list = (title, tip, items) => items.length ? `<div class="card"><h3>${title} (${items.length})</h3><p class="mut">${tip}</p>${items.map(x => review(x.q, x.ok ? undefined : x.chosen)).join('')}</div>` : '';
            const other = rows.filter(x => !x.ok && !r.rushed.includes(x) && !r.stuck.includes(x));
            ending(`Đúng ${r.right}/${rows.length} câu`, `<div class="card"><div class="stats"><div><b>${L.clock(r.total)}</b><span class="mut">tổng thời gian</span></div><div><b>${r.average}s</b><span class="mut">mỗi câu</span></div><div><b>${r.finish}p</b><span class="mut">nếu làm 50 câu</span></div></div><p style="margin-top:12px">${r.finish > 60 ? 'Với nhịp này bạn sẽ thiếu giờ ở đề 50 câu, 60 phút. Gặp câu quá 72 giây thì đánh dấu, làm câu khác trước.' : r.rushed.length >= 2 ? 'Bạn đủ giờ nhưng có câu sai vì trả lời quá nhanh. Dành thêm vài giây đọc lại đề.' : 'Nhịp này đủ cho đề 50 câu, 60 phút.'}</p></div>
              ${list('Sai vì vội', 'Trả lời dưới 24 giây và sai. Đọc kỹ lại đề.', r.rushed)}${list('Mất nhiều giờ mà vẫn sai', 'Quá 72 giây. Phần này cần học lại, không phải luyện nhanh.', r.stuck)}${list('Đúng nhưng chậm', 'Quá 72 giây. Làm thêm câu cùng dạng để quen tay.', r.slow)}${list('Câu sai khác', 'Đọc lại lời giải.', other)}`, () => { leave(); pace(); });
        };
        el.innerHTML = `${head('Luyện tốc độ')}<div class="card"><p>${ids.length} câu, mỗi câu nên xong trong khoảng <b>72 giây</b>. Quá giờ vẫn làm tiếp được, đồng hồ chỉ đổi màu để nhắc.</p><p class="mut" style="margin-top:6px">Chọn đáp án là sang câu ngay. Lời giải hiện ở cuối.</p><div class="row" style="margin-top:14px"><button type="button" class="btn pri wide" data-x="start">Bắt đầu tính giờ</button></div></div>`;
        bindMenu(); on('start', start);
    }

    function sheet() {
        const items = L.reviewSheet(plan, bank);
        if (!items.length) return empty('Tờ ôn nhanh', 'Chưa có câu sai hay câu còn ngờ trong phạm vi này. Làm vài câu ở Ôn thi hoặc Luyện tập trước, tờ ôn sẽ tự gom lại.');
        const body = items.map((x, i) => `<div class="card sheet"><div class="row sp mut"><span>${i + 1}. ${esc(chapterOf(x.q))}</span><span class="tag ${x.kind === 'trap' ? 'red' : 'yellow'}">${KIND[x.kind]}</span></div><div class="qt" style="margin:8px 0">${ctx.rich(x.q.text)}</div>${T.wrongPick(x.q, x.chosen) ? `<p class="mut">Bạn từng chọn: ${esc(T.wrongPick(x.q, x.chosen))}</p>` : ''}<p><b>${esc(T.answerOf(x.q))}</b></p><div>${ctx.rich(T.whyOf(x.q))}</div></div>`).join('');
        el.innerHTML = `${head('Tờ ôn nhanh', `${items.length} câu, điểm mù xếp trước. Lời giải lấy từ ngân hàng đề, không do AI viết thêm.`)}<div class="row" style="margin-top:12px"><button type="button" class="btn" data-x="print">In hoặc lưu PDF</button></div><div data-x="sheet">${body}</div>`;
        bindMenu(); ctx.typeset(el);
        on('print', () => {
            document.getElementById('va-print')?.remove();
            const box = document.createElement('div'), css = document.createElement('style'); box.id = 'va-print'; box.className = 'va';
            css.textContent = '#va-print{display:none}@media print{body>*:not(#va-print){display:none!important}body{background:#fff!important}#va-print{display:block;--l:#cbd5e1;--c:#fff;--i:#000;--m:#444;--r:#9f1239;--y:#854d0e;color:#000;font-size:12px}#va-print .card{padding:8px 0;margin:0;border:0;border-top:1px solid #cbd5e1;border-radius:0;break-inside:avoid}#va-print .qt{font-size:13px}}';
            box.innerHTML = `<h2>Tờ ôn nhanh: ${esc(subject)}</h2><p>${T.dayVN(today())}, uehnest.id.vn</p>${at(el, 'sheet').innerHTML}`; box.prepend(css); document.body.append(box);
            addEventListener('afterprint', () => box.remove(), { once: true }); window.print();
        });
    }

    function score() {
        const f = L.forecast(plan, bank);
        const table = `<div class="card"><h3>Độ tự tin so với kết quả</h3><ul class="chs">${f.levels.map(l => `<li style="grid-template-columns:minmax(0,1fr) auto"><span class="nm">${SURE_NAME[l.level]}</span><span class="tag">${l.n ? `đúng ${l.right}/${l.n} câu` : 'chưa có câu'}</span></li>`).join('')}</ul><p style="margin-top:10px">${L.sureAdvice(f.levels)}</p></div>`;
        el.innerHTML = `${head('Ước lượng điểm')}<div class="card">${f.point === undefined
            ? `<p>Bạn mới làm <b>${f.n} câu</b> trong phạm vi này. Cần ít nhất ${f.need} câu thì ước lượng mới có nghĩa.</p>`
            : `<div class="big">${f.low.toLocaleString('vi-VN')} đến ${f.high.toLocaleString('vi-VN')}</div><p class="mut" style="margin-top:4px">thang điểm 10, dựa trên lần làm gần nhất của ${f.n} câu (đúng ${f.right})</p><p style="margin-top:12px">Con số này chỉ nói về ${chapter ? `chương “${esc(chapter)}”` : 'các câu có trên UEHNEST'}. Đề thật có thể khó hơn hoặc hỏi phần khác, nên đừng xem là điểm chắc chắn.</p>`}</div>${table}
          <div class="row" style="margin-top:16px"><button type="button" class="btn pri wide" data-x="plan">Mở kế hoạch ôn thi</button></div>`;
        bindMenu(); on('plan', () => ctx.openPlan(subject));
    }

    const readSets = () => { try { const s = JSON.parse(localStorage.getItem(SETS) || '[]'); return Array.isArray(s) ? s.filter(x => Array.isArray(x?.questions) && x.questions.length) : []; } catch { return []; } };
    const writeSets = list => { try { localStorage.setItem(SETS, JSON.stringify(list.slice(0, MAX_SETS))); } catch { ctx.toast('Máy hết chỗ lưu, bộ câu này sẽ mất khi rời trang.', 'warn'); } };
    async function make({ gen, source, title, n, similar: twin = false, avoid = [] }) {
        const mine = turn, msg = at(el, 'msg'), step = at(el, 'step'), btn = at(el, 'make'); btn.disabled = true; msg.textContent = '';
        try {
            const r = await makeQuiz({ gen, source, n, similar: twin, avoid, onStep: t => { if (mine === turn) step.textContent = t; } });
            if (!alive || mine !== turn) return;
            const set = { title, day: today(), at: Date.now(), questions: r.questions, dropped: r.dropped };
            writeSets([set, ...readSets()]); playSet(set);
        } catch (e) { if (alive && mine === turn) { step.textContent = ''; msg.textContent = say(e); btn.disabled = false; } }
    }
    function fromDoc() {
        let title = '';
        el.innerHTML = `${head('Tạo câu hỏi từ tài liệu', 'AI soạn câu hỏi, rồi giải lại từng câu ở một lượt riêng. Câu nào hai lần ra khác nhau hoặc không có đoạn trích đúng trong tài liệu thì bị bỏ.')}
          <form class="card" data-x="form"><label class="f">Tài liệu<textarea rows="9" data-x="text" placeholder="Dán phần bài giảng bạn muốn ôn vào đây"></textarea></label>
          <div class="row" style="margin-top:10px"><button type="button" class="btn" data-x="pick">Chọn file</button><input type="file" data-x="file" accept=".pdf,.docx,.txt,.md,image/png,image/jpeg,image/webp" hidden><span class="mut">PDF, Word, TXT hoặc ảnh</span></div>
          <label class="f" style="margin-top:14px">Số câu<select data-x="n"><option>5</option><option selected>10</option><option>15</option></select></label>
          <p class="mut" data-x="step" role="status" style="margin-top:10px"></p><p class="err" data-x="msg" role="alert"></p>
          <div class="row" style="margin-top:12px"><button class="btn pri wide" data-x="make">Tạo câu hỏi</button></div>
          <p class="mut" style="margin-top:12px">Nội dung tài liệu được gửi tới Gemini bằng API key của bạn. Đừng dán thông tin cá nhân hay đề đang được bảo mật.</p></form>`;
        bindMenu();
        const mine = turn, text = at(el, 'text'), msg = at(el, 'msg'), step = at(el, 'step');
        on('pick', () => at(el, 'file').click());
        at(el, 'file').onchange = async e => {
            const file = e.target.files[0]; e.target.value = ''; if (!file) return;
            msg.textContent = ''; at(el, 'pick').disabled = at(el, 'make').disabled = true;
            try {
                const { readFile } = await import('./app.js');
                const image = /^image\//.test(file.type), key = image ? await withKey(msg) : null;
                if (image && !key) return;
                const gen = key || (async (body, opt) => { const g = await withKey(msg); if (!g) throw new Error('File này là ảnh chụp, cần Gemini API key để đọc.'); return g(body, opt); });
                const r = await readFile(file, { gen, status: t => { if (mine === turn) step.textContent = t; } });
                if (!alive || mine !== turn) return;
                text.value = r.content; title = r.title; step.textContent = `Đã đọc ${r.title}. ${r.warns.join('. ')}`;
            } catch (err) { if (alive && mine === turn) { step.textContent = ''; msg.textContent = say(err); } }
            finally { if (alive && mine === turn) at(el, 'pick').disabled = at(el, 'make').disabled = false; }
        };
        at(el, 'form').onsubmit = async e => {
            e.preventDefault(); msg.textContent = '';
            const s = cutSource(text.value);
            if (s.text.length < MIN_SOURCE) { msg.textContent = `Cần ít nhất ${MIN_SOURCE} ký tự để soạn câu hỏi có ý nghĩa.`; return; }
            const gen = await withKey(msg); if (!gen) return;
            if (s.cut) ctx.toast('Tài liệu dài, AI chỉ dùng phần đầu. Muốn ôn phần sau thì dán riêng phần đó.', 'warn');
            make({ gen, source: s.text, title: title || s.text.replace(/[#*_]/g, '').trim().slice(0, 60), n: Number(at(el, 'n').value) });
        };
    }
    function similar() {
        const usable = q => q.kind === 'mcq' && T.whyOf(q).length >= 20;
        const weak = L.reviewSheet(plan, bank).map(x => x.q).filter(usable).slice(0, 5), base = weak.length ? weak : T.shuffle([...bank.q.values()].filter(usable)).slice(0, 5);
        if (!base.length) return empty('Câu tương tự câu đã sai', 'Phạm vi này chưa có câu nào kèm lời giải để làm gốc.');
        el.innerHTML = `${head('Câu tương tự câu đã sai', weak.length ? `AI soạn ${base.length} câu mới dựa trên các câu bạn sai hoặc còn ngờ.` : 'Bạn chưa có câu sai nào trong phạm vi này, nên lấy tạm vài câu ngẫu nhiên làm gốc.')}
          <form class="card" data-x="form"><h3>Dựa trên</h3>${base.map(q => review(q)).join('')}<p class="mut" data-x="step" role="status" style="margin-top:10px"></p><p class="err" data-x="msg" role="alert"></p>
          <div class="row" style="margin-top:12px"><button class="btn pri wide" data-x="make">Soạn ${base.length} câu tương tự</button></div><p class="mut" style="margin-top:12px">Các câu gốc được gửi tới Gemini bằng API key của bạn. Câu mới được giải lại để kiểm tra trước khi hiện ra.</p></form>`;
        bindMenu(); bindReport(); ctx.typeset(el);
        at(el, 'form').onsubmit = async e => {
            e.preventDefault(); const gen = await withKey(at(el, 'msg')); if (!gen) return;
            make({ gen, source: sourceOfQuestions(base), title: `Tương tự: ${chapter || subject}`, n: base.length, similar: true, avoid: base.map(q => q.text) });
        };
    }
    function playSet(set) {
        const list = set.questions, wrong = []; let i = 0, right = 0;
        const step = () => {
            if (i >= list.length) return ending(`Đúng ${right}/${list.length} câu`, `<div class="card"><p class="mut">Câu do AI soạn không tính vào điểm mù hay kế hoạch ôn, vì chưa có người duyệt. Bộ này được lưu trên máy để bạn làm lại.</p></div>${wrong.length ? `<div class="card"><h3>Câu cần xem lại</h3>${wrong.map(w => review(...w)).join('')}</div>` : ''}`, () => playSet(set));
            const q = list[i];
            el.innerHTML = `${head(esc(set.title), i ? '' : `AI soạn ${list.length} câu, đã tự giải lại để kiểm tra${set.dropped ? ` và thiếu ${set.dropped} câu do không đạt hoặc không đủ nội dung` : ''}. Vẫn có thể sai, hãy đối chiếu đoạn trích.`)}${progress(i, list.length)}<div class="card"><div class="row sp mut"><span>Câu ${i + 1}/${list.length}</span><span>AI soạn, chưa có người duyệt</span></div><div data-x="q"></div></div>`;
            bindMenu();
            questionCard(at(el, 'q'), q, {
                rich: ctx.rich, typeset: ctx.typeset, nextLabel: i === list.length - 1 ? 'Xem kết quả' : 'Câu tiếp',
                onGraded: (ok, chosen) => { if (ok) right++; else wrong.push([q, chosen]); at(el, 'fb').insertAdjacentHTML('beforeend', `<div class="src" style="margin-top:12px"><div class="mut">Đoạn trích trong nguồn</div>${esc(q.quote)}</div>`); },
                onDone: () => { i++; step(); top(); }
            });
        };
        step(); top();
    }

    boot().catch(e => { console.error('[Luyện tập]', e); if (alive) el.innerHTML = '<div class="card">Không mở được phần Luyện tập. Hãy tải lại trang rồi thử lại.</div>'; });
    return { destroy() { alive = false; leave(); document.getElementById('va-print')?.remove(); root.innerHTML = ''; } };
}
