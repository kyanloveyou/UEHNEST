import { TOURS, FAQ, SUGGEST_AFTER, isNewAccount, mergeState, shouldTour, faqFor } from './huongdan.js';
import { askSmall, MAX_ASK } from './chatnho.js';
import { makeGeminiGen } from './lib/ai.js';
import { renderMarkdown, esc } from './lib/markdown.js';

const BACKDROP_MS = 600, FADE_MS = 450, BASE_W = 160, BASE_H = 210, WALK_FROM = 40, REPLAY = 'Dẫn mình đi một vòng';
const wait = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = () => innerWidth < 640;
const viewW = () => document.documentElement.clientWidth;

const CSS = `
html.co-linh-vat #ai-fab{display:none!important}
html.lv-dang-dan :is(#support-widget,#support-mini-btn){visibility:hidden!important}
.lv{--c:#fff;--i:#0f172a;--m:#475569;--l:#cbd5e1;--s:#f1f5f9;--t:#005f69;--o:#c2410c;color:var(--i);font-size:15px;line-height:1.5;text-align:left}
html.dark .lv{--c:#1e293b;--i:#f1f5f9;--m:#cbd5e1;--l:#475569;--s:#0f172a;--t:#5eead4;--o:#fdba74}
.lv *{box-sizing:border-box}.lv [hidden]{display:none!important}
.lv-pet{position:fixed;left:0;top:0;width:${BASE_W}px;height:${BASE_H}px;z-index:90;transform-origin:50% 100%;pointer-events:none;will-change:transform}
.lv-pet.noi{z-index:620}
.lv-pet button{position:absolute;inset:0;padding:0;border:0;background:none;cursor:pointer;transform-origin:50% 100%;transition:transform .2s}
.lv-pet.goc button{pointer-events:auto}.lv-pet.goc button:is(:hover,:focus-visible){transform:translateX(-14px) scale(1.06)}
.lv-pet button:focus-visible{outline:4px solid #f26f21;outline-offset:2px;border-radius:20px}
.lv-pet canvas{display:block;margin:0 auto}
html.dark .lv-pet canvas{filter:drop-shadow(1px 0 0 rgba(255,255,255,.55)) drop-shadow(-1px 0 0 rgba(255,255,255,.55)) drop-shadow(0 -1px 0 rgba(255,255,255,.55))}
.lv-tag{position:absolute;right:58%;top:4px;background:#005f69;color:#fff;font-size:30px;font-weight:700;line-height:1;padding:13px 18px;border-radius:18px 18px 4px 18px;white-space:nowrap}
.lv-pet:not(.goc) .lv-tag{display:none}
.lv-shade{position:fixed;inset:0;z-index:600;touch-action:none}
.lv-shade.toi{background:rgba(8,20,28,.68)}
.lv-hole{position:fixed;z-index:601;border-radius:16px;box-shadow:0 0 0 200vmax rgba(8,20,28,.68);outline:3px solid #f26f21;outline-offset:2px;pointer-events:none}
.lv-say{position:fixed;z-index:610;background:var(--c);border:2px solid var(--t);border-radius:16px;padding:14px 16px 12px;box-shadow:0 14px 34px rgba(0,0,0,.28)}
.lv-say h3{font-size:17px;font-weight:700;margin:0 0 4px}.lv-say p{margin:0;color:var(--m)}
.lv-row{display:flex;align-items:center;gap:8px;margin-top:12px}.lv-row .n{margin-right:auto;font-size:13px;color:var(--m)}
.lv .b{min-height:44px;padding:0 14px;border-radius:10px;border:1px solid var(--l);background:var(--c);color:var(--i);font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.lv .b.pri{background:#005f69;border-color:#005f69;color:#fff}.lv .b.nhe{border-color:transparent;background:none;color:var(--m);padding:0 8px}
.lv :is(.b,.x,input):focus-visible{outline:3px solid #f26f21;outline-offset:2px}
.lv-chat{position:fixed;z-index:95;right:16px;bottom:112px;width:350px;max-height:min(480px,calc(100dvh - 130px));display:flex;flex-direction:column;background:var(--c);border:1px solid var(--l);border-radius:18px;box-shadow:0 18px 44px rgba(0,0,0,.26);overflow:hidden}
.lv-chat header{display:flex;align-items:center;gap:2px;padding:6px 6px 6px 16px;border-bottom:1px solid var(--l)}.lv-chat header b{margin-right:auto}
.lv .x{width:44px;height:44px;border:0;background:none;color:var(--m);font-size:16px;cursor:pointer;border-radius:10px}
.lv-log{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:14px;display:flex;flex-direction:column;gap:10px}
.lv-log>div{max-width:90%;padding:9px 12px;border-radius:14px;overflow-wrap:anywhere}
.lv-log .bot{background:var(--s);align-self:flex-start;border-bottom-left-radius:4px}.lv-log .me{background:#005f69;color:#fff;align-self:flex-end;border-bottom-right-radius:4px;white-space:pre-wrap}
.lv-log .bot p{margin:0 0 6px}.lv-log .bot p:last-child{margin:0}.lv-log .bot ul{list-style:disc;padding-left:18px;margin:4px 0}.lv-log .bot ol{list-style:decimal;padding-left:20px;margin:4px 0}
.lv-log .bot .lv-row{flex-wrap:wrap;margin-top:8px}.lv-log .loi{color:var(--o)}
.lv-chips{display:flex;flex-wrap:wrap;gap:6px}.lv-chips .b{min-height:40px;padding:0 12px;border-radius:999px;color:var(--t);border-color:var(--t)}
.lv-chat form{display:flex;gap:8px;padding:10px;border-top:1px solid var(--l)}
.lv-chat input{flex:1;min-width:0;min-height:44px;border:1px solid var(--l);border-radius:10px;padding:0 12px;background:var(--c);color:var(--i);font:inherit;font-size:16px}
@media (max-width:639px){.lv-chat{left:12px;right:12px;bottom:92px;width:auto;max-height:min(460px,calc(100dvh - 108px))}
body:has(#onthi-section:not(.hidden)) .lv:not(.dan):not(.mo) .lv-pet.goc{visibility:hidden}}
@media (prefers-reduced-motion:reduce){.lv-pet button{transition:none}}
`;

