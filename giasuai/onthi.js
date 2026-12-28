/*
 * Lõi "Vá lỗ hổng": chẩn đoán → gói ôn mỗi ngày → vá câu sai → đo lại. Thuần logic, không đụng giao diện.
 * Tiến độ một môn (plan):
 *   { v, subject, exam:'YYYY-MM-DD'|'', minutes, createdAt, upd, diag, tests:[], pack, q:{ id: mục } }
 * Mục của một câu: { l: ngày làm gần nhất, ok: 0|1, w: ngày sai (đang hở), r: ngày đúng lại trong chính ngày sai,
 *                    f: ngày vá xong, due: ngày nên gặp lại, at: mốc thời gian để gộp hai máy }
 * Luật vá: câu sai chỉ được tính "đã vá" khi làm đúng ở một ngày SAU ngày sai.
 */
const pad = n => String(n).padStart(2, '0');
export const dayOf = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const utc = s => { const [y, m, d] = String(s).split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const dayGap = (from, to) => Math.round((utc(to) - utc(from)) / 864e5);
export const addDays = (s, n) => new Date(utc(s) + n * 864e5).toISOString().slice(0, 10);
export const validDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(utc(s)) && addDays(s, 0) === s;
export const dayVN = s => s.split('-').reverse().slice(0, 2).join('/');

/* ---------- ngân hàng câu hỏi ---------- */
const plain = s => String(s ?? '').trim();
const noWhy = s => { const t = plain(s); return /^Không có giải thích/i.test(t) ? '' : t; };
/* Mã câu tính từ toàn bộ nội dung (câu hỏi + phương án), nên đổi thứ tự câu hay chương không làm mất tiến độ. */
function hash(s) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
export const MAX_FILL = 40;
export function readQuestion(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const text = plain(raw.question).replace(/^Câu\s+\d+\s*[:.-]\s*/i, '');
    if (!text) return null;
    const opts = Array.isArray(raw.options) ? raw.options : [];
    if (opts.length >= 2) {
        let correct = Number.isInteger(raw.correctIndex) ? raw.correctIndex : -1;
        const options = opts.map((o, i) => { if (o && typeof o === 'object' && o.isCorrect) correct = i; return plain(o && typeof o === 'object' ? o.text : o).replace(/^[A-F]\.\s*/i, ''); });
        if (!options[correct]) return null; // không rõ đáp án thì không dùng để chấm
        const why = opts.map((o, i) => noWhy(Array.isArray(raw.rationales) ? raw.rationales[i] : o?.rationale));
        if (!why[correct]) why[correct] = noWhy(raw.rationale || raw.explanation);
        return { id: hash(text + '\n' + options.join('\n')), kind: 'mcq', text, options, correct, why };
    }
    const answer = plain(raw.exactAnswer ?? raw.answer);
    if (!answer || answer.length > MAX_FILL) return null; // tự luận dài: máy không chấm chắc được
    return { id: hash(text + '\n' + answer), kind: 'fill', text, answer, why: [noWhy(raw.rationale || raw.explanation)] };
}
export const answerOf = q => q.kind === 'mcq' ? q.options[q.correct] : q.answer;
export const whyOf = q => q.kind === 'mcq' ? q.why[q.correct] : q.why[0];

export function buildBank(subjectData) {
    const q = new Map(); let skipped = 0;
    const chapters = (Array.isArray(subjectData?.chapters) ? subjectData.chapters : []).map((c, i) => {
        const ids = [];
        for (const raw of Array.isArray(c?.questions) ? c.questions : []) {
            const item = readQuestion(raw);
            if (!item) { skipped++; continue; }
            if (q.has(item.id)) continue; // câu trùng giữa các chương chỉ tính một lần
            q.set(item.id, { ...item, ch: i }); ids.push(item.id);
        }
        return { i, name: plain(c?.name) || `Chương ${i + 1}`, ids };
    });
    return { chapters, q, skipped };
}
export function scopeBank(bank, name) {
    const only = name && bank.chapters.find(c => c.name === name && c.ids.length);
    if (!only) return bank;
    return { ...bank, chapters: bank.chapters.map(c => c === only ? c : { ...c, ids: [] }), q: new Map(only.ids.map(id => [id, bank.q.get(id)])) };
}

/* Số ghi kiểu Việt lẫn kiểu Anh: "1.234,5" = "1,234.5" = "1234.5". Trả về mọi cách đọc hợp lý. */
function readings(s) {
    const m = /^([-+−]?)\s*([\d.,\s]*\d)\s*(.*)$/.exec(plain(s));
    if (!m) return null;
    const n = m[2].replace(/\s/g, ''), sign = /[-−]/.test(m[1]) ? -1 : 1, out = new Set();
    const add = t => { if (/^\d+(\.\d+)?$/.test(t)) out.add(sign * Number(t)); };
    add(n.replace(/,/g, '.')); // dấu phẩy hoặc chấm là dấu thập phân
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(n)) add(n.replace(/\./g, '').replace(',', '.'));
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) add(n.replace(/,/g, ''));
    return out.size ? { nums: [...out], unit: m[3].toLowerCase().replace(/[\s.]/g, '') } : null;
}
export function sameAnswer(user, exact) {
    const norm = s => plain(s).toLowerCase().normalize('NFC').replace(/\s+/g, ' ').replace(/[.;]$/, '');
    if (!norm(user)) return false;
    if (norm(user) === norm(exact)) return true;
    const a = readings(user), b = readings(exact);
    if (!a || !b || (a.unit && a.unit !== b.unit)) return false; // bỏ ghi đơn vị thì được, ghi sai đơn vị thì không
    return a.nums.some(x => b.nums.some(y => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(y))));
}

