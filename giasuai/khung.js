/* Phần giao diện dùng chung của "Ôn thi" và "Giảng lại": khung, màu, thẻ câu hỏi có chấm và giải thích. */
import { sameAnswer, answerOf, whyOf, SURE } from './onthi.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CSS = `
.va{--l:#e2e8f0;--s:#f8fafc;--c:#fff;--i:#0f172a;--m:#5b6779;--t:#005f69;--ts:#e6f4f5;--o:#c2410c;--g:#047857;--gs:#ecfdf5;--r:#be123c;--rs:#fff1f2;--y:#a16207;--ys:#fefce8;color:var(--i);font-size:15px;line-height:1.6;text-align:left}
html.dark .va{--l:#334155;--s:#0f172a;--c:#1e293b;--i:#e2e8f0;--m:#a3b1c6;--t:#5eead4;--ts:#12353a;--o:#fdba74;--g:#6ee7b7;--gs:#0c2f27;--r:#fda4af;--rs:#3b1420;--y:#fcd34d;--ys:#332a0c}
.va *{box-sizing:border-box}.va [hidden]{display:none!important}
.va h2{font-size:clamp(20px,3vw,26px);font-weight:800;line-height:1.25;margin:0;text-wrap:balance}.va h3{font-size:16px;font-weight:700;margin:0 0 10px}.va p{margin:0}
.va .mut{color:var(--m);font-size:13.5px}.va .err{color:var(--r)}
.va .card{background:var(--c);border:1px solid var(--l);border-radius:16px;padding:20px;margin-top:14px}
.va .row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.va .sp{justify-content:space-between}
.va .grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:14px}.va .grid2>.card{margin-top:0;min-width:0}
.va label.f{display:block;font-weight:600;font-size:14px}.va label.f>*{margin-top:6px;font-weight:400}
.va :is(input[type=date],input[type=text],select,textarea){width:100%;background:var(--s);color:var(--i);border:1px solid var(--l);border-radius:10px;padding:10px 12px;font:inherit;font-size:16px;min-height:44px}
.va textarea{resize:vertical}.va input[type=checkbox]{width:18px;height:18px;accent-color:#005f69;flex:none}
.va :is(button,input,select,textarea,summary):focus-visible{outline:2px solid var(--t);outline-offset:2px}
.va .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 18px;border-radius:10px;border:1px solid var(--l);background:var(--c);color:var(--i);font:inherit;font-weight:600;font-size:14.5px;cursor:pointer}
.va .btn:hover{border-color:var(--t)}.va .btn.pri{background:#005f69;border-color:#005f69;color:#fff}.va .btn.pri:hover{background:#004850}.va .btn:disabled{opacity:.5;cursor:not-allowed}
.va .link{background:none;border:0;padding:6px 0;color:var(--t);font:inherit;font-weight:600;font-size:14px;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.va .big{font-size:34px;font-weight:800;line-height:1.1;font-variant-numeric:tabular-nums}
.va .stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.va .stats>div{min-width:0}.va .stats b{display:block;font-size:24px;line-height:1.2;font-variant-numeric:tabular-nums}
.va .chs{list-style:none;margin:0;padding:0}.va .chs li{display:grid;grid-template-columns:12px minmax(0,1fr) auto;gap:12px;align-items:center;padding:11px 0;border-top:1px solid var(--l)}.va .chs li:first-child{border-top:0}
.va .dot{width:12px;height:12px;border-radius:50%;background:var(--l)}.va .dot.red{background:#e11d48}.va .dot.yellow{background:#eab308}.va .dot.green{background:#10b981}.va .dot.new{background:transparent;border:2px solid var(--m)}
.va .nm{overflow-wrap:anywhere;font-weight:600}.va .tag{font-size:13px;font-weight:600;white-space:nowrap}.va .tag.red{color:var(--r)}.va .tag.yellow{color:var(--y)}.va .tag.green{color:var(--g)}.va .tag.new{color:var(--m)}
.va .bar{height:6px;border-radius:3px;background:var(--l);overflow:hidden}.va .bar i{display:block;height:100%;background:#005f69;transition:width .25s}html.dark .va .bar i{background:#5eead4}
.va .qt{font-size:17px;font-weight:600;line-height:1.55;overflow-wrap:anywhere;margin:14px 0}.va .opts{display:grid;gap:9px}
.va .opt{display:grid;grid-template-columns:26px minmax(0,1fr);gap:6px;text-align:left;width:100%;min-height:48px;padding:12px 14px;border:1px solid var(--l);border-radius:12px;background:var(--s);color:var(--i);font:inherit;cursor:pointer;overflow-wrap:anywhere}
.va .opt b{color:var(--t)}.va .opt:not(:disabled):hover{border-color:var(--t)}.va .opt:disabled{cursor:default}.va .opt.ok{border-color:#10b981;background:var(--gs)}.va .opt.no{border-color:#e11d48;background:var(--rs)}
.va .opt.sel{border-color:var(--t);background:var(--ts);box-shadow:inset 0 0 0 1px var(--t)}
.va .sure{margin-top:14px}.va .sure>div{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:8px}.va .sure .btn{padding:0 8px;min-height:48px}
.va .map{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}.va .map button{display:flex;flex-direction:column;justify-content:flex-start;min-width:0;text-align:left;font:inherit;color:var(--i);border:1px solid var(--l);border-radius:12px;padding:12px 14px;background:var(--s);cursor:pointer}.va .map button:not(:disabled):hover{border-color:var(--t)}.va .map button:disabled{cursor:default}
.va .map b{display:block;font-size:26px;line-height:1.2;font-variant-numeric:tabular-nums}.va .map .nm{display:block}.va .map .trap{background:var(--rs);border-color:#e11d48}.va .map .trap b{color:var(--r)}.va .map .solid b{color:var(--g)}.va .map .lucky b{color:var(--y)}
.va .note{border-radius:12px;padding:12px 14px;margin-top:12px;overflow-wrap:anywhere}.va .note.ok{background:var(--gs)}.va .note.no{background:var(--rs)}.va .note.warn{background:var(--ys)}.va .note.info{background:var(--ts)}.va .note b.h{display:block;margin-bottom:3px}.va .note.ok b.h{color:var(--g)}.va .note.no b.h{color:var(--r)}
.va .plan{list-style:none;margin:0;padding:0}.va .plan li{display:grid;grid-template-columns:78px minmax(0,1fr);gap:10px;padding:8px 0;border-top:1px solid var(--l)}.va .plan li:first-child{border-top:0}.va .plan b{font-variant-numeric:tabular-nums}
.va details summary{cursor:pointer;font-weight:600;padding:6px 0}
.va .talk{display:flex;flex-direction:column;gap:12px;margin-top:14px}.va .me,.va .it{max-width:min(88%,620px);border-radius:16px;padding:12px 15px;overflow-wrap:anywhere;white-space:pre-line}
.va .me{align-self:flex-end;background:#005f69;color:#fff;border-bottom-right-radius:4px}.va .it{align-self:flex-start;background:var(--c);border:1px solid var(--l);border-bottom-left-radius:4px}
.va .src{align-self:stretch;border-left:3px solid #f26f21;background:var(--c);padding:10px 14px;border-radius:0 12px 12px 0;font-size:14px;overflow-wrap:anywhere}
.va .pet{display:grid;grid-template-columns:auto minmax(0,1fr);gap:14px;align-items:center}.va .pet canvas{width:84px;height:100px;image-rendering:pixelated}
@media(max-width:640px){.va .card{padding:16px}.va .wide{width:100%}}
@media(prefers-reduced-motion:reduce){.va .bar i{transition:none}}`;

export function frame(root) {
    if (!document.getElementById('va-css')) { const s = document.createElement('style'); s.id = 'va-css'; s.textContent = CSS; document.head.appendChild(s); }
    root.innerHTML = '<div class="va"></div>';
    return root.firstElementChild;
}
export const at = (el, name) => el.querySelector(`[data-x="${name}"]`);
export const LEVEL = { red: 'Yếu', yellow: 'Chưa chắc', green: 'Vững', new: 'Chưa thử', none: 'Chưa có câu chấm máy' };
const LETTERS = 'ABCDEF';

/*
 * Vẽ một câu vào el, chấm và gọi onDone(đúng?) đúng một lần khi người dùng bấm tiếp.
 * onGraded(đúng?) chạy ngay lúc chấm, để tiến độ được lưu dù người dùng đóng trang trước khi bấm tiếp.
 * quiet: đề đo, không hiện đáp án ngay.
 * askSure: chọn đáp án xong còn chọn độ chắc rồi mới chấm; độ chắc là tham số thứ ba của onGraded.
 * Phương án giữ nguyên thứ tự gốc vì lời giải thích trong ngân hàng đề hay nhắc tới chữ A, B, C, D.
 */
export function questionCard(el, q, { rich, typeset, quiet = false, askSure = false, nextLabel = 'Câu tiếp', onGraded, onDone }) {
    el.innerHTML = `<div class="qt">${rich(q.text)}</div>` + (q.kind === 'mcq'
        ? `<div class="opts">${q.options.map((o, i) => o ? `<button type="button" class="opt" data-o="${i}"><b>${LETTERS[i] || i + 1}.</b><span>${esc(o)}</span></button>` : '').join('')}</div>`
        : `<form class="row" data-x="fill"><input type="text" data-x="val" aria-label="Đáp án của bạn" placeholder="Nhập đáp án" autocomplete="off" style="flex:1 1 200px;width:auto">${askSure ? '' : '<button class="btn pri">Trả lời</button>'}</form>`)
        + (askSure ? `<div class="sure" data-x="sure" hidden role="group" aria-label="Bạn chắc tới đâu?"><b>Bạn chắc tới đâu?</b><div><button type="button" class="btn" data-s="2">Chắc</button><button type="button" class="btn" data-s="1">Hơi ngờ</button><button type="button" class="btn" data-s="0">Đoán</button></div></div>` : '') + '<div data-x="fb" aria-live="polite"></div>';
    typeset(el);
    let graded = false, left = false, sure;
    const leave = ok => { if (!left) { left = true; onDone(ok); } };
    const box = (cls, head, body) => `<div class="note ${cls}">${head ? `<b class="h">${head}</b>` : ''}${body}</div>`;
    function finish(ok, chosen) {
        if (quiet) { onGraded(ok, chosen, sure); return leave(ok); }
        const why = whyOf(q), mine = q.kind === 'mcq' && !ok ? q.why[chosen] : '';
        const fb = at(el, 'fb');
        fb.innerHTML = (ok ? box('ok', sure !== undefined && sure !== SURE ? 'Đúng, nhưng bạn chưa chắc' : 'Đúng rồi', why ? rich(why) : '') : box('no', sure === SURE ? 'Điểm mù: bạn chắc, mà sai' : 'Chưa đúng', mine ? rich(mine) : '') + box('ok', `Đáp án đúng: ${q.kind === 'mcq' ? `${LETTERS[q.correct]}. ` : ''}${esc(answerOf(q))}`, why ? rich(why) : '<span class="mut">Câu này chưa có lời giải thích.</span>'))
            + `<div class="row" style="margin-top:14px"><button type="button" class="btn pri wide" data-x="next">${nextLabel}</button>${!ok && q.kind === 'fill' ? '<button type="button" class="btn wide" data-x="same">Mình đúng, chỉ khác cách ghi</button>' : ''}</div>`;
        typeset(fb);
        let result = ok;
        // Câu điền số: người học được sửa kết quả chấm trước khi đi tiếp, nên chỉ ghi nhận câu sai lúc rời câu.
        const pending = !ok && q.kind === 'fill';
        if (!pending) onGraded(ok, chosen, sure);
        at(fb, 'next').onclick = () => { if (pending && !left) onGraded(result, chosen, sure); leave(result); };
        const same = at(fb, 'same'); if (same) same.onclick = () => { result = true; at(fb, 'next').click(); };
        at(fb, 'next').focus({ preventScroll: true }); fb.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    let picked = null;
    const pick = b => {
        graded = true;
        const i = Number(b.dataset.o), ok = i === q.correct;
        el.querySelectorAll('[data-o]').forEach(x => { x.disabled = true; if (!quiet) { if (Number(x.dataset.o) === q.correct) x.classList.add('ok'); else if (x === b) x.classList.add('no'); } });
        finish(ok, i);
    };
    const fill = () => {
        const v = at(el, 'val').value.trim(); if (graded || !v) return; graded = true;
        el.querySelectorAll('[data-x=fill] :is(input,button)').forEach(x => { x.disabled = true; });
        finish(sameAnswer(v, q.answer), v);
    };
    const row = at(el, 'sure'), showSure = () => { if (row.hidden) { row.hidden = false; row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } };
    if (q.kind === 'mcq') el.querySelector('.opts').onclick = e => {
        const b = e.target.closest('[data-o]'); if (!b || graded) return;
        if (!askSure) return pick(b);
        picked = b; el.querySelectorAll('[data-o]').forEach(x => { x.classList.toggle('sel', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        showSure();
    };
    else {
        at(el, 'fill').onsubmit = e => { e.preventDefault(); if (!askSure) fill(); else if (at(el, 'val').value.trim()) row.querySelector('button').focus(); };
        if (askSure) at(el, 'val').oninput = e => { if (e.target.value.trim()) showSure(); else row.hidden = true; };
    }
    if (row) row.onclick = e => {
        const s = e.target.closest('[data-s]'); if (!s || graded || (q.kind === 'mcq' && !picked)) return;
        sure = Number(s.dataset.s); row.hidden = true; picked?.classList.remove('sel');
        q.kind === 'mcq' ? pick(picked) : fill();
    };
}
