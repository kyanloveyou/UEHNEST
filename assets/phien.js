(function () {
    const KEY = 'uehnest_phien', LIMIT = 15 * 60000, WARN = 60000, SAVE_EVERY = 5000;
    let memory = 0, onEnd = null, timer = 0, box = null, lastX = -1, lastY = -1;

    function lastSeen() {
        try { return Number(localStorage.getItem(KEY)) || 0; } catch { return memory; }
    }
    function touch() {
        memory = Date.now();
        try { localStorage.setItem(KEY, String(memory)); } catch { }
    }
    function left() {
        const seen = lastSeen(), now = Date.now();
        return !seen || seen > now + WARN ? 0 : LIMIT - (now - seen);
    }
    const expired = () => left() <= 0;

    function show(title, text, button) {
        if (!box) {
            box = document.createElement('dialog');
            box.id = 'phien-dialog';
            box.setAttribute('aria-labelledby', 'phien-title');
            box.style.cssText = 'margin:auto;border:0;border-radius:16px;padding:24px;width:min(380px,calc(100vw - 32px));box-sizing:border-box;background:#fff;color:#0f172a;font-family:inherit;text-align:left;box-shadow:0 20px 50px rgba(0,0,0,.35)';
            box.innerHTML = '<h2 id="phien-title" style="margin:0 0 8px;font-size:19px;font-weight:700;color:#0f172a"></h2><p id="phien-text" style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#334155"></p><button type="button" id="phien-ok" style="width:100%;min-height:46px;border:0;border-radius:12px;background:#005f69;color:#fff;font:inherit;font-size:15px;font-weight:600;cursor:pointer"></button>';
            box.querySelector('button').addEventListener('click', stay);
            box.addEventListener('cancel', stay);
            document.body.append(box);
        }
        const put = (id, value) => { const el = box.querySelector(id); if (el.textContent !== value) el.textContent = value; };
        put('#phien-title', title); put('#phien-text', text); put('#phien-ok', button);
        if (!box.open) box.showModal();
    }
    const hide = () => { if (box?.open) box.close(); };
    const notice = () => show('Bạn đã được đăng xuất', 'Bạn không hoạt động trong 15 phút nên UEHNEST đã đăng xuất để giữ an toàn cho tài khoản.', 'Đã hiểu');

    async function end() {
        const run = onEnd;
        stop();
        try { await run(); } finally { notice(); }
    }
    function check() {
        if (!onEnd) return;
        const ms = left();
        if (ms <= 0) return void end();
        if (ms <= WARN) show('Bạn còn ở đó không?', `UEHNEST sẽ đăng xuất sau ${Math.ceil(ms / 1000)} giây vì bạn không hoạt động.`, 'Tiếp tục học');
        else hide();
    }
    function active() {
        if (!onEnd) return;
        if (expired()) return void end();
        if (box?.open || Date.now() - lastSeen() < SAVE_EVERY) return;
        touch();
    }
    function stay() {
        hide();
        if (!onEnd) return;
        if (expired()) return void end();
        touch();
    }
    function begin(end) {
        onEnd = end;
        clearInterval(timer);
        timer = setInterval(check, 1000);
        check();
    }
    function stop() {
        const running = !!onEnd;
        onEnd = null;
        clearInterval(timer);
        hide();
        return running;
    }

    for (const name of ['pointerdown', 'keydown', 'wheel', 'touchmove', 'input']) addEventListener(name, active, { capture: true, passive: true });
    addEventListener('pointermove', e => {
        if (e.screenX === lastX && e.screenY === lastY) return;
        lastX = e.screenX; lastY = e.screenY;
        active();
    }, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    addEventListener('pageshow', check);

    window.UEHPhien = { begin, stop, touch, expired, notice };
})();