/* ---------- tiến độ ---------- */
export const newPlan = (subject, now = Date.now()) => ({ v: 1, subject, exam: '', minutes: 20, createdAt: now, upd: now, diag: null, tests: [], pack: null, q: {} });

/* Độ chắc người học tự chọn trước khi xem đáp án. */
export const SURE = 2, UNSURE = 1, GUESS = 0;
/*
 * Một câu trong tiến độ: l ngày làm gần nhất, ok đúng hay sai, w ngày sai đang chờ vá, f ngày đã vá, due ngày nên hỏi lại,
 * c độ chắc, t từng "chắc mà sai", x đáp án sai đã chọn, g ngày đã giảng lại.
 * Đúng nhờ đoán thì không tính là đã vá; đúng mà chưa chắc thì mai hỏi lại.
 */
export function record(plan, id, ok, day, now = Date.now(), { sure, chosen } = {}) {
    const p = { ...(plan.q[id] || {}) }, firm = sure === undefined || sure === SURE;
    if (sure !== undefined) p.c = sure;
    if (ok) {
        if (p.w && day > p.w && sure !== GUESS) { delete p.w; delete p.r; delete p.x; p.f = day; p.due = addDays(day, firm ? 3 : 1); }
        else if (p.w) p.r = day;
        else p.due = addDays(day, firm ? (p.f ? 7 : 5) : 1);
    } else {
        p.w = day; delete p.f; delete p.r; delete p.due; delete p.x;
        if (sure === SURE) p.t = 1;
        if (typeof chosen === 'number') p.x = chosen; else if (chosen) p.x = String(chosen).slice(0, MAX_FILL);
    }
    delete p.old;
    p.l = day; p.ok = ok ? 1 : 0; p.at = now;
    plan.q[id] = p; plan.upd = now;
    return p;
}

