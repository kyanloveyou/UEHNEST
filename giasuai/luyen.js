import { shuffle, answerOf, whyOf, addDays, SURE, UNSURE, GUESS } from './onthi.js';

const mcqs = bank => [...bank.q.values()].filter(q => q.kind === 'mcq');
const byAge = (plan, ids, rand) => shuffle(ids, rand).sort((a, b) => (plan.q[a]?.l || '').localeCompare(plan.q[b]?.l || ''));

export const HINT_SIZE = 10;
export function hintOrder(q, rand = Math.random) {
    const wrong = q.options.map((o, i) => i).filter(i => i !== q.correct && q.options[i]);
    return shuffle(wrong, rand).sort((a, b) => !!q.why[b] - !!q.why[a]).slice(0, Math.max(0, wrong.length - 1));
}
export function pickHintSet(plan, bank, n = HINT_SIZE, rand = Math.random) {
    const usable = mcqs(bank).filter(q => q.options.filter(Boolean).length >= 3 && q.why.some((w, i) => w && i !== q.correct)).map(q => q.id);
    const rank = id => { const p = plan.q[id]; return p?.w ? 0 : !p ? 1 : p.c !== undefined && p.c !== SURE ? 2 : 3; };
    return byAge(plan, usable, rand).sort((a, b) => rank(a) - rank(b)).slice(0, n);
}
export const sureAfterHints = used => used >= 2 ? GUESS : used ? UNSURE : undefined;
const bare = s => String(s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function leaksAnswer(text, q) {
    const answer = bare(answerOf(q)), said = ` ${bare(text)} `;
    return !answer || said.includes(` ${answer} `) || /(đáp án|chọn|phương án)\s+(đúng\s+)?(là\s+)?[a-f](?![\p{L}\p{N}])/iu.test(String(text || ''));
}

export const CARD_STEPS = [0, 1, 3, 7, 14];
export const CARD_SIZE = 15;
export function dueCards(plan, bank, day, n = CARD_SIZE, rand = Math.random) {
    const cards = plan.cards || {}, usable = [...bank.q.values()].filter(q => whyOf(q).length >= 20).map(q => q.id);
    const due = usable.filter(id => cards[id] && cards[id].due <= day).sort((a, b) => cards[a].due.localeCompare(cards[b].due));
    const fresh = shuffle(usable.filter(id => !cards[id]), rand).sort((a, b) => !!plan.q[b]?.w - !!plan.q[a]?.w);
    return [...due, ...fresh].slice(0, n);
}
export function rateCard(plan, id, rating, day, now = Date.now()) {
    const old = plan.cards?.[id], box = rating === 0 ? 0 : rating === 1 ? Math.max(1, old?.b || 0) : Math.min(CARD_STEPS.length - 1, (old?.b || 0) + 1);
    plan.cards = { ...plan.cards, [id]: { b: box, due: addDays(day, Math.max(1, CARD_STEPS[box])), at: now } };
    plan.upd = now;
    return plan.cards[id];
}

export const REASON_SIZE = 8;
export function reasonTasks(plan, bank, n = REASON_SIZE, rand = Math.random) {
    const out = [];
    const ready = shuffle(mcqs(bank).filter(q => new Set(q.why.filter((w, i) => w && q.options[i]).map(bare)).size >= 3), rand).sort((a, b) => !!plan.q[b.id]?.w - !!plan.q[a.id]?.w);
    for (const q of ready.slice(0, n)) {
        const p = plan.q[q.id], wrong = q.options.map((o, i) => i).filter(i => i !== q.correct && q.options[i] && q.why[i]);
        const pick = p?.w && wrong.includes(p.x) ? p.x : shuffle(wrong, rand)[0], seen = new Set([bare(q.why[pick])]);
        const others = shuffle(q.why.map((w, i) => i).filter(i => i !== pick && q.why[i]), rand).filter(i => !seen.has(bare(q.why[i])) && seen.add(bare(q.why[i]))).slice(0, 2);
        const order = shuffle([pick, ...others], rand);
        out.push({ q, pick, choices: order.map(i => q.why[i]), answer: order.indexOf(pick) });
    }
    return out;
}

export const PACE_SECONDS = 72, PACE_SIZE = 10;
export function paceReport(rows, target = PACE_SECONDS) {
    const total = rows.reduce((s, r) => s + r.sec, 0), right = rows.filter(r => r.ok).length;
    return {
        total, right, average: rows.length ? Math.round(total / rows.length) : 0,
        slow: rows.filter(r => r.ok && r.sec > target), rushed: rows.filter(r => !r.ok && r.sec < target / 3), stuck: rows.filter(r => !r.ok && r.sec > target),
        finish: rows.length ? Math.round(total / rows.length * 50 / 60) : 0,
    };
}
export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function reviewSheet(plan, bank, max = 20) {
    const rank = p => p.w ? (p.t ? 0 : 1) : p.c !== undefined && p.c !== SURE ? 2 : 3;
    return Object.entries(plan.q).filter(([id, p]) => bank.q.has(id) && rank(p) < 3)
        .sort((a, b) => rank(a[1]) - rank(b[1]) || (b[1].at || 0) - (a[1].at || 0)).slice(0, max)
        .map(([id, p]) => ({ q: bank.q.get(id), kind: ['trap', 'gap', 'lucky'][rank(p)], chosen: p.x }));
}

export const MIN_FORECAST = 20;
export function forecast(plan, bank) {
    const rows = Object.entries(plan.q).filter(([id, p]) => bank.q.has(id) && !p.old).map(([, p]) => p), n = rows.length, right = rows.filter(p => p.ok).length;
    const levels = [SURE, UNSURE, GUESS].map(level => { const r = rows.filter(p => p.c === level && !p.h); return { level, n: r.length, right: r.filter(p => p.ok).length }; });
    const base = { n, right, total: bank.q.size, levels, need: Math.min(MIN_FORECAST, bank.q.size) };
    if (n < base.need || !n) return base;
    const z = 1.64, p = right / n, d = 1 + z * z / n, mid = (p + z * z / (2 * n)) / d, half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
    const score = x => Math.round(Math.min(1, Math.max(0, x)) * 20) / 2;
    return { ...base, low: score(mid - half), high: score(mid + half), point: Math.round(p * 100) / 10 };
}
export function sureAdvice(levels) {
    const [sure, unsure] = levels, rate = l => l.n ? l.right / l.n : null;
    if (sure.n < 5) return 'Cần thêm vài câu bạn chọn “Chắc” để so độ tự tin với kết quả.';
    if (rate(sure) < 0.7) return 'Bạn đang tự tin hơn thực lực. Trước khi chọn “Chắc”, thử nói thành lời vì sao ba đáp án kia sai.';
    if (unsure.n >= 5 && rate(unsure) >= 0.8) return 'Bạn biết nhiều hơn mình nghĩ. Khi thi, đừng vội đổi đáp án đầu tiên nếu chưa có lý do rõ.';
    return 'Độ tự tin của bạn khá khớp với kết quả.';
}

export function reportText(subject, chapter, q) {
    return `Báo câu có thể sai trên UEHNEST\nMôn: ${subject}\nChương: ${chapter}\nCâu hỏi: ${q.text}\nĐáp án web đang ghi: ${answerOf(q)}\nTheo mình thì: `;
}
