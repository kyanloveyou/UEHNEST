/* Giao diện "Còn X ngày, học gì trước?" (Ôn thi). ctx: xem openVa trong ueh-dashboard.html. */
import * as T from './onthi.js';
import { frame, at, esc, LEVEL, questionCard } from './khung.js';

const pct = r => Math.round(r * 100) + '%';
const MINUTES = [10, 20, 30, 45, 60];
const BOX = {
    trap: ['Điểm mù', 'Chắc là đúng mà sai, vá trước', 'Bạn tin là đúng nên vào phòng thi sẽ lại chọn y như vậy. Giảng lại từng câu cho linh vật để gỡ chỗ hiểu nhầm.'],
    gap: ['Chưa nắm', 'Sai khi chưa chắc', 'Bạn biết mình chưa nắm mấy câu này. Đọc lời giải rồi chờ gói ôn hỏi lại.'],
    lucky: ['Chưa vững', 'Đúng mà còn ngờ hoặc đoán', 'Đúng rồi nhưng bạn còn ngờ. Gói ôn sẽ hỏi lại sớm.'],
    solid: ['Đã nắm', 'Chắc và đúng', 'Mấy câu này bạn nắm rồi, gói ôn chỉ thỉnh thoảng hỏi lại.'],
};
const sureLine = r => r.sure === undefined ? '' : !r.sure ? 'Bạn chưa chắc câu nào.' : r.trap ? `Bạn chắc ${r.sure} câu, trong đó <b style="color:var(--r)">${r.trap} câu sai</b>.` : `Bạn chắc ${r.sure} câu và đúng cả ${r.sure}.`;