export function markTaught(plan, id, day, now = Date.now()) {
    const p = plan.q[id]; if (!p) return;
    plan.q[id] = { ...p, g: day, at: now }; plan.upd = now;
}
/* Bản đồ bốn ô: trap điểm mù (chắc mà sai), gap chưa nắm (sai khi chưa chắc), lucky chưa vững (đúng mà chưa chắc), solid đã nắm (chắc và đúng). */
export const quadrant = p => !p ? '' : p.w ? (p.t ? 'trap' : 'gap') : !p.ok || p.c === undefined ? '' : p.c === SURE ? 'solid' : 'lucky';
export function quadrants(plan, bank) {
    const out = { trap: [], gap: [], lucky: [], solid: [] };
    for (const [id, p] of Object.entries(plan.q)) { const k = bank.q.has(id) && quadrant(p); if (k) out[k].push(id); }
    for (const k in out) out[k].sort((a, b) => (plan.q[b].at || 0) - (plan.q[a].at || 0));
    return out;
}
/* Đáp án sai người học đã chọn, dạng chữ. Trống nếu không rõ hoặc câu đã bị sửa đáp án sau đó. */
export function wrongPick(q, x) {
    if (q.kind === 'mcq') return Number.isInteger(x) && x !== q.correct ? q.options[x] || '' : '';
    return typeof x === 'string' && !sameAnswer(x, q.answer) ? x : '';
}

/* Câu từng sai ở phần luyện tập cũ: đưa vào danh sách cần vá. Chỉ thêm câu chưa có trong tiến độ. */
export function importMistakes(plan, raws, bank, day, now = Date.now()) {
    let n = 0;
    for (const raw of raws || []) {
        const item = readQuestion(raw);
        if (!item || !bank.q.has(item.id) || plan.q[item.id]) continue;
        plan.q[item.id] = { w: day, l: day, ok: 0, at: now, old: 1 }; n++;
    }
    if (n) plan.upd = now;
    return n;
}

/* Gộp bản trên máy và bản trên mạng: câu nào làm sau thì giữ. */
export function mergePlans(a, b) {
    if (!a || !b) return a || b || null;
    const [old, neu] = a.upd <= b.upd ? [a, b] : [b, a];
    const q = { ...old.q };
    for (const [id, p] of Object.entries(neu.q || {})) if (!q[id] || (p.at || 0) >= (q[id].at || 0)) q[id] = p;
    const tests = [...new Map([...(old.tests || []), ...(neu.tests || [])].map(t => [t.at, t])).values()].sort((x, y) => x.at - y.at);
    return { ...old, ...neu, diag: neu.diag || old.diag || null, tests, q };
}

/* Màu của chương. Xanh cần đủ bằng chứng: từ 5 câu (hoặc cả chương nếu ít hơn), đúng từ 80% và không còn câu hở. */
export function chapterStats(plan, bank) {
    return bank.chapters.map(c => {
        let seen = 0, right = 0, open = 0, fixed = 0, guess = 0, trap = 0;
        for (const id of c.ids) {
            const p = plan.q[id]; if (!p) continue;
            seen++; if (p.ok) right++; if (p.ok && p.c === GUESS) guess++; if (p.w && p.t) trap++; if (p.w) open++; if (p.f) fixed++;
        }
        const rate = seen ? (right - guess) / seen : null, /* đoán trúng không tính là vững */ need = Math.min(5, c.ids.length);
        const level = !c.ids.length ? 'none' : !seen ? 'new' : rate < 0.5 ? 'red' : rate >= 0.8 && !open && seen >= need ? 'green' : 'yellow';
        return { i: c.i, name: c.name, total: c.ids.length, seen, right, open, fixed, trap, rate, level };
    });
}
export function summary(plan, bank) {
    let open = 0, fixed = 0, seen = 0, trap = 0, trapFixed = 0;
    for (const [id, p] of Object.entries(plan.q)) { if (!bank.q.has(id)) continue; seen++; if (p.w) open++; if (p.f) fixed++; if (p.t) { trap++; if (p.f) trapFixed++; } }
    return { open, fixed, seen, trap, trapFixed, total: bank.q.size };
}

/* Học gì trước: chương yếu và chương chiếm nhiều câu trong ngân hàng đề được đẩy lên. */
const WEIGHT = { red: 3, new: 2.4, yellow: 1.5, green: 0.3, none: 0 };
export function priorities(plan, bank) {
    const st = chapterStats(plan, bank).filter(c => c.total), avg = bank.q.size / Math.max(1, st.length);
    return st.map(c => ({ ...c, score: WEIGHT[c.level] * Math.min(2, 0.5 + 0.5 * c.total / avg) * (1 + 0.25 * Math.min(4, c.trap)) })).sort((a, b) => b.score - a.score || a.i - b.i);
}

