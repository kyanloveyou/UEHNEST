(function (root) {
    'use strict';

    const W = 32, H0 = 34, H = H0;
    const PAL = {
        K: '#1b1a22',
        T: '#005f69', Td: '#00474f', Tl: '#13818a',
        C: '#fbf3e4', Cd: '#efdcbc',
        O: '#f26f21', Od: '#c9561a',
        Y: '#f5b324',
        N: '#2a2933', Nl: '#45434f',
        Wt: '#ffffff', P: '#1b1a22',
        F: '#f7d6a0', Fd: '#e2b574',
        Pk: '#f59a7a',
    };

    const grid = (w = W, h = H) => Array.from({ length: h }, () => new Array(w).fill(null));
    function ellipse(g, cx, cy, rx, ry, c) {
        for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++) {
            const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
            if (dx * dx + dy * dy <= 1) g[y][x] = c;
        }
    }
    function rect(g, x0, y0, x1, y1, c) {
        for (let y = Math.max(0, y0); y <= Math.min(g.length - 1, y1); y++)
            for (let x = Math.max(0, x0); x <= Math.min(g[0].length - 1, x1); x++) g[y][x] = c;
    }
    const px = (g, x, y, c) => { if (g[y] && x >= 0 && x < g[0].length) g[y][x] = c; };
    function tri(g, pts, c) {
        const [a, b, d] = pts;
        const minX = Math.floor(Math.min(a[0], b[0], d[0])), maxX = Math.ceil(Math.max(a[0], b[0], d[0]));
        const minY = Math.floor(Math.min(a[1], b[1], d[1])), maxY = Math.ceil(Math.max(a[1], b[1], d[1]));
        const s = (p, q, r) => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1]);
        for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
            const p = [x + 0.5, y + 0.5], d1 = s(p, a, b), d2 = s(p, b, d), d3 = s(p, d, a);
            if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) px(g, x, y, c);
        }
    }
    function outline(g, c = PAL.K) {
        const add = [];
        for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++) {
            if (g[y][x]) continue;
            if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => g[y + dy] && g[y + dy][x + dx] && g[y + dy][x + dx] !== c)) add.push([x, y]);
        }
        add.forEach(([x, y]) => { g[y][x] = c; });
        return g;
    }
    const mirror = g => g.map(r => r.slice().reverse());
    function mortarboard(g) {
        rect(g, 10, 8, 21, 10, PAL.N);
        rect(g, 9, 5, 22, 5, PAL.Nl);
        rect(g, 6, 6, 25, 6, PAL.N);
        rect(g, 8, 7, 23, 7, PAL.N);
        px(g, 16, 5, PAL.Y);
        for (let x = 17; x <= 24; x++) px(g, x, 6, PAL.Y);
        for (let y = 7; y <= 11; y++) px(g, 24, y, PAL.Y);
        rect(g, 23, 12, 25, 13, PAL.Y);
    }

    function makeCu() {
        const base = grid();
        ellipse(base, 16, 21, 11, 10.6, PAL.Td);
        ellipse(base, 15.4, 20.4, 10.3, 10, PAL.T);
        ellipse(base, 11, 14.5, 3, 1.6, PAL.Tl);
        ellipse(base, 16, 26.2, 6.6, 4.6, PAL.Cd);
        ellipse(base, 16, 25.8, 6, 4.1, PAL.C);
        [[13, 25], [16, 24], [19, 25], [14, 27], [18, 27]].forEach(([x, y]) => px(base, x, y, PAL.Cd));
        rect(base, 11, 31, 13, 32, PAL.O); rect(base, 18, 31, 20, 32, PAL.O);
        mortarboard(base);
        outline(base);
        const face = grid();
        ellipse(face, 12, 18, 4.3, 4.1, PAL.C);
        ellipse(face, 20, 18, 4.3, 4.1, PAL.C);
        ellipse(face, 12, 18, 2.5, 2.5, PAL.Wt);
        ellipse(face, 20, 18, 2.5, 2.5, PAL.Wt);
        rect(face, 15, 21, 16, 21, PAL.O); rect(face, 15, 22, 16, 22, PAL.Od);
        const hand = grid(9, 11);
        ellipse(hand, 4.5, 5.5, 3.7, 4.8, PAL.Td);
        ellipse(hand, 4.1, 5, 3.1, 4.1, PAL.T);
        [[3, 7], [5, 7], [4, 8]].forEach(([x, y]) => px(hand, x, y, PAL.Td));
        outline(hand);
        return {
            name: 'Cú học giả', base, face, hand, lid: PAL.Cd,
            eyes: [{ cx: 12, cy: 18, r: 2.5 }, { cx: 20, cy: 18, r: 2.5 }],
            poses: { rest: [[4.6, 22.5], [27.4, 22.5]], cover: [[11.6, 18], [20.4, 18]], peek: [[10.2, 21.6], [21.8, 21.6]] },
        };
    }
    function makeMeo() {
        const base = grid();
        tri(base, [[6, 17], [8, 7], [14, 12]], PAL.Fd);
        tri(base, [[26, 17], [24, 7], [18, 12]], PAL.Fd);
        tri(base, [[8, 14], [9, 10], [12, 12.5]], PAL.Pk);
        tri(base, [[24, 14], [23, 10], [20, 12.5]], PAL.Pk);
        ellipse(base, 16, 21.5, 11, 10.2, PAL.Fd);
        ellipse(base, 15.5, 21, 10.4, 9.7, PAL.F);
        [[14, 12], [16, 12], [18, 12], [15, 13], [17, 13]].forEach(([x, y]) => px(base, x, y, PAL.O));
        rect(base, 7, 27, 24, 28, PAL.T); rect(base, 8, 29, 11, 31, PAL.T); rect(base, 8, 29, 11, 29, PAL.Tl);
        rect(base, 12, 30, 14, 31, PAL.F); rect(base, 18, 30, 20, 31, PAL.F);
        mortarboard(base);
        outline(base);
        const face = grid();
        ellipse(face, 11.5, 19, 2.6, 2.7, PAL.Wt);
        ellipse(face, 20.5, 19, 2.6, 2.7, PAL.Wt);
        ellipse(face, 16, 24, 3.6, 2.2, PAL.C);
        rect(face, 15, 22, 16, 22, PAL.Pk);
        px(face, 14, 24, PAL.Fd); px(face, 17, 24, PAL.Fd);
        [[5, 21], [6, 22], [26, 21], [25, 22]].forEach(([x, y]) => px(face, x, y, PAL.Fd));
        const hand = grid(8, 9);
        ellipse(hand, 4, 4.5, 3.4, 3.9, PAL.Fd);
        ellipse(hand, 3.8, 4.2, 2.9, 3.3, PAL.F);
        [[3, 2], [5, 2]].forEach(([x, y]) => px(hand, x, y, PAL.Fd));
        outline(hand);
        return {
            name: 'Mèo sinh viên', base, face, hand, lid: PAL.F,
            eyes: [{ cx: 11.5, cy: 19, r: 2.6 }, { cx: 20.5, cy: 19, r: 2.6 }],
            poses: { rest: [[5, 25], [27, 25]], cover: [[11.4, 19], [20.6, 19]], peek: [[10, 22.4], [22, 22.4]] },
        };
    }
    function makeSach() {
        const base = grid();
        rect(base, 7, 11, 25, 30, PAL.Td);
        rect(base, 7, 11, 24, 29, PAL.T);
        rect(base, 24, 12, 26, 30, PAL.C);
        for (let y = 13; y <= 29; y += 2) rect(base, 25, y, 26, y, PAL.Cd);
        rect(base, 7, 11, 8, 30, PAL.Tl);
        rect(base, 10, 25, 22, 26, PAL.O);
        rect(base, 12, 27, 20, 27, PAL.Y);
        rect(base, 20, 30, 21, 33, PAL.O); px(base, 20, 33, null); px(base, 21, 33, PAL.Od);
        rect(base, 11, 31, 13, 32, PAL.N); rect(base, 18, 31, 19, 32, PAL.N);
        mortarboard(base);
        outline(base);
        const face = grid();
        ellipse(face, 12, 18, 2.6, 2.6, PAL.Wt);
        ellipse(face, 20, 18, 2.6, 2.6, PAL.Wt);
        rect(face, 14, 22, 17, 22, PAL.K); px(face, 13, 21, PAL.K); px(face, 18, 21, PAL.K);
        px(face, 9, 21, PAL.O); px(face, 22, 21, PAL.O);
        const hand = grid(8, 8);
        ellipse(hand, 4, 4, 3.4, 3.4, PAL.C);
        ellipse(hand, 3.7, 3.7, 2.7, 2.7, PAL.Wt);
        outline(hand);
        return {
            name: 'Sách học liệu', base, face, hand, lid: PAL.T,
            eyes: [{ cx: 12, cy: 18, r: 2.6 }, { cx: 20, cy: 18, r: 2.6 }],
            poses: { rest: [[3.8, 23], [28.2, 23]], cover: [[11.8, 18], [20.2, 18]], peek: [[10.2, 21.4], [21.8, 21.4]] },
        };
    }

    const HOCBA = [
        '...aaaaaaaaaa...',
        '..aaaaaaaaaaaa..',
        '..aabbbbbbbbaa..',
        '..aabbbbbbbbaa..',
        '..aabbbbbbbbaa..',
        '..aacccdddccaa..',
        '..aacccdcdccaa..',
        '.aaacccdddccaaa.',
        '.aabbbbbbbbbbaa.',
        '.aaaefafggaeaaa.',
        '..aahiiiggihaa..',
        '.aaahhiiiihhaaa.',
        'aaabbhhhhhhbbaaa',
        'aaiibbhhhhbbiiaa',
        'aaiiaccccccaiiaa',
        'aaaaabbaabbaaaaa',
    ];
    const LEG_ROWS = 4, LEG_W = 6, LEG_SWING = 3.2;
    function makeHocBa(legs = false) {
        const SKIN = '#f9cf8c', SKINd = '#e8b06a';
        const MAP = { a: PAL.Td, b: PAL.Tl, c: PAL.T, d: PAL.C, e: SKINd, f: SKIN, g: PAL.O, h: PAL.Y, i: SKIN };
        const OY = 4, HH = 38, base = grid(W, HH), face = grid(W, HH);
        const put2 = (tx, y, c) => { for (let dx = 0; dx < 2; dx++) { px(base, tx * 2 + dx, y, c); px(base, tx * 2 + dx, y + 1, c); } };
        HOCBA.forEach((row, ty) => [...row].forEach((ch, tx) => {
            if (ch === '.' || ty === 9) return;
            put2(tx, ty * 2 + OY + (ty > 9 ? 2 : 0), MAP[ch]);
        }));
        const FY = 9 * 2 + OY;
        rect(base, 2, FY, 29, FY + 3, PAL.Td);
        rect(base, 7, FY, 24, FY + 3, SKIN);
        rect(base, 7, FY, 8, FY + 3, SKINd); rect(base, 23, FY, 24, FY + 3, SKINd);
        rect(face, 10, FY, 12, FY + 2, PAL.Wt); rect(face, 19, FY, 21, FY + 2, PAL.Wt);
        rect(face, 15, FY + 2, 16, FY + 3, PAL.O);
        px(face, 9, FY + 3, '#f59a7a'); px(face, 22, FY + 3, '#f59a7a');
        rect(base, 9, 1, 22, 1, PAL.Nl); rect(base, 6, 2, 25, 2, PAL.N); rect(base, 8, 3, 23, 3, PAL.N);
        px(base, 16, 1, PAL.Y); for (let x = 17; x <= 24; x++) px(base, x, 2, PAL.Y); for (let y = 3; y <= 6; y++) px(base, 24, y, PAL.Y);
        rect(base, 23, 7, 25, 8, PAL.Y);
        if (legs) {
            base.push(new Array(W).fill(null));
            [[0, 3], [28, 31]].forEach(([a, b]) => rect(base, a, HH - 3, b, HH - 1, null));
        }
        outline(base);
        const HAND_EDGE = '#5a3320', LIGHT = '#fde7bf';
        function handFrom(mask, ox = 1, oy = 1) {
            const g = grid(mask[0].length + 2, mask.length + 2);
            mask.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') g[y + oy][x + ox] = ch === 'l' ? LIGHT : ch === 'd' ? SKINd : SKIN; }));
            for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++)
                if (g[y][x] === SKIN && (!g[y + 1] || !g[y + 1][x] || !g[y][x + 1])) g[y][x] = SKINd;
            return outline(g, HAND_EDGE);
        }
        const hand = handFrom([
            '.ssssss.',
            'slsdsdss',
            'slsdsdss',
            'ssssssss',
            'ssssssss',
            'ssssssss',
            '.ssssss.',
        ]);
        const handV = handFrom([
            '........sss.',
            '.......sssss',
            'sssssssssssss'.slice(0, 12),
            'slllssssssss',
            '.sssssssssss',
            '........ssss',
            '........ssss',
            '........ssss',
            '........ssss',
            '.sssssssssss',
            'sllsssssssss',
            '.ssssssssss.',
            '...ssssssss.',
        ]);
        const ey = FY + 1.5;
        return {
            name: 'Học bá mũ xanh', h: legs ? HH + LEG_ROWS : HH, bodyH: HH, legs, base, face, hand, handV, lid: SKIN,
            eyes: [{ cx: 11.5, cy: ey, r: 1.5, sq: true }, { cx: 20.5, cy: ey, r: 1.5, sq: true }],
            pupilMax: [0.7, 0.6],
            poses: { rest: [[3.8, 32.5], [28.2, 32.5]], cover: [[11.5, ey + 0.2], [20.5, ey + 0.2]], peek: [[11.5, ey + 0.2], [21, FY + 1.5]] },
        };
    }
    const VARIANTS = { hocba: makeHocBa, cu: makeCu, meo: makeMeo, sach: makeSach };

    function bake(g, U) {
        const c = document.createElement('canvas');
        c.width = g[0].length * U; c.height = g.length * U;
        const x = c.getContext('2d');
        g.forEach((row, y) => row.forEach((col, i) => { if (col) { x.fillStyle = col; x.fillRect(i * U, y * U, U, U); } }));
        return c;
    }
    function eyeCells(e) {
        const cells = [];
        for (let y = Math.floor(e.cy - e.ry - 1); y <= Math.ceil(e.cy + e.ry); y++)
            for (let x = Math.floor(e.cx - e.rx - 1); x <= Math.ceil(e.cx + e.rx); x++) {
                const dx = (x + 0.5 - e.cx) / e.rx, dy = (y + 0.5 - e.cy) / e.ry;
                if (e.sq ? Math.abs(dx) <= 1 && Math.abs(dy) <= 1 : dx * dx + dy * dy <= 1) cells.push([x, y]);
            }
        return cells;
    }

    function mount(canvas, opt = {}) {
        if (!canvas || !canvas.getContext) return null;
        const spec = (Object.hasOwn(VARIANTS, opt.variant) ? VARIANTS[opt.variant] : makeHocBa)(opt.legs === true);
        const H = spec.h || H0;
        const size = opt.size || 160;
        const reduce = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
        const ctx = canvas.getContext('2d');
        let U = 1, art = null;
        function layout() {
            const dpr = root.devicePixelRatio || 1;
            const nu = Math.max(1, Math.round((size / W) * dpr));
            if (nu === U && art) return;
            U = nu;
            canvas.width = W * U; canvas.height = H * U;
            canvas.style.width = (W * U / dpr) + 'px'; canvas.style.height = (H * U / dpr) + 'px';
            ctx.imageSmoothingEnabled = false;
            art = { base: bake(spec.base, U), face: bake(spec.face, U), hl: bake(spec.hand, U), hr: bake(mirror(spec.hand), U), hv: spec.handV ? bake(spec.handV, U) : null };
        }
        layout();
        canvas.setAttribute('aria-hidden', 'true');
        canvas.dataset.mascot = opt.variant || 'hocba';

        const eyes = spec.eyes.map(e0 => { const e = { ...e0, rx: e0.rx || e0.r, ry: e0.ry || e0.r }; e.cells = eyeCells(e); return e; });
        const [pmx, pmy] = spec.pupilMax || [1.25, 1.15];
        const handW = spec.hand[0].length, handH = spec.hand.length;
        const track = (opt.track || []).filter(Boolean), pass = opt.password || null, toggle = opt.toggle || null;

        const st = {
            mode: 'idle', look: [0, 0], lookT: [0, 0],
            hands: spec.poses.rest.map(p => ({ x: p[0], y: p[1], vx: 0, vy: 0 })),
            blink: 0, nextBlink: performance.now() + 1800, blinkStart: 0,
            mouse: null, typingUntil: 0, caret: null, glanceAt: 0, glance: [0, 0],
            t0: performance.now(), last: performance.now(),
            walking: false, dir: 1, stride: 0, gait: 0, tapAt: performance.now() + 2500, tapFoot: 0,
        };

        function computeMode() {
            const a = document.activeElement;
            if (pass && (a === pass || (toggle && a === toggle))) return pass.type === 'text' ? 'peek' : 'cover';
            if (track.includes(a)) return 'track';
            return 'idle';
        }
        function caretPoint(el) {
            try {
                const cs = getComputedStyle(el), r = el.getBoundingClientRect();
                const m = caretPoint.ctx || (caretPoint.ctx = document.createElement('canvas').getContext('2d'));
                m.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
                const val = el.type === 'password' ? '•'.repeat(el.value.length) : el.value;
                const w = m.measureText(val.slice(0, el.selectionStart ?? val.length)).width;
                const x = r.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth) + w - el.scrollLeft;
                return [Math.min(x, r.right - 8), r.top + r.height / 2];
            } catch { return null; }
        }
        const onMove = e => { st.mouse = [e.clientX, e.clientY]; };
        const onType = e => { st.typingUntil = performance.now() + 1400; st.caret = caretPoint(e.target); };
        const onClick = e => { st.caret = caretPoint(e.target); };
        const onToggleDown = e => { e.preventDefault(); };
        root.addEventListener('pointermove', onMove, { passive: true });
        [...track, pass].filter(Boolean).forEach(el => { el.addEventListener('input', onType); el.addEventListener('keyup', onType); el.addEventListener('click', onClick); });
        if (toggle) toggle.addEventListener('mousedown', onToggleDown);

        function eyeScreenCenter() {
            const r = canvas.getBoundingClientRect();
            const ex = (eyes[0].cx + eyes[1].cx) / 2 / W, ey = eyes[0].cy / H;
            return [r.left + r.width * ex, r.top + r.height * ey];
        }
        function lookAt(p) {
            if (!p) return [0, 0];
            const [cx, cy] = eyeScreenCenter();
            let dx = (p[0] - cx) / 220, dy = (p[1] - cy) / 180;
            const m = Math.hypot(dx, dy);
            if (m > 1) { dx /= m; dy /= m; }
            return [dx, dy];
        }

        function step(now) {
            const dt = Math.min(0.05, (now - st.last) / 1000); st.last = now;
            st.mode = computeMode();
            if (st.mode === 'track') {
                st.lookT = now < st.typingUntil && st.caret ? lookAt(st.caret) : lookAt(st.mouse);
            } else if (st.mode === 'peek') {
                const p = now < st.typingUntil && st.caret ? st.caret : (pass ? caretPoint(pass) : null);
                const l = lookAt(p); st.lookT = spec.handV ? [Math.max(-0.2, Math.min(0.2, l[0])), 0.6] : [l[0] * 0.8, Math.max(0.55, l[1])];
            } else if (st.mode === 'cover') {
                st.lookT = [0, 0];
            } else {
                if (now > st.glanceAt) {
                    st.glance = Math.random() < 0.45 ? [0, 0] : [(Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.5];
                    st.glanceAt = now + 1600 + Math.random() * 2600;
                }
                st.lookT = st.glance;
            }
            const k = 1 - Math.exp(-dt * 13);
            st.look[0] += (st.lookT[0] - st.look[0]) * k;
            st.look[1] += (st.lookT[1] - st.look[1]) * k;
            const pose = spec.poses[st.mode === 'cover' ? 'cover' : st.mode === 'peek' ? 'peek' : 'rest'];
            st.hands.forEach((h, i) => {
                const [tx, ty] = pose[i];
                const K = 210, D = 2 * Math.sqrt(K) * (reduce ? 1 : 0.72);
                h.vx += ((tx - h.x) * K - h.vx * D) * dt; h.vy += ((ty - h.y) * K - h.vy * D) * dt;
                h.x += h.vx * dt; h.y += h.vy * dt;
            });
            if (st.mode !== 'cover' && now > st.nextBlink && !st.blinkStart) st.blinkStart = now;
            if (st.blinkStart) {
                const p = (now - st.blinkStart) / 170;
                st.blink = p < 0.5 ? p * 2 : Math.max(0, 2 - p * 2);
                if (p >= 1) { st.blinkStart = 0; st.blink = 0; st.nextBlink = now + 2200 + Math.random() * 3800; }
            }
        }

        function walkStep(now, dt) {
            st.gait += ((st.walking ? 1 : 0) - st.gait) * (1 - Math.exp(-dt * 16));
            if (st.gait < 0.02) st.gait = 0;
            st.stride = st.gait ? st.stride + dt * (reduce ? 9 : 14) : 0;
            if (now > st.tapAt + 900) { st.tapAt = now + 2600 + Math.random() * 4200; st.tapFoot = Math.random() < 0.5 ? 0 : 1; }
        }
        function legSwing(i, now) {
            if (st.gait) return Math.sin(st.stride + i * Math.PI) * LEG_SWING * st.gait * st.dir;
            return i === st.tapFoot && now > st.tapAt ? Math.sin((now - st.tapAt) / 900 * Math.PI) * (i ? 2 : -2) : 0;
        }
        function drawLegs(now, R, bob) {
            const hip = spec.bodyH - 2, rows = H - 1 - hip;
            [0, 1].forEach(i => {
                const swing = legSwing(i, now), x = (i ? 16 : 10) + (i ? -2 : 2) * st.gait, far = st.gait > 0.3 && i === 0;
                const at = r => R(x + swing * r / rows), top = r => R(hip + r) + (r < 2 ? bob : 0);
                ctx.fillStyle = PAL.K;
                for (let r = 0; r <= rows; r++) ctx.fillRect(at(Math.min(r, rows - 1)) - U, top(r), (LEG_W + 2) * U, U * (r < 2 ? 4 : r === rows ? 1 : 2));
                for (let r = 0; r < rows; r++) {
                    ctx.fillStyle = r === rows - 1 ? PAL.Td : far ? PAL.T : PAL.Tl;
                    ctx.fillRect(at(r), top(r), LEG_W * U, U * (r < 2 ? 4 : r === rows - 1 ? 1 : 2));
                }
            });
        }

        function draw(now) {
            const t = (now - st.t0) / 1000;
            const rise = Math.abs(Math.sin(st.stride)) * 1.2 * st.gait;
            const bob = Math.round((Math.sin(t * (reduce ? 1.4 : 2.1)) * 0.45 * (1 - st.gait) - rise) * U);
            const R = v => Math.round(v * U);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            if (spec.legs) drawLegs(now, R, bob);
            ctx.drawImage(art.base, 0, bob);
            const fx = st.look[0] * 0.9, fy = st.look[1] * 0.7;
            ctx.drawImage(art.face, R(fx), R(fy) + bob);
            eyes.forEach(e => {
                ctx.save();
                ctx.beginPath();
                e.cells.forEach(([x, y]) => ctx.rect(R(x + fx), R(y + fy) + bob, U, U));
                ctx.clip();
                const px0 = e.cx - 1 + st.look[0] * pmx + fx, py0 = e.cy - 1 + st.look[1] * pmy + fy;
                ctx.fillStyle = spec.pupil || PAL.P; ctx.fillRect(R(px0), R(py0) + bob, 2 * U, 2 * U);
                if (!spec.glow) { ctx.fillStyle = PAL.Wt; ctx.fillRect(R(px0), R(py0) + bob, Math.ceil(U * 0.75), Math.ceil(U * 0.75)); }
                if (st.blink > 0.02) {
                    const top = e.cy - e.ry - 0.5 + fy, hgt = (e.ry * 2 + 1) * st.blink;
                    ctx.fillStyle = spec.lid; ctx.fillRect(R(e.cx - e.rx - 1 + fx), R(top) + bob, R(e.rx * 2 + 2), Math.max(1, R(hgt)));
                }
                ctx.restore();
            });
            const swing = Math.sin(st.stride) * 1.8 * st.gait, [L, Rt] = st.hands.map((h, i) => ({ x: h.x, y: h.y + (i ? -swing : swing) }));
            ctx.drawImage(art.hl, R(L.x - handW / 2), R(L.y - handH / 2) + bob);
            const pk = spec.poses.peek[1];
            if (art.hv && st.mode === 'peek' && Math.hypot(Rt.x - pk[0], Rt.y - pk[1]) < 1.6) {
                const vw = spec.handV[0].length, vh = spec.handV.length;
                ctx.drawImage(art.hv, R(Rt.x - vw / 2), R(Rt.y - vh / 2) + bob);
            } else ctx.drawImage(art.hr, R(Rt.x - handW / 2), R(Rt.y - handH / 2) + bob);
        }

        let raf = 0, timer = 0, alive = true;
        function frame(now) {
            raf = 0;
            if (!alive) return;
            if (document.hidden || !canvas.isConnected || canvas.offsetParent === null) { st.last = now; timer = setTimeout(() => { timer = 0; raf = requestAnimationFrame(frame); }, 400); return; }
            layout();
            const dt = Math.min(0.05, (now - st.last) / 1000);
            step(now); walkStep(now, dt); draw(now);
            raf = requestAnimationFrame(frame);
        }
        raf = requestAnimationFrame(frame);

        return {
            name: spec.name,
            poses: spec.poses,
            height: H / W * size,
            walk(on, dir = st.dir) { st.walking = !!on; st.dir = dir < 0 ? -1 : 1; },
            get state() { return { mode: st.mode, look: st.look.slice(), hands: st.hands.map(h => [h.x, h.y]), blink: st.blink, gait: st.gait }; },
            destroy() {
                alive = false; if (raf) cancelAnimationFrame(raf); if (timer) clearTimeout(timer);
                root.removeEventListener('pointermove', onMove);
                [...track, pass].filter(Boolean).forEach(el => { el.removeEventListener('input', onType); el.removeEventListener('keyup', onType); el.removeEventListener('click', onClick); });
                if (toggle) toggle.removeEventListener('mousedown', onToggleDown);
            },
        };
    }

    root.UehMascot = { mount, variants: Object.keys(VARIANTS) };
})(window);