export function mountOnThi(root, ctx) {
    const el = frame(root), LAST = `uehnest_onthi_last_${ctx.appId}_${ctx.user.uid}`;
    let alive = true, turn = 0, subject = '', full = null, bank = null, plan = null, warned = false;
    const store = T.createPlanStore({ F: ctx.F, db: ctx.db, appId: ctx.appId, uid: ctx.user.uid, storage: localStorage, onError: e => { console.warn('[Ôn thi]', e); if (alive && !warned) { warned = true; ctx.toast('Chưa đồng bộ được, tiến độ đang lưu trên máy này.', 'warn'); } } });
    const today = () => T.dayOf(), save = () => { store.save(plan); };
    const top = () => { window.scrollTo({ top: 0 }); };
    const names = () => Object.keys(ctx.subjects()).filter(n => (ctx.subjects()[n]?.chapters || []).length).sort((a, b) => a.localeCompare(b, 'vi'));
    const examOf = name => ctx.examDate(name); // ngày thi gần nhất của môn trong Lịch trình, hoặc ''

    function pickFirst(list) {
        if (list.includes(ctx.subject)) return ctx.subject;
        const soon = list.map(n => [n, examOf(n)]).filter(x => x[1]).sort((a, b) => a[1].localeCompare(b[1]))[0];
        let last = ''; try { last = localStorage.getItem(LAST) || ''; } catch { /* bỏ qua */ }
        return list.includes(last) ? last : soon?.[0] || list[0];
    }
    async function boot() {
        el.innerHTML = '<p class="mut">Đang tải ngân hàng đề…</p>';
        for (let i = 0; i < 20 && alive && !names().length; i++) await new Promise(r => setTimeout(r, 300));
        if (!alive) return;
        const list = names();
        if (!list.length) { el.innerHTML = '<div class="card">Chưa tải được môn nào. Hãy kiểm tra mạng rồi mở lại trang này.</div>'; return; }
        await open(pickFirst(list));
    }
    async function open(name) {
        const n = ++turn; subject = name;
        try { localStorage.setItem(LAST, name); } catch { /* bỏ qua */ }
        el.innerHTML = '<p class="mut">Đang mở kế hoạch…</p>';
        const [p, old] = await Promise.all([store.load(name), store.mistakes(name)]);
        if (!alive || n !== turn) return;
        full = T.buildBank(ctx.subjects()[name]);
        plan = p || T.newPlan(name);
        bank = T.scopeBank(full, plan.scope);
        const added = T.importMistakes(plan, old, full, today());
        if (added && plan.exam) save();
        plan.exam && plan.diag ? home() : setup();
    }
    const picker = () => `<label class="f">Môn<select data-x="subject">${names().map(n => `<option ${n === subject ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
    const onPick = () => { at(el, 'subject').onchange = e => open(e.target.value); };

    const scopeName = () => bank === full ? '' : plan.scope;

    /* ---- bước 1: môn, ngày thi, thời gian rảnh ---- */
    function setup() {
        const again = !!plan.diag, first = plan.exam || examOf(subject), chs = full.chapters.filter(c => c.ids.length);
        const sizeOf = s => T.diagSize(T.scopeBank(full, s)), go = s => again && s === scopeName() ? 'Lưu' : `Làm ${sizeOf(s)} câu chẩn đoán`;
        el.innerHTML = `<h2>Còn mấy ngày, học gì trước?</h2>
          <p class="mut" style="margin-top:6px">Trả lời vài câu và cho biết bạn chắc tới đâu, để tìm ra điểm mù: chỗ bạn tưởng đã hiểu mà chưa. Mỗi ngày sau đó bạn nhận một gói ôn vừa đủ thời gian rảnh.</p>
          <form class="card" data-x="form"><div class="grid2" style="gap:16px">
            ${picker()}
            ${chs.length > 1 ? `<label class="f">Phạm vi<select data-x="scope"><option value="">Cả môn (${chs.length} chương)</option>${chs.map(c => `<option value="${esc(c.name)}" ${c.name === scopeName() ? 'selected' : ''}>${esc(c.name)} (${c.ids.length} câu)</option>`).join('')}</select></label>` : ''}
            <label class="f">Ngày thi<input type="date" data-x="exam" min="${today()}" value="${first && first >= today() ? first : ''}" required></label>
            <label class="f">Mỗi ngày rảnh<select data-x="min">${MINUTES.map(m => `<option value="${m}" ${m === plan.minutes ? 'selected' : ''}>${m} phút</option>`).join('')}</select></label>
          </div>
          <label class="row" style="margin-top:16px;flex-wrap:nowrap" data-x="cal-row"><input type="checkbox" data-x="cal" checked><span>Thêm ngày thi vào Lịch trình để được nhắc</span></label>
          <p class="err" data-x="msg" role="alert"></p>
          <div class="row" style="margin-top:16px"><button class="btn pri wide" data-x="ok">${go(scopeName())}</button>${again ? '<button type="button" class="btn wide" data-x="back">Quay lại</button>' : ''}</div></form>
          ${bank.skipped ? `<p class="mut" style="margin-top:10px">${bank.skipped} câu tự luận dài không dùng ở đây vì máy không chấm chắc được.</p>` : ''}`;
        onPick();
        const scope = () => at(el, 'scope')?.value || '';
        if (at(el, 'scope')) at(el, 'scope').onchange = () => { at(el, 'ok').textContent = go(scope()); };
        const calRow = () => { at(el, 'cal-row').hidden = !!at(el, 'exam').value && examOf(subject) === at(el, 'exam').value; };
        at(el, 'exam').onchange = calRow; calRow();
        if (again) at(el, 'back').onclick = home;
        at(el, 'form').onsubmit = e => {
            e.preventDefault();
            const exam = at(el, 'exam').value, moved = scope() !== scopeName(), bad = t => { at(el, 'msg').textContent = t; };
            if (!T.validDay(exam) || exam < today()) return bad('Ngày thi phải từ hôm nay trở đi.');
            if (!full.q.size) return bad('Môn này chưa có câu nào máy chấm được. Hãy chọn môn khác.');
            plan.exam = exam; plan.upd = Date.now();
            if (moved) { plan.scope = scope(); plan.pack = null; bank = T.scopeBank(full, plan.scope); }
            const min = Number(at(el, 'min').value);
            if (min !== plan.minutes && plan.pack && !plan.pack.pos) plan.pack = null; // gói chưa làm: chia lại theo thời gian mới
            plan.minutes = min; save();
            if (at(el, 'cal').checked && !at(el, 'cal-row').hidden) ctx.addExam(subject, exam);
            again && !moved ? home() : exam_('diag');
        };
    }

    /* ---- đề chẩn đoán và đề đo: không hiện đáp án giữa chừng ---- */
    function exam_(kind) {
        const day = today(), ids = T.pickExam(plan, bank, kind === 'diag' ? T.diagSize(bank) : T.TEST_SIZE), wrong = [], by = {};
        let i = 0, right = 0, sures = 0, traps = 0;
        const step = () => {
            if (i >= ids.length) return done();
            const q = bank.q.get(ids[i]);
            el.innerHTML = `<div class="row sp"><h2>${kind === 'diag' ? 'Chẩn đoán' : 'Đề đo'}</h2><button type="button" class="link" data-x="quit">Dừng</button></div>
              <div class="bar" style="margin-top:12px"><i style="width:${pct(i / ids.length)}"></i></div>
              <div class="card"><div class="row sp mut"><span>Câu ${i + 1}/${ids.length}</span><span>${esc(bank.chapters[q.ch].name)}</span></div><div data-x="q"></div></div>
              <p class="mut" style="margin-top:10px">Không biết thì chọn đại rồi bấm “Đoán”. Xong bài sẽ có giải thích.</p>`;
            at(el, 'quit').onclick = () => { if (confirm('Dừng bài này? Các câu đã trả lời vẫn được ghi nhận, nhưng chưa có điểm.')) plan.diag ? home() : setup(); };
            questionCard(at(el, 'q'), q, {
                rich: ctx.rich, typeset: ctx.typeset, quiet: true, askSure: true,
                onGraded: (ok, chosen, sure) => {
                    T.record(plan, q.id, ok, day, Date.now(), { sure, chosen }); save();
                    if (sure === T.SURE) { sures++; if (!ok) traps++; }
                    const c = by[q.ch] = by[q.ch] || [0, 0]; c[1]++;
                    if (ok) { right++; c[0]++; } else wrong.push([q, chosen, sure === T.SURE]);
                }, onDone: () => { i++; step(); top(); }
            });
        };
        const done = () => {
            const r = { at: Date.now(), day, right, total: ids.length, sure: sures, trap: traps, scope: scopeName() };
            if (kind === 'diag') plan.diag = r; else plan.tests.push(r);
            plan.upd = Date.now(); if (kind === 'diag') plan.pack = null;
            save();
            const before = kind === 'test' ? plan.diag : null, trapped = wrong.filter(w => w[2]), rest = wrong.filter(w => !w[2]);
            el.innerHTML = `<h2>${kind === 'test' ? 'Kết quả đo lại' : traps ? `Bạn có ${traps} điểm mù` : 'Đã tìm ra chỗ cần vá'}</h2>
              <div class="card"><div class="row sp"><div><div class="big">${right}/${ids.length}</div><div class="mut">câu đúng (${pct(right / ids.length)})</div></div>
              ${before ? `<div><div class="big">${before.right}/${before.total}</div><div class="mut">lúc chẩn đoán, ${T.dayVN(before.day)}</div></div>` : ''}</div>
              <p style="margin-top:12px">${sureLine(r)}</p>
              <ul class="chs" style="margin-top:14px">${Object.entries(by).map(([c, [a, b]]) => `<li><span class="dot ${a === b ? 'green' : a / b < .5 ? 'red' : 'yellow'}"></span><span class="nm">${esc(bank.chapters[c].name)}</span><span class="tag">${a}/${b}</span></li>`).join('')}</ul></div>
              ${trapped.length ? `<div class="card"><h3>Điểm mù: chắc mà sai (${trapped.length})</h3>${trapped.map(([q, chosen]) => review(q, chosen, true)).join('')}</div>` : ''}
              ${rest.length ? `<div class="card"><h3>Chưa nắm: sai khi chưa chắc (${rest.length})</h3>${rest.map(([q, chosen]) => review(q, chosen)).join('')}</div>` : ''}
              <div class="row" style="margin-top:16px"><button type="button" class="btn pri wide" data-x="go">Xem kế hoạch của tôi</button></div>`;
            ctx.typeset(el); bindTeach(); at(el, 'go').onclick = () => { home(); top(); };
        };
        step(); top();
    }
    const teachBtn = id => T.whyOf(bank.q.get(id)) ? `<button type="button" class="btn wide" data-tq="${esc(id)}" style="margin-bottom:12px">Giảng lại câu này</button>` : '';
    const bindTeach = () => el.querySelectorAll('[data-tq]').forEach(b => { b.onclick = () => ctx.openTeach(subject, bank.q.get(b.dataset.tq).ch, b.dataset.tq); });
    /* Danh sách câu của một ô trên bản đồ. */
    function list(kind) {
        const ids = T.quadrants(plan, bank)[kind], [name, , tip] = BOX[kind];
        el.innerHTML = `<div class="row sp"><h2>${name} (${ids.length})</h2><button type="button" class="link" data-x="back">Quay lại</button></div><p class="mut" style="margin-top:6px">${tip}</p>
          <div class="card">${ids.map(id => { const p = plan.q[id], q = bank.q.get(id); return review(q, p.x, kind === 'trap' || kind === 'gap', p.g ? `Đã giảng lại ${T.dayVN(p.g)}, chờ hỏi lại ngày khác. ` : ''); }).join('')}</div>`;
        ctx.typeset(el); bindTeach(); at(el, 'back').onclick = () => { home(); top(); }; top();
    }
    const review = (q, chosen, teach = false, note = '') => `<details><summary>${esc(q.text.length > 110 ? q.text.slice(0, 110) + '…' : q.text)}</summary>${q.text.length > 110 ? ctx.rich(q.text) : ''}
      ${note ? `<p class="mut">${note}</p>` : ''}${T.wrongPick(q, chosen) ? `<div class="note no"><b class="h">Bạn chọn: ${esc(T.wrongPick(q, chosen))}</b>${q.kind === 'mcq' && q.why[chosen] ? ctx.rich(q.why[chosen]) : ''}</div>` : ''}
      <div class="note ok" style="margin-bottom:12px"><b class="h">Đáp án đúng: ${esc(T.answerOf(q))}</b>${T.whyOf(q) ? ctx.rich(T.whyOf(q)) : ''}</div>${teach ? teachBtn(q.id) : ''}</details>`;

    /* ---- màn chính: hôm nay làm gì, bản đồ chương, các ngày tới ---- */
    function home() {
        const day = today(), left = T.daysLeft(plan, day), s = T.summary(plan, bank), chs = T.priorities(plan, bank), last = plan.tests.filter(t => (t.scope || '') === (plan.diag.scope || '')).pop(), box = T.quadrants(plan, bank);
        const p = plan.pack?.day === day ? plan.pack : null, finished = p && p.pos >= p.ids.length && !p.retry.length, started = p && !finished && p.pos > 0;
        const over = left < 0, evr = s.open + s.fixed;
        const headline = over ? 'Kỳ thi đã qua' : left === 0 ? 'Hôm nay thi' : `Còn ${left} ngày`;
        const next = finished ? null : p || (over ? null : (plan.pack = T.buildPack(plan, bank, day)));
        if (next && !p) save();
        const wait = Object.entries(plan.q).filter(([id, x]) => bank.q.has(id) && x.w === day).length;
        el.innerHTML = `<div class="row sp"><h2>${headline}<span class="mut" style="font-weight:600"> · thi ${T.dayVN(plan.exam)}</span></h2><button type="button" class="link" data-x="edit">Đổi ngày thi, phạm vi</button></div>
          ${scopeName() ? `<p class="mut" style="margin-top:6px">Đang ôn: ${esc(scopeName())}</p>` : ''}
          <div style="margin-top:12px;max-width:420px">${picker()}</div>
          <div class="grid2" style="margin-top:14px">
            <div class="card"><h3>${over ? 'Đặt ngày thi mới để ôn tiếp' : finished ? 'Xong gói hôm nay' : 'Gói ôn hôm nay'}</h3>
              ${over ? '<button type="button" class="btn pri wide" data-x="edit2">Đặt ngày thi</button>' : finished
                ? `<p>Đúng ${p.right}/${p.ids.length} câu${p.fixed ? `, vá xong ${p.fixed} câu` : ''}.${wait ? ` ${wait} câu sai hôm nay sẽ được hỏi lại từ ngày mai để chắc là bạn nhớ thật.` : ''}</p><div class="row" style="margin-top:14px"><button type="button" class="btn wide" data-x="more">Học thêm một gói</button></div>`
                : `<p>${next.ids.length} câu, khoảng ${plan.minutes} phút${next.gaps ? `. Có ${next.gaps} câu bạn từng sai${next.traps ? `, ${next.traps} câu là điểm mù` : ''}` : ''}.</p><p class="mut" style="margin-top:4px">${T.packChapters(next, bank).slice(0, 3).map(c => esc(c.name)).join(' · ')}</p>
                   <div class="row" style="margin-top:14px"><button type="button" class="btn pri wide" data-x="start">${started ? `Làm tiếp (${p.pos}/${p.ids.length})` : 'Bắt đầu'}</button></div>`}
            </div>
            <div class="card"><h3>Lỗ hổng của bạn</h3><div class="stats"><div><b style="color:var(--r)">${s.open}</b><span class="mut">đang hở</span></div><div><b style="color:var(--g)">${s.fixed}</b><span class="mut">đã vá</span></div><div><b>${evr ? pct(s.fixed / evr) : '–'}</b><span class="mut">tỷ lệ vá</span></div></div>
              <p class="mut" style="margin-top:12px">Một câu sai chỉ được tính “đã vá” khi bạn làm đúng lại vào một ngày khác, không phải nhờ đoán.</p></div>
          </div>
          <div class="card"><h3 style="margin:0">Bản đồ điểm mù</h3>
            <div class="map">${Object.entries(BOX).map(([k, [name, sub]]) => `<button type="button" class="${box[k].length ? k : ''}" data-box="${k}" ${box[k].length ? '' : 'disabled'}><b>${box[k].length}</b><span class="nm">${name}</span><span class="mut">${sub}</span></button>`).join('')}</div>
            <p class="mut" style="margin-top:12px">${s.trap ? `Từ đầu tới giờ có ${s.trap} điểm mù, đã vá ${s.trapFixed}.` : 'Chọn độ chắc ở mỗi câu để tìm ra điểm mù của mình.'}</p></div>
          <div class="card"><div class="row sp"><h3 style="margin:0">Học gì trước</h3><span class="mut">Đã thử ${s.seen}/${s.total} câu</span></div>
            <ul class="chs" style="margin-top:8px">${chs.map((c, k) => `<li ${k >= 6 ? 'hidden data-more' : ''}><span class="dot ${c.level}"></span><div style="min-width:0"><div class="nm">${esc(c.name)}</div><div class="mut">${c.seen ? `Đúng ${c.right}/${c.seen} câu đã thử${c.open ? `, còn hở ${c.open}` : ''}` : `${c.total} câu`}</div><button type="button" class="link" data-teach="${c.i}">Giảng lại chương này</button></div><span class="tag ${c.level}">${LEVEL[c.level]}</span></li>`).join('')}</ul>
            ${chs.length > 6 ? `<button type="button" class="link" data-x="all">Xem cả ${chs.length} chương</button>` : ''}</div>
          <div class="grid2" style="margin-top:14px">
            ${over ? '' : `<div class="card"><h3>Các ngày tới</h3><ul class="plan">${T.outline(plan, bank, day).map(d => `<li><b>${d.day === day ? 'Hôm nay' : T.dayVN(d.day)}</b><span>${d.kind === 'exam' ? '<b>Ngày thi</b>' : d.kind === 'test' ? 'Làm đề đo, vá nốt câu sai' : d.kind === 'review' ? 'Ôn lại câu cũ' : d.names.map(esc).join(', ')}</span></li>`).join('')}</ul><p class="mut" style="margin-top:8px">Dự kiến. Kế hoạch tự đổi theo kết quả mỗi ngày.</p></div>`}
            <div class="card"><h3>Đo tiến bộ</h3><p>Chẩn đoán ${T.dayVN(plan.diag.day)}: <b>${plan.diag.right}/${plan.diag.total}</b> (${pct(plan.diag.right / plan.diag.total)})${last ? `<br>Đo lại ${T.dayVN(last.day)}: <b>${last.right}/${last.total}</b> (${pct(last.right / last.total)})` : ''}</p>
              <p class="mut" style="margin-top:6px">${!last && !over && left <= 3 ? 'Sắp thi rồi, nên đo lại một lần.' : 'Đề đo ưu tiên câu bạn chưa gặp.'}</p>
              <div class="row" style="margin-top:14px"><button type="button" class="btn wide" data-x="test">Làm đề đo ${Math.min(T.TEST_SIZE, bank.q.size)} câu</button><button type="button" class="btn wide" data-x="mock">Thi thử có đồng hồ</button><button type="button" class="link" data-x="copy">Chép kết quả</button></div></div>
          </div>`;
        onPick();
        const on = (n, f) => { const b = at(el, n); if (b) b.onclick = f; };
        on('edit', setup); on('edit2', setup);
        on('start', () => { if (plan.pack.day !== today()) return home(); plan.pack.pos ? step() : read(); }); // để trang mở qua đêm thì lập gói mới
        on('more', () => { plan.pack = T.buildPack(plan, bank, day); plan.upd = Date.now(); save(); if (!plan.pack.ids.length) return ctx.toast('Hôm nay bạn đã làm hết câu của môn này.', 'ok'); read(); });
        on('test', () => exam_('test')); on('mock', () => ctx.openMock(subject));
        on('all', e => { el.querySelectorAll('[data-more]').forEach(x => { x.hidden = false; }); e.target.remove(); });
        on('copy', async () => {
            const t = `Ôn thi ${subject}${scopeName() ? ` (${scopeName()})` : ''} trên UEHNEST\nChẩn đoán ${T.dayVN(plan.diag.day)}: ${plan.diag.right}/${plan.diag.total}${last ? `\nĐo lại ${T.dayVN(last.day)}: ${last.right}/${last.total}` : ''}\nĐiểm mù (chắc mà sai): ${s.trap} câu, đã vá ${s.trapFixed}\nLỗ hổng đã vá: ${s.fixed}/${evr}`;
            try { await navigator.clipboard.writeText(t); ctx.toast('Đã chép kết quả.', 'ok'); } catch { prompt('Chép kết quả:', t); }
        });
        el.querySelectorAll('[data-box]').forEach(b => { b.onclick = () => list(b.dataset.box); });
        el.querySelectorAll('[data-teach]').forEach(b => { b.onclick = () => ctx.openTeach(subject, Number(b.dataset.teach)); });
        if (next && !next.ids.length) { at(el, 'start').disabled = true; }
    }

    /* ---- gói hôm nay ---- */
    function read() {
        const items = T.quickRead(plan.pack, bank);
        if (!items.length) return step();
        el.innerHTML = `<h2>Đọc nhanh trước khi làm</h2><p class="mut" style="margin-top:6px">Trích từ lời giải trong ngân hàng đề UEHNEST, đúng các chương của gói hôm nay.</p>
          ${items.map(q => `<div class="card"><div class="mut">${esc(bank.chapters[q.ch].name)}</div><div class="qt" style="margin:6px 0">${ctx.rich(q.text)}</div><p><b>${esc(T.answerOf(q))}</b></p><div style="margin-top:6px">${ctx.rich(T.whyOf(q))}</div></div>`).join('')}
          <div class="row" style="margin-top:16px"><button type="button" class="btn pri wide" data-x="go">Vào làm ${plan.pack.ids.length} câu</button></div>`;
        ctx.typeset(el); at(el, 'go').onclick = step; top();
    }
    function step() {
        const k = plan.pack;
        while (k.pos < k.ids.length && !bank.q.has(k.ids[k.pos])) k.pos++; // câu vừa bị admin sửa hoặc xoá
        k.retry = k.retry.filter(id => bank.q.has(id));
        const again = k.pos >= k.ids.length;
        if (again && !k.retry.length) { save(); home(); top(); return; }
        const q = bank.q.get(again ? k.retry[0] : k.ids[k.pos]), was = plan.q[q.id], day = k.day;
        el.innerHTML = `<div class="row sp"><h2>${again ? 'Làm lại câu vừa sai' : 'Gói ôn hôm nay'}</h2><button type="button" class="link" data-x="quit">Để sau</button></div>
          <div class="bar" style="margin-top:12px"><i style="width:${pct(k.pos / k.ids.length)}"></i></div>
          <div class="card"><div class="row sp mut"><span>${again ? `Còn ${k.retry.length} câu` : `Câu ${k.pos + 1}/${k.ids.length}`}</span><span>${esc(bank.chapters[q.ch].name)}</span></div>${!again && was?.w ? `<p class="tag red" style="margin-top:8px">${was.t ? 'Câu này từng là điểm mù của bạn' : 'Bạn từng sai câu này'}</p>` : ''}<div data-x="q"></div></div>`;
        at(el, 'quit').onclick = () => { home(); top(); };
        questionCard(at(el, 'q'), q, {
            rich: ctx.rich, typeset: ctx.typeset, askSure: !again, nextLabel: !again && k.pos === k.ids.length - 1 || again && k.retry.length === 1 ? 'Tiếp tục' : 'Câu tiếp',
            onGraded: (ok, chosen, sure) => {
                // Qua nửa đêm khi đang làm dở: vẫn tính theo ngày của gói, để "đúng lại ngày khác" không bị tính nhầm.
                const before = plan.q[q.id]?.w, now = T.record(plan, q.id, ok, day, Date.now(), { sure, chosen });
                if (again) { k.retry.shift(); if (!ok) k.retry.push(q.id); }
                else { k.pos++; if (ok) k.right++; else k.retry.push(q.id); if (before && now.f) { k.fixed++; at(el, 'fb').insertAdjacentHTML('afterbegin', '<div class="note info"><b class="h">Đã vá xong lỗ hổng này</b>Bạn từng sai, hôm nay làm đúng lại.</div>'); }
                    else if (ok && before) at(el, 'fb').insertAdjacentHTML('afterbegin', '<div class="note warn"><b class="h">Chưa tính là đã vá</b>Đúng nhờ đoán thì ngày khác hỏi lại cho chắc.</div>'); }
                save();
                const next = at(el, 'next');
                if (!ok && sure === T.SURE && next && plan.q[q.id].w) { next.insertAdjacentHTML('afterend', teachBtn(q.id)); const b = el.querySelector('[data-tq]'); if (b) b.style.marginBottom = 0; bindTeach(); }
            }, onDone: () => { step(); top(); }
        });
    }

    boot().catch(e => { console.error('[Ôn thi]', e); if (alive) el.innerHTML = '<div class="card">Không mở được phần Ôn thi. Hãy tải lại trang rồi thử lại.</div>'; });
    return { destroy() { alive = false; turn++; root.innerHTML = ''; } };
}