export function shuffle(list, rand = Math.random) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
}
/* Lấy lần lượt mỗi chương một câu để đề ngắn vẫn phủ được nhiều chương. */
function roundRobin(groups, n) {
    const out = [];
    for (let k = 0; out.length < n && groups.some(g => g.length > k); k++) for (const g of groups) if (g.length > k && out.length < n) out.push(g[k]);
    return out;
}
/* Câu chưa gặp trước, rồi tới câu làm lâu nhất. */
const freshFirst = (plan, ids, rand) => shuffle(ids, rand).sort((a, b) => (plan.q[a]?.l || '').localeCompare(plan.q[b]?.l || ''));
export const diagSize = bank => Math.min(bank.q.size, Math.max(10, Math.min(20, bank.chapters.filter(c => c.ids.length).length)));
export const TEST_SIZE = 20;
export function pickExam(plan, bank, n, rand = Math.random) {
    return shuffle(roundRobin(shuffle(bank.chapters.filter(c => c.ids.length), rand).map(c => freshFirst(plan, c.ids, rand)), n), rand);
}

export const packSize = minutes => Math.max(5, Math.round((Number(minutes) || 20) * 0.7)); // ~85 giây một câu, tính cả đọc giải thích
export const daysLeft = (plan, day) => validDay(plan.exam) ? dayGap(day, plan.exam) : null;

export function buildPack(plan, bank, day, rand = Math.random) {
    const n = Math.min(packSize(plan.minutes), bank.q.size), left = daysLeft(plan, day), near = left !== null && left <= 3;
    const prio = priorities(plan, bank), rank = new Map(prio.map((c, k) => [c.i, k]));
    const byRank = (a, b) => rank.get(bank.q.get(a).ch) - rank.get(bank.q.get(b).ch);
    const known = Object.entries(plan.q).filter(([id, p]) => bank.q.has(id) && p.l !== day);
    // Câu sai mới nhập từ phần luyện tập cũ hôm nay cũng được đưa vào gói, để không phải chờ sang ngày mai mới gặp.
    const old = Object.entries(plan.q).filter(([id, p]) => bank.q.has(id) && p.old && p.w === day && p.l === day && !p.r).map(([id]) => id);
    const gaps = [...shuffle(known.filter(([, p]) => p.w).map(([id]) => id), rand).sort((a, b) => (plan.q[b].t || 0) - (plan.q[a].t || 0) || plan.q[a].w.localeCompare(plan.q[b].w) || byRank(a, b)), ...shuffle(old, rand)];
    const shaky = p => p.c !== undefined && p.c !== SURE ? 0 : 1; // đúng mà chưa chắc thì hỏi lại trước
    const revs = known.filter(([, p]) => !p.w && p.due && p.due <= day).sort((a, b) => shaky(a[1]) - shaky(b[1]) || a[1].due.localeCompare(b[1].due)).map(([id]) => id);
    const unseen = prio.map(c => ({ i: c.i, ids: shuffle(bank.chapters[c.i].ids.filter(id => !plan.q[id]), rand) })).filter(c => c.ids.length);
    const picked = new Set(), take = (ids, k) => { for (const id of ids) { if (k <= 0 || picked.size >= n) break; if (!picked.has(id)) { picked.add(id); k--; } } };
    take(gaps, Math.ceil(n * (near ? 0.7 : 0.5)));
    take(revs, Math.floor(n * 0.3));
    const focus = unseen.slice(0, n >= 18 ? 3 : 2);
    take(roundRobin(focus.map(c => c.ids), n), n);
    take(gaps, n); take(revs, n);
    take(roundRobin(unseen.map(c => c.ids), n), n);
    take(known.filter(([, p]) => !p.w).sort((a, b) => a[1].l.localeCompare(b[1].l)).map(([id]) => id), n);
    const ids = shuffle(picked, rand);
    const count = f => ids.filter(f).length;
    return { day, ids, pos: 0, right: 0, retry: [], fixed: 0, gaps: count(id => plan.q[id]?.w), traps: count(id => plan.q[id]?.w && plan.q[id].t), fresh: count(id => !plan.q[id]) };
}
/* Chương đang được học trong gói: nhiều câu nhất trước. */
export function packChapters(pack, bank) {
    const m = new Map();
    for (const id of pack.ids) { const ch = bank.q.get(id)?.ch; if (ch !== undefined) m.set(ch, (m.get(ch) || 0) + 1); }
    return [...m].sort((a, b) => b[1] - a[1]).map(([i, n]) => ({ i, name: bank.chapters[i].name, n }));
}
/* "Đọc nhanh" trước khi làm: đáp án và giải thích có sẵn của chương, tránh các câu sắp hỏi trong gói để không lộ đáp án. */
export function quickRead(pack, bank, n = 3, rand = Math.random) {
    const inPack = new Set(pack.ids);
    const groups = packChapters(pack, bank).slice(0, 3).map(c => shuffle(bank.chapters[c.i].ids.filter(id => !inPack.has(id) && whyOf(bank.q.get(id)).length >= 30), rand));
    return roundRobin(groups.filter(g => g.length), n).map(id => bank.q.get(id));
}
/* Phác thảo các ngày tới. Chỉ để nhìn trước: gói thật được tính lại mỗi ngày theo kết quả mới nhất. */
export function outline(plan, bank, day, max = 7) {
    const left = daysLeft(plan, day);
    if (left === null || left < 0) return [];
    const pr = priorities(plan, bank).filter(c => c.level !== 'green'), out = [];
    for (let k = 0; k <= left && out.length < max; k++) {
        const d = addDays(day, k);
        if (k === left) out.push({ day: d, kind: 'exam' });
        else if (k === left - 1 && left > 1) out.push({ day: d, kind: 'test' });
        else {
            const names = pr.length ? [...new Set([pr[(k * 2) % pr.length], pr[(k * 2 + 1) % pr.length]])].map(c => c.name) : [];
            out.push({ day: d, kind: names.length ? 'study' : 'review', names });
        }
    }
    return out;
}