export function createLinhVat(ctx) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    const root = document.createElement('div');
    root.className = 'lv';
    root.hidden = true;
    root.innerHTML = `
      <div class="lv-shade" hidden></div><div class="lv-hole" hidden></div>
      <div class="lv-say" role="dialog" aria-modal="true" aria-labelledby="lv-h" aria-describedby="lv-p" hidden>
        <h3 id="lv-h"></h3><p id="lv-p"></p>
        <div class="lv-row"><span class="n"></span><button type="button" class="b nhe" data-l="skip">Bỏ qua</button><button type="button" class="b" data-l="back">Lùi</button><button type="button" class="b pri" data-l="next"></button></div>
      </div>
      <section class="lv-chat" role="dialog" aria-label="Chat với Học bá mũ xanh" hidden>
        <header><b>Học bá mũ xanh</b><button type="button" class="x" data-l="big" aria-label="Phóng to" title="Phóng to"><i class="fa-solid fa-expand" aria-hidden="true"></i></button><button type="button" class="x" data-l="close" aria-label="Đóng"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></header>
        <div class="lv-log" aria-live="polite"></div>
        <form><input type="text" maxlength="${MAX_ASK}" placeholder="Hỏi mình đi…" aria-label="Câu hỏi" autocomplete="off"><button class="b pri" data-l="send">Gửi</button></form>
      </section>
      <div class="lv-pet"><button type="button" tabindex="-1" aria-label="Hỏi Học bá mũ xanh" aria-expanded="false"><canvas></canvas><span class="lv-tag" aria-hidden="true">Hỏi mình</span></button></div>`;
    document.body.append(root);
    const q = s => root.querySelector(s), part = n => q(`[data-l="${n}"]`);
    const shade = q('.lv-shade'), hole = q('.lv-hole'), say = q('.lv-say'), pet = q('.lv-pet'), petBtn = q('.lv-pet button'), chat = q('.lv-chat'), log = q('.lv-log'), input = q('.lv-chat input');
    let drawn = null;
    const appear = () => { drawn ||= window.UehMascot?.mount(q('canvas'), { variant: 'hocba', size: BASE_W, track: [input], legs: true }); root.hidden = false; };
    document.documentElement.classList.add('co-linh-vat');

    let pos = { x: 0, y: 0, s: 1 }, hop = 0, uid = '', state = null, tour = null, atCorner = false, session = 0, queued = '';
    let turns = [], asked = 0, offered = false, busy = false, abort = null;

    const paint = (squash = 1) => { pet.style.transform = `translate(${pos.x - BASE_W / 2}px,${pos.y - BASE_H}px) scale(${pos.s * (2 - squash)},${pos.s * squash})`; };
    const corner = () => narrow() ? { x: viewW() - 32, y: innerHeight - 10, s: 0.4 } : { x: viewW() - 42, y: innerHeight - 12, s: 0.5 };
    function jump(to) {
        const from = { ...pos }, run = ++hop;
        const soft = calm(), far = Math.hypot(to.x - from.x, to.y - from.y), walks = Math.abs(to.x - from.x) > WALK_FROM, ms = walks ? clamp(far * 1.5, 600, 1100) : clamp(far * 0.9, 380, 800), lift = walks ? 0 : soft ? clamp(far * 0.06, 8, 24) : clamp(far * 0.28, 40, 150), start = performance.now();
        drawn?.walk?.(walks, to.x - from.x);
        return new Promise(done => {
            const frame = now => {
                if (run !== hop) return done();
                const t = clamp((now - start) / ms, 0, 1);
                pos = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t - lift * 4 * t * (1 - t), s: from.s + (to.s - from.s) * t };
                if (t < 1) { paint(soft || walks ? 1 : t < 0.12 ? 0.86 + t : 1.04); requestAnimationFrame(frame); return; }
                pos = { ...to }; drawn?.walk?.(false); paint(soft || walks ? 1 : 0.84);
                setTimeout(() => { if (run === hop) paint(); done(); }, 90);
            };
            requestAnimationFrame(frame);
        });
    }
    function rest(on) {
        atCorner = on;
        pet.classList.toggle('goc', on);
        pet.classList.toggle('noi', !on);
        petBtn.tabIndex = on ? 0 : -1;
    }
    async function toCorner() { const mine = session; await jump(corner()); if (mine === session && !tour) rest(true); }

    const localKey = () => `uehnest_huongdan_${uid}`;
    const readLocal = () => { try { return JSON.parse(localStorage.getItem(localKey())); } catch { return null; } };
    function save() {
        try { localStorage.setItem(localKey(), JSON.stringify(state)); } catch { }
        Promise.resolve(ctx.save(uid, state)).catch(e => console.warn('[Linh vật] chưa lưu được tiến độ hướng dẫn:', e));
    }

    const shown = id => { const el = document.getElementById(id); return !!el && !el.classList.contains('hidden'); };
    function here() {
        if (shown('onthi-section')) return document.querySelector('[data-va][aria-pressed="true"]')?.dataset.va || 'onthi';
        return Object.keys(TOURS).find(k => TOURS[k].section !== 'onthi-section' && shown(TOURS[k].section)) || '';
    }
    const covered = () => !!document.querySelector('dialog[open]') || [...document.querySelectorAll('.fixed.inset-0:not(.hidden)')].some(el => !root.contains(el) && getComputedStyle(el).pointerEvents !== 'none' && el.offsetWidth > 0);
    const target = step => { const el = step.at && document.querySelector(step.at); return el && el.getClientRects().length ? el : null; };

    async function offer() {
        const name = here(), mine = session;
        if (!name || tour || queued === name || !atCorner || !shouldTour(state, name)) return;
        queued = name;
        for (let i = 0; i < 40 && mine === session && here() === name; i++) {
            await wait(i ? 250 : 450);
            if (mine !== session || here() !== name || tour) break;
            if (covered() || !target(TOURS[name].steps[0])) continue;
            if (shouldTour(state, name)) start(name);
            break;
        }
        if (queued === name) queued = '';
    }
    new MutationObserver(() => {
        if (tour && here() !== tour.name) finish();
        if (!uid) return;
        offer();
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'aria-pressed'] });

    function start(name) {
        const steps = TOURS[name].steps.filter(s => !s.at || target(s));
        if (!steps.length) return false;
        closeChat();
        if (state && !state.seen.includes(name)) { state.seen.push(name); save(); }
        tour = { name, steps, i: 0, el: null, raf: 0, focus: document.activeElement };
        rest(false);
        root.classList.add('dan');
        document.documentElement.classList.add('lv-dang-dan');
        shade.hidden = false;
        show(0);
        return true;
    }
    async function show(i) {
        const mine = tour, step = mine.steps[i];
        mine.i = i;
        mine.el = target(step);
        cancelAnimationFrame(mine.raf);
        say.hidden = true;
        shade.classList.toggle('toi', !mine.el);
        hole.hidden = !mine.el;
        q('#lv-h').textContent = step.title.replace('{ten}', ctx.name());
        q('#lv-p').textContent = step.say;
        q('.lv-say .n').textContent = `${i + 1}/${mine.steps.length}`;
        part('back').hidden = i === 0;
        part('skip').hidden = i === mine.steps.length - 1;
        part('next').textContent = step.ok || (i === mine.steps.length - 1 ? 'Xong' : 'Tiếp');
        if (mine.el) {
            const tall = mine.el.getBoundingClientRect().height > innerHeight * 0.45;
            mine.el.scrollIntoView({ block: tall ? 'start' : 'center', behavior: 'instant' });
            if (tall) scrollBy({ top: -90, behavior: 'instant' });
            follow();
        } else if (i) scrollTo({ top: 0, behavior: 'instant' });
        say.style.visibility = 'hidden';
        say.hidden = false;
        await jump(place());
        if (tour !== mine || mine.i !== i) return;
        place();
        say.style.visibility = '';
        part('next').focus({ preventScroll: true });
    }
    function box() {
        const r = tour.el.getBoundingClientRect(), pad = 6, top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
        return { left, top, right: Math.min(viewW() - 4, r.right + pad), bottom: Math.min(innerHeight - 4, r.bottom + pad) };
    }
    function follow() {
        if (!tour?.el) return;
        if (!tour.el.isConnected) tour.el = target(tour.steps[tour.i]) || tour.el;
        const b = box();
        Object.assign(hole.style, { left: b.left + 'px', top: b.top + 'px', width: Math.max(0, b.right - b.left) + 'px', height: Math.max(0, b.bottom - b.top) + 'px' });
        tour.raf = requestAnimationFrame(follow);
    }
    function place() {
        const small = narrow(), s = small ? 0.45 : 0.56, pw = BASE_W * s, ph = BASE_H * s, vw = viewW(), vh = innerHeight;
        const sw = Math.min(360, vw - 24);
        say.style.width = sw + 'px';
        const sh = say.offsetHeight, w = small ? sw : sw + pw + 6, h = small ? sh + ph - 6 : Math.max(sh, ph);
        let x = (vw - w) / 2, y = (vh - h) / 2;
        if (tour.el) {
            const b = box(), gap = 14;
            x = clamp((b.left + b.right - w) / 2, 12, vw - w - 12);
            if (vh - b.bottom >= h + gap + 8) y = b.bottom + gap;
            else if (b.top >= h + gap + 8) y = b.top - gap - h;
            else {
                y = vh - h - 12;
                if (vw - b.right >= w + gap + 8) { x = b.right + gap; y = clamp(b.top, 12, vh - h - 12); }
                else if (b.left >= w + gap + 8) { x = b.left - gap - w; y = clamp(b.top, 12, vh - h - 12); }
            }
        }
        say.style.left = (small ? x : x + pw + 6) + 'px';
        say.style.top = (small ? y + ph - 6 : y + h - sh) + 'px';
        return { x: small ? x + pw / 2 + 10 : x + pw / 2, y: small ? y + ph : y + h, s };
    }
    function finish(stop = false) {
        if (!tour) return;
        const old = tour;
        tour = null;
        cancelAnimationFrame(old.raf);
        say.hidden = shade.hidden = hole.hidden = true;
        root.classList.remove('dan');
        document.documentElement.classList.remove('lv-dang-dan');
        if (stop && state) { state.on = false; save(); }
        if (old.focus?.isConnected && old.focus !== document.body) old.focus.focus({ preventScroll: true });
        if (uid) toCorner().then(offer);
    }
    const go = d => { if (!tour || say.style.visibility === 'hidden') return; const i = tour.i + d; if (i >= tour.steps.length) finish(); else if (i >= 0) show(i); };

    part('next').onclick = () => go(1);
    part('back').onclick = () => go(-1);
    part('skip').onclick = () => finish(true);
    shade.onclick = e => {
        if (!tour?.el) return;
        const b = box();
        if (e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom) go(1);
    };
    for (const name of ['wheel', 'touchmove']) shade.addEventListener(name, e => e.preventDefault(), { passive: false });
    document.addEventListener('keydown', e => {
        if (!tour) { if (e.key === 'Escape' && !chat.hidden && root.contains(document.activeElement)) closeChat(true); return; }
        if (e.key === 'Escape') { e.stopPropagation(); finish(true); }
        else if (e.key === 'ArrowRight') go(1);
        else if (e.key === 'ArrowLeft') go(-1);
        else if (e.key === 'Tab') {
            const all = [...say.querySelectorAll('button:not([hidden])')], i = all.indexOf(document.activeElement);
            e.preventDefault();
            all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
        }
    }, true);
    addEventListener('resize', () => {
        if (tour) { if (say.style.visibility !== 'hidden') { pos = place(); paint(); } }
        else if (atCorner) { stand(); pos = corner(); paint(); }
    });

    function line(cls, html) {
        const d = document.createElement('div');
        d.className = cls;
        d.innerHTML = html;
        log.append(d);
        log.scrollTop = cls === 'me' ? log.scrollHeight : Math.min(log.scrollHeight, d.offsetTop - log.offsetTop - 50);
        return d;
    }
    function buttons(el, list) {
        const row = document.createElement('div');
        row.className = 'lv-row';
        list.forEach(([label, fn, main]) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'b' + (main ? ' pri' : ''); b.textContent = label; b.onclick = () => fn(el);
            row.append(b);
        });
        el.append(row);
        log.scrollTop = log.scrollHeight;
    }
    function greet() {
        line('bot', '<p>Chào bạn! Hỏi mình cách dùng web, hoặc chỗ nào trong bài bạn đang vướng nhé.</p>');
        const chips = document.createElement('div');
        chips.className = 'lv-chips';
        chips.style.cssText = 'max-width:none;padding:0';
        [...FAQ.map(f => f.q), REPLAY].forEach(text => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'b'; b.textContent = text;
            b.onclick = () => text === REPLAY ? replay() : answer(text, FAQ.find(f => f.q === text).a);
            chips.append(b);
        });
        log.append(chips);
    }
    function replay() {
        closeChat();
        const name = here();
        if (!name || !start(name)) ctx.toast('Mục này chưa có hướng dẫn. Bạn về Sảnh rồi thử lại nhé.');
    }
    function openChat() {
        chat.hidden = false;
        root.classList.add('mo');
        petBtn.setAttribute('aria-expanded', 'true');
        if (!log.childElementCount) greet();
        if (matchMedia('(hover: hover)').matches) input.focus({ preventScroll: true });
    }
    function closeChat(back = false) {
        chat.hidden = true;
        root.classList.remove('mo');
        petBtn.setAttribute('aria-expanded', 'false');
        if (back) petBtn.focus({ preventScroll: true });
    }
    function counted() {
        asked++;
        if (offered || asked < SUGGEST_AFTER) return;
        offered = true;
        buttons(line('bot', '<p>Bạn có muốn phóng to không? Bản lớn chọn được môn, nạp được file và cho xem nguồn.</p>'), [['Phóng to', enlarge, true], ['Để sau', el => el.remove()]]);
    }
    function answer(question, text) {
        if (busy) return;
        line('me', esc(question));
        line('bot', renderMarkdown(text).html);
        counted();
    }
    async function enlarge() { closeChat(); await ctx.enlarge(turns.slice()); }
    async function ask(question) {
        if (busy || !question) return;
        const mine = session, known = faqFor(question);
        busy = true; part('send').disabled = true; input.value = '';
        line('me', esc(question));
        const box = line('bot', '<p>Để mình nghĩ chút…</p>');
        try {
            const key = known && !ctx.hasKey() ? '' : await ctx.getKey();
            if (mine !== session) return;
            if (!key) {
                box.innerHTML = known ? renderMarkdown(known.a).html : '<p>Câu này mình cần AI để trả lời. Bạn gắn Gemini API key rồi hỏi lại nhé.</p>';
                if (!known) { buttons(box, [['Gắn API key', () => { closeChat(); ctx.openKey(); }, true]]); input.value = question; return; }
            } else {
                abort = new AbortController();
                const signal = abort.signal, gen = (body, opt) => makeGeminiGen({ getKey: () => key })(body, { ...opt, signal });
                const a = await askSmall({ gen, turns, question, ...ctx.lesson() });
                if (mine !== session) return;
                turns.push({ q: question, a });
                box.innerHTML = renderMarkdown(a).html;
            }
            counted();
        } catch (e) {
            if (mine !== session) return;
            box.innerHTML = `<p class="loi">${esc(String(e?.message || e).replace(/“Cài đặt AI”( ở đầu trang)?/g, 'mục API Key AI'))}</p>`;
            input.value = question;
        } finally {
            if (mine === session) { busy = false; part('send').disabled = false; }
        }
    }
    petBtn.onclick = () => { if (atCorner) chat.hidden ? openChat() : closeChat(); };
    part('close').onclick = () => closeChat(true);
    part('big').onclick = enlarge;
    q('form').onsubmit = e => { e.preventDefault(); ask(input.value.trim()); };

    const stand = () => { hop++; drawn?.walk?.(false); };
    async function welcome(fresh = false) {
        const mine = ++session;
        appear();
        rest(false);
        const text = document.getElementById('welcome-text'), top = (innerHeight - text.offsetHeight) / 2, s = clamp((top - 24) / BASE_H, 0.35, 1);
        const to = { x: viewW() / 2, y: top - 10, s };
        if (!fresh) { pos = { x: to.x, y: -10, s }; paint(); return jump(to); }
        stand();
        pos = to;
        paint();
        pet.style.opacity = '0';
        await wait(BACKDROP_MS);
        if (mine !== session) return;
        pet.style.opacity = '';
        pet.animate([{ opacity: 0, translate: '0 14px' }, { opacity: 1, translate: '0 0' }], { duration: FADE_MS, easing: 'ease-out' });
    }
    async function enter({ user, saved }) {
        uid = user.uid;
        state = mergeState(saved, readLocal());
        if (!state && isNewAccount(user.metadata)) { state = { on: true, seen: [] }; save(); }
        if (root.hidden) pos = { ...corner(), y: -10 };
        appear();
        const mine = session;
        if (shouldTour(state, 'hub')) {
            for (let i = 0; i < 40 && covered(); i++) await wait(250);
            if (mine !== session || tour) return;
            if (here() === 'hub' && start('hub')) return;
        }
        await toCorner();
        offer();
    }
    function leave() {
        session++;
        pet.style.opacity = '';
        uid = ''; state = null; queued = '';
        finish();
        closeChat();
        abort?.abort(); abort = null;
        turns = []; asked = 0; offered = busy = false; part('send').disabled = false; input.value = ''; log.innerHTML = '';
        rest(false);
        stand();
        root.hidden = true;
    }
    return { welcome, enter, leave, touring: () => !!tour };
}
