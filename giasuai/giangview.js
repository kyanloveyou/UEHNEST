/* Giao diện "Giảng lại cho linh vật" (Ôn tập). ctx: xem openVa trong ueh-dashboard.html. */
import * as T from './onthi.js';
import * as G from './giang.js';
import { frame, at, esc, questionCard } from './khung.js';
import { makeGeminiGen } from './lib/ai.js';

const HEAD = { dung: ['ok', 'Mình hiểu rồi'], thieu: ['warn', 'Còn thiếu một chút'], sai: ['no', 'Chỗ này chưa đúng'], chua_biet: ['info', 'Mình cùng xem lại nhé'], tu_cham: ['info', 'So với giải thích gốc'] };
const say = e => String(e?.message || e).replace(/“Cài đặt AI”( ở đầu trang)?/g, 'mục API Key AI');

export function mountGiang(root, ctx) {
    const el = frame(root), abort = new AbortController();
    let alive = true, pet = null, run = 0, subject = '', bank = null, plan0 = null, focusId = ctx.focus || '';
    const store = T.createPlanStore({ F: ctx.F, db: ctx.db, appId: ctx.appId, uid: ctx.user.uid, storage: localStorage, onError: e => console.warn('[Giảng lại]', e) });
    const top = () => { window.scrollTo({ top: 0 }); };
    const names = () => Object.keys(ctx.subjects()).filter(n => (ctx.subjects()[n]?.chapters || []).length).sort((a, b) => a.localeCompare(b, 'vi'));
    const petHtml = text => `<div class="pet"><canvas width="160" height="190" aria-hidden="true" data-x="pet"></canvas><div>${text}</div></div>`;
    function mountPet() {
        pet?.destroy(); pet = null;
        const c = at(el, 'pet'); if (!c) return;
        if (window.UehMascot) { try { pet = window.UehMascot.mount(c, { variant: 'hocba', size: 100 }); return; } catch (e) { console.warn('[Giảng lại] linh vật', e); } }
        c.remove();
    }

    async function boot() {
        el.innerHTML = '<p class="mut">Đang tải ngân hàng đề…</p>';
        for (let i = 0; i < 20 && alive && !names().length; i++) await new Promise(r => setTimeout(r, 300));
        if (!alive) return;
        const list = names();
        if (!list.length) { el.innerHTML = '<div class="card">Chưa tải được môn nào. Hãy kiểm tra mạng rồi mở lại trang này.</div>'; return; }
        subject = list.includes(ctx.subject) ? ctx.subject : list[0];
        await choose(ctx.chapter);
    }
    /* Câu đang giảng lại: đáp án sai lấy từ lần làm gần nhất. */
    function focusOf(id) {
        const q = bank.q.get(id); if (!q) return null;
        const x = plan0?.q[id]?.x, wrong = T.wrongPick(q, x);
        return { id, q, wrong, whyWrong: wrong && q.kind === 'mcq' ? q.why[x] || '' : '' };
    }
    async function choose(ch) {
        const mine = ++run; bank = T.buildBank(ctx.subjects()[subject]);
        const p = await store.load(subject);
        if (!alive || mine !== run) return;
        plan0 = p;
        const f = focusId ? focusOf(focusId) : null; focusId = '';
        if (f) return one(f);
        const traps = plan0 ? T.quadrants(plan0, bank).trap.filter(id => T.whyOf(bank.q.get(id))).slice(0, 5) : [];
        const ok = bank.chapters.filter(c => c.ids.some(id => T.whyOf(bank.q.get(id)).length >= 20));
        el.innerHTML = `${petHtml('<h2>Giảng lại cho mình nghe với</h2><p class="mut" style="margin-top:6px">Bạn giảng, mình hỏi vặn chỗ còn hụt. Giảng được thành lời là hiểu thật.</p>')}
          ${traps.length ? `<div class="card"><h3>Câu bạn chắc mà sai</h3><p class="mut">Mình cũng nhầm y như bạn. Sửa giúp mình một câu nhé?</p><ul class="chs">${traps.map(id => `<li style="grid-template-columns:minmax(0,1fr) auto"><span class="nm">${esc(bank.q.get(id).text.slice(0, 90))}${bank.q.get(id).text.length > 90 ? '…' : ''}</span><button type="button" class="btn" data-one="${esc(id)}">Giảng</button></li>`).join('')}</ul></div>` : ''}
          <form class="card" data-x="form">${traps.length ? '<h3>Hoặc giảng cả chương</h3>' : ''}<div class="grid2" style="gap:16px">
            <label class="f">Môn<select data-x="subject">${names().map(n => `<option ${n === subject ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
            <label class="f">Chương<select data-x="ch">${ok.map(c => `<option value="${c.i}" ${c.i === ch ? 'selected' : ''}>${esc(c.name)}</option>`).join('') || '<option value="">(chưa có chương đủ lời giải)</option>'}</select></label>
          </div>
          <p class="err" data-x="msg" role="alert" style="margin-top:10px"></p>
          <div class="row" style="margin-top:12px"><button class="btn pri wide" data-x="ai" ${ok.length ? '' : 'disabled'}>Bắt đầu giảng</button><button type="button" class="btn wide" data-x="self" ${ok.length ? '' : 'disabled'}>Không dùng AI</button></div>
          <p class="mut" style="margin-top:12px">“Bắt đầu giảng” dùng Gemini API key của bạn, lời giảng và câu hỏi của chương được gửi tới Gemini. “Không dùng AI” thì bạn tự so lời giảng với giải thích gốc.</p></form>`;
        mountPet(); ctx.typeset(el);
        el.querySelectorAll('[data-one]').forEach(b => { b.onclick = () => one(focusOf(b.dataset.one)); });
        at(el, 'subject').onchange = e => { subject = e.target.value; choose(); };
        begins(() => Number(at(el, 'ch').value));
    }
    function begins(chapter, focus = null) {
        at(el, 'form').onsubmit = async e => {
            e.preventDefault(); const mine = run;
            const key = await ctx.getKey();
            if (!alive || mine !== run) return;
            if (!key) { at(el, 'msg').textContent = 'Bạn cần gắn Gemini API key, hoặc chọn “Không dùng AI”.'; ctx.openKey(); return; }
            talk(chapter(), key, focus);
        };
        at(el, 'self').onclick = () => talk(chapter(), '', focus);
    }
    /* Giảng lại đúng một câu: linh vật mắc cùng lỗi với người học. */
    function one(f) {
        run++;
        el.innerHTML = `${petHtml(`<h2>${f.wrong ? 'Mình cũng nhầm y như bạn' : 'Câu này mình cũng chưa ra'}</h2><p class="mut" style="margin-top:6px">${f.wrong ? 'Mình sẽ giữ đáp án sai đó, tới khi bạn chỉ ra được vì sao nó sai.' : 'Bạn giảng cách nghĩ, mình hỏi lại chỗ chưa rõ.'}</p>`)}
          <form class="card" data-x="form"><div class="mut">${esc(subject)} · ${esc(bank.chapters[f.q.ch].name)}</div><div class="qt" style="margin:8px 0">${ctx.rich(f.q.text)}</div>
            ${f.wrong ? `<div class="note no"><b class="h">Bạn và mình cùng chọn: ${esc(f.wrong)}</b></div>` : ''}
            <p class="err" data-x="msg" role="alert" style="margin-top:10px"></p>
            <div class="row" style="margin-top:12px"><button class="btn pri wide" data-x="ai">Bắt đầu giảng</button><button type="button" class="btn wide" data-x="self">Không dùng AI</button><button type="button" class="link" data-x="other">Chọn câu khác</button></div>
            <p class="mut" style="margin-top:12px">“Bắt đầu giảng” dùng Gemini API key của bạn, lời giảng và câu hỏi của chương được gửi tới Gemini. “Không dùng AI” thì bạn tự so lời giảng với giải thích gốc.</p></form>`;
        mountPet(); ctx.typeset(el); top();
        begins(() => f.q.ch, f); at(el, 'other').onclick = () => choose(f.q.ch);
    }

    function talk(ch, key, focus = null) {
        const mine = ++run, live = () => alive && mine === run, name = bank.chapters[ch].name, sources = G.chapterSources(bank, ch, Math.random, focus?.id);
        const gen = body => makeGeminiGen({ getKey: () => key })(body, { signal: abort.signal, timeoutMs: 45000 });
        const brain = key ? G.createAiBrain({ gen, subject, chapter: name, sources, focus }) : G.createSelfBrain({ sources, focus });
        const shown = new Set(focus ? [focus.id] : []), weak = focus ? [focus.q.text] : [], got = { good: 0, turns: 0 };
        el.innerHTML = `<div class="row sp"><div class="mut">${esc(subject)}<br><b style="color:var(--i)">${esc(name)}</b></div><button type="button" class="link" data-x="quit">${focus ? 'Đổi câu' : 'Đổi chương'}</button></div>
          <div class="talk" data-x="talk" aria-live="polite"></div>
          <div data-x="foot"><form class="card" data-x="form"><label class="f">Lời giảng của bạn<textarea rows="4" data-x="text" maxlength="4000" placeholder="Giảng như đang nói với bạn cùng lớp. Không biết thì cứ ghi “mình chưa biết”."></textarea></label>
            <p class="err" data-x="msg" role="alert"></p>
            <div class="row" style="margin-top:12px"><button class="btn pri wide" data-x="send">Gửi</button><button type="button" class="btn wide" data-x="end" hidden>Kiểm tra luôn</button><span class="mut" data-x="count"></span></div></form></div>`;
        pet?.destroy(); pet = null;
        const add = (html, cls) => { const d = document.createElement('div'); if (cls) d.className = cls; d.innerHTML = html; at(el, 'talk').append(d); ctx.typeset(d); d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return d; };
        const lock = on => { ['send', 'text', 'end'].forEach(n => { const x = at(el, n); if (x) x.disabled = on; }); };
        const left = () => { at(el, 'count').textContent = brain.ai ? `Lượt ${Math.min(got.turns + 1, G.MAX_TURNS)}/${G.MAX_TURNS}` : ''; };
        const src = s => `<div class="mut">Trích ngân hàng đề UEHNEST</div>${ctx.rich(s.q.text)}<b>Đáp án: ${esc(T.answerOf(s.q))}</b><div style="margin-top:4px">${ctx.rich(T.whyOf(s.q))}</div>${focus?.whyWrong && s.id === focus.id ? `<b>Vì sao “${esc(focus.wrong)}” sai</b><div>${ctx.rich(focus.whyWrong)}</div>` : ''}`;
        let last = '';
        const ask = r => { last = r.ask; if (brain.ai === false) sources.forEach(s => { if (r.ask.includes(s.q.text)) shown.add(s.id); }); add(ctx.rich(r.ask), 'it'); };
        at(el, 'quit').onclick = () => choose(ch);
        at(el, 'end').onclick = () => checks();

        async function call(fn, wait) {
            lock(true); at(el, 'msg').textContent = '';
            const dots = add(`<span class="mut">${wait}</span>`, 'it');
            try { return await fn(); }
            catch (e) { if (live()) at(el, 'msg').textContent = say(e); return null; }
            finally { dots.remove(); if (live()) lock(false); }
        }
        async function begin() {
            const r = await call(() => brain.start(), 'Để mình nghĩ xem hỏi gì…');
            if (!live()) return;
            if (r) { ask(r); left(); at(el, 'text').focus({ preventScroll: true }); return; }
            at(el, 'send').textContent = 'Thử lại'; // chưa có câu hỏi nào: nút gửi thành nút thử lại
        }
        at(el, 'form').onsubmit = async e => {
            e.preventDefault();
            if (!last) { at(el, 'send').textContent = 'Gửi'; return begin(); }
            const box = at(el, 'text'), text = box.value.trim(), dunno = /(không|chưa|ko|k) (biết|hiểu|nhớ|rõ)/i.test(text);
            if (G.wordCount(text) < G.MIN_WORDS && !dunno) { at(el, 'msg').textContent = 'Bạn giảng thêm một chút nhé, ít nhất một câu trọn ý.'; return; }
            const bubble = add(esc(text), 'me'), r = await call(() => brain.reply(text), 'Mình đang so với tài liệu…');
            if (!live()) return;
            if (!r) { bubble.remove(); return; } // lỗi: lời giảng vẫn còn trong ô để gửi lại
            box.value = ''; got.turns++;
            const [cls, head] = HEAD[r.verdict], topic = last;
            add(`<div class="note ${cls}" style="margin:0"><b class="h">${head}</b>${ctx.rich(r.say)}${r.unsure ? '<div class="mut">Mình chưa tìm được đoạn nguồn cho nhận xét này, bạn kiểm lại giúp mình.</div>' : ''}</div>`);
            r.cites.forEach(s => { shown.add(s.id); add(src(s), 'src'); });
            const fail = () => { weak.push([topic, ...r.cites.map(s => s.text)].join(' ')); };
            if (r.verdict === 'dung') got.good++; else if (r.verdict !== 'tu_cham') fail();
            const go = () => { if (r.done || got.turns >= G.MAX_TURNS || !r.ask) return checks(); ask(r); left(); at(el, 'end').hidden = false; at(el, 'text').focus({ preventScroll: true }); };
            if (r.verdict !== 'tu_cham') return go();
            lock(true);
            const b = add('<div class="row"><button type="button" class="btn" data-r="1">Mình giảng đủ ý</button><button type="button" class="btn" data-r="0">Mình còn thiếu</button></div>');
            b.onclick = ev => { const v = ev.target.closest('[data-r]')?.dataset.r; if (v === undefined || !live()) return; b.remove(); lock(false); if (v === '1') got.good++; else fail(); go(); };
        };

        /* Ba câu đã duyệt để kiểm tra. Kết quả vào chung tiến độ với Ôn thi: câu sai ở đây cũng thành lỗ hổng cần vá. */
        async function checks() {
            const ids = G.pickChecks(bank, ch, shown, weak), day = T.dayOf();
            const foot = at(el, 'foot'); foot.innerHTML = '';
            at(el, 'quit').textContent = 'Dừng';
            const plan = await store.load(subject) || T.newPlan(subject);
            if (!live()) return;
            if (focus && got.good) { T.markTaught(plan, focus.id, day); store.save(plan); }
            let i = 0, right = 0;
            const step = () => {
                if (i >= ids.length) return done(right, ids.length);
                foot.innerHTML = `<div class="card"><div class="row sp"><h3 style="margin:0">Kiểm tra xem hiểu thật chưa</h3><span class="mut">Câu ${i + 1}/${ids.length}</span></div><div data-x="q"></div></div>`;
                questionCard(at(foot, 'q'), bank.q.get(ids[i]), {
                    rich: ctx.rich, typeset: ctx.typeset, askSure: true, nextLabel: i === ids.length - 1 ? 'Xem kết quả' : 'Câu tiếp',
                    onGraded: (ok, chosen, sure) => { T.record(plan, ids[i], ok, day, Date.now(), { sure, chosen }); store.save(plan); if (ok) right++; }, onDone: () => { i++; step(); }
                });
                foot.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            };
            step();
        }
        function done(right, total) {
            const solid = got.good > 0 && right === total;
            el.innerHTML = `${petHtml(`<h2>${solid ? focus ? 'Nhờ bạn mà mình hết nhầm rồi' : 'Nhờ bạn mà mình hiểu chương này rồi' : 'Còn vài chỗ mình với bạn cần xem lại'}</h2>`)}
              <div class="card"><div class="stats"><div><b>${got.good}/${got.turns}</b><span class="mut">ý giảng đạt</span></div><div><b>${total ? `${right}/${total}` : '–'}</b><span class="mut">câu kiểm tra đúng</span></div><div><b>${total - right}</b><span class="mut">lỗ hổng mới</span></div></div>
              ${focus ? '<p style="margin-top:12px">Câu vừa giảng vẫn đang hở. Từ ngày mai gói ôn sẽ hỏi lại, đúng thì mới tính là đã vá.</p>' : ''}<p class="mut" style="margin-top:12px">${total ? (total - right ? 'Câu sai đã vào danh sách cần vá, phần Ôn thi sẽ hỏi lại vào ngày khác.' : 'Kết quả đã tính vào bản đồ chương ở phần Ôn thi.') : 'Chương này chưa đủ câu để kiểm tra.'}</p></div>
              <div class="row" style="margin-top:16px"><button type="button" class="btn pri wide" data-x="plan">Xem kế hoạch ôn thi</button><button type="button" class="btn wide" data-x="again">${focus ? 'Giảng câu khác' : 'Giảng chương khác'}</button></div>`;
            mountPet(); top();
            at(el, 'plan').onclick = () => ctx.openPlan(subject); at(el, 'again').onclick = () => choose(ch);
        }
        begin(); top();
    }

    boot().catch(e => { console.error('[Giảng lại]', e); if (alive) el.innerHTML = '<div class="card">Không mở được phần Giảng lại. Hãy tải lại trang rồi thử lại.</div>'; });
    return { destroy() { alive = false; run++; abort.abort(); pet?.destroy(); root.innerHTML = ''; } };
}