/* ---------- lưu ---------- */
/*
 * Tiến độ nằm chung nhóm "mistakes" của chính người dùng (document riêng, mã "onthi_<môn>"), vì quyền ghi nhóm này
 * đã mở sẵn trên Firebase: không phải sửa quy tắc. Mất mạng thì bản trên trình duyệt vẫn giữ, lần mở sau tự gộp.
 */
export function createPlanStore({ F, db, appId, uid, storage, onError = () => { } }) {
    const ref = subject => F.doc(db, 'artifacts', appId, 'users', uid, 'mistakes', 'onthi_' + subject);
    const key = subject => `uehnest_onthi_${appId}_${uid}_${subject}`;
    const local = subject => { try { const p = JSON.parse(storage.getItem(key(subject)) || 'null'); return p?.v === 1 && p.q ? p : null; } catch { return null; } };
    const cloud = async r => { const s = await F.getDoc(r), p = s.exists() ? s.data().plan : null; return p?.v === 1 && p.q ? p : null; };
    return {
        async load(subject) {
            let remote = null;
            try { remote = await cloud(ref(subject)); } catch (e) { onError(e); }
            return mergePlans(local(subject), remote);
        },
        async mistakes(subject) {
            try { const s = await F.getDoc(F.doc(db, 'artifacts', appId, 'users', uid, 'mistakes', subject)); return s.exists() ? Object.values(s.data().questions || {}) : []; } catch { return []; }
        },
        save(plan) {
            const data = JSON.parse(JSON.stringify(plan));
            try { storage.setItem(key(plan.subject), JSON.stringify(data)); } catch { /* đầy bộ nhớ: vẫn còn bản trên mạng */ }
            return F.setDoc(ref(plan.subject), { plan: data }).catch(onError);
        },
    };
}
