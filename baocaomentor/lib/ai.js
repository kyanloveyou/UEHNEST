/*
 * Gọi AI cho trang mentor.
 * Hiện tại (gói Firebase Spark, chưa có Cloud Functions): mỗi mentor dùng Gemini API key CỦA RIÊNG MÌNH,
 * key chỉ nằm trong trình duyệt của người đó (sessionStorage), gửi qua header x-goog-api-key thẳng tới Google.
 * Khi có gói Blaze: thay `gen` bằng hàm gọi Cloud Function (xem mentor-backend/), phần còn lại giữ nguyên.
 */
import { TOOL_DECLARATIONS, safeRunTool } from './finance.js';
import { search } from './retrieval.js';
import { auditNumbers } from './grade.js';
import { expertPrompt, FINAL_LINE, TRANSCRIBE_PROMPT } from './prompts.js';

export class AiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

// Model dự phòng khi model đang chọn quá tải (503) hoặc hết lượt (429): lần lượt thử, model nào trả lời trước thì dùng.
export const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function makeGeminiGen({ getKey, model = 'gemini-3.5-flash-lite', fallbacks = FALLBACK_MODELS, fetchImpl = (...a) => fetch(...a), baseUrl = 'https://generativelanguage.googleapis.com', wait = sleep, onModel }) {
    return async function gen(body, { timeoutMs = 120000 } = {}) {
        const key = String(getKey() || '').trim().replace(/[^\w.-]/g, ''); // giữ dấu chấm của key dạng AQ.…
        if (!key) throw new AiError('Chưa nhập Gemini API key (mục “Cài đặt AI” ở đầu trang).', 401);
        const models = [model, ...fallbacks.filter(m => m !== model)];
        let last = null, busy = 0;
        for (const m of models) {
            const url = `${baseUrl}/v1beta/models/${encodeURIComponent(m)}:generateContent`;
            for (let attempt = 0; attempt < 2; attempt++) {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), timeoutMs);
                let retry = false;
                try {
                    const res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctrl.signal });
                    const text = await res.text();
                    let json = null;
                    try { json = JSON.parse(text); } catch { /* giữ nguyên */ }
                    if (res.ok && json) { onModel?.(m); return json; }
                    const msg = json?.error?.message || `HTTP ${res.status}`;
                    if (res.status === 400 && /API key/i.test(msg) || res.status === 401 || res.status === 403 && /API key|permission denied.*key|leaked/i.test(msg)) throw new AiError('Gemini API key không hợp lệ hoặc đã bị khoá.', res.status);
                    if (res.status === 429 || res.status >= 500) { busy++; retry = true; last = new AiError(`Gemini lỗi (${m}): ${msg}`, res.status); }
                    else { last = new AiError(`Gemini lỗi (${m}): ${msg}`, res.status); break; } // model không dùng được với key này → thử model khác
                } catch (e) {
                    if (e instanceof AiError) throw e;
                    last = e.name === 'AbortError' ? new AiError('Gemini phản hồi quá lâu.', 504) : new AiError('Không kết nối được Gemini: ' + (e.message || 'lỗi mạng'), 502);
                    retry = e.name !== 'AbortError';
                } finally { clearTimeout(timer); }
                if (!retry) break;
                if (attempt === 0) await wait(1500);
            }
        }
        if (busy) throw new AiError('Gemini đang quá tải hoặc hết lượt miễn phí ở tất cả model dự phòng. Đợi 1–2 phút rồi bấm lại.', 503);
        throw last;
    };
}

export function candidateContent(resp) {
    const c = resp?.candidates?.[0];
    if (!c) {
        const why = resp?.promptFeedback?.blockReason;
        throw new AiError(why ? `Gemini chặn yêu cầu (${why})` : 'Gemini không trả về nội dung', 502);
    }
    return { content: c.content || { role: 'model', parts: [] }, finishReason: c.finishReason };
}
export const textOf = content => (content.parts || []).filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('');
export function usageOf(resp) {
    const u = resp?.usageMetadata || {};
    return { input: u.promptTokenCount || 0, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
}

/* AI thường: không tài liệu, không công cụ (để so sánh). */
export async function runGeneral({ gen, question }) {
    const t0 = Date.now();
    const resp = await gen({ contents: [{ role: 'user', parts: [{ text: `${question}\n\n${FINAL_LINE}` }] }], generationConfig: { temperature: 0.2 } });
    return { answer: textOf(candidateContent(resp).content), usage: usageOf(resp), ms: Date.now() - t0 };
}

/*
 * Giải thích chuyên sâu kiểu notebook: tìm đoạn liên quan trong thư viện nguồn đã chọn,
 * gửi kèm prompt chuyên gia (ẩn), cho AI gọi công cụ tính, giữ ngữ cảnh hội thoại.
 * history: [{ q, a }] các lượt trước (chỉ gửi chữ, không gửi lại tài liệu để tiết kiệm token).
 */
export async function runDeep({ gen, question, history = [], index, subjectName, need, maxToolRounds = 8 }) {
    const t0 = Date.now();
    const lastQ = history.length ? history[history.length - 1].q : '';
    let hits = search(index, question, { k: 6 });
    if (!hits.length && lastQ) hits = search(index, `${lastQ}\n${question}`, { k: 6 });
    if (!hits.length) {
        return {
            answer: 'Thư viện nguồn đang chọn chưa có nội dung khớp với câu hỏi này. Hãy thêm tài liệu liên quan (và đánh dấu “Đã kiểm”) hoặc hỏi cụ thể hơn.\n\nĐÁP ÁN CUỐI: Không đủ tài liệu',
            sources: [], toolCalls: [], suspiciousNumbers: [], usage: { input: 0, output: 0 }, ms: Date.now() - t0, refused: true,
        };
    }
    const sources = hits.map((h, i) => ({ tag: `S${i + 1}`, ...h }));
    const docBlock = sources.map(s => `[${s.tag}] ${s.title}${s.source ? ` — ${s.source}` : ''}\n${s.text}`).join('\n\n---\n\n');
    const contents = [];
    for (const h of history.slice(-6)) {
        contents.push({ role: 'user', parts: [{ text: h.q }] });
        contents.push({ role: 'model', parts: [{ text: String(h.a || '').slice(0, 6000) }] });
    }
    contents.push({ role: 'user', parts: [{ text: `TÀI LIỆU:\n\n${docBlock}\n\n=====\nCÂU HỎI: ${question}` }] });
    const toolCalls = [], usage = { input: 0, output: 0 };
    let answer = '', truncated = false;
    for (let round = 0; round <= maxToolRounds; round++) {
        const resp = await gen({
            systemInstruction: { parts: [{ text: expertPrompt(subjectName, need) }] },
            contents,
            tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
            toolConfig: { functionCallingConfig: { mode: round === maxToolRounds ? 'NONE' : 'AUTO' } },
            generationConfig: { temperature: 0.2 },
        });
        const u = usageOf(resp); usage.input += u.input; usage.output += u.output;
        const { content, finishReason } = candidateContent(resp);
        const calls = (content.parts || []).filter(p => p.functionCall);
        if (!calls.length) { answer = textOf(content); truncated = finishReason === 'MAX_TOKENS'; break; }
        contents.push({ role: 'model', parts: content.parts }); // giữ nguyên thoughtSignature theo yêu cầu của Gemini
        contents.push({
            role: 'user', parts: calls.map(p => {
                const { name, args } = p.functionCall;
                const out = safeRunTool(name, args || {});
                toolCalls.push({ name, args: args || {}, ...out });
                return { functionResponse: { name, response: out.ok ? { result: out.result } : { error: out.error } } };
            }),
        });
    }
    const toolValues = [];
    toolCalls.filter(t => t.ok).forEach(t => {
        const r = t.result || {};
        ['value', 'irr', 'years'].forEach(k => { if (Number.isFinite(r[k])) toolValues.push(r[k]); });
        (r.allRoots || []).forEach(v => toolValues.push(v));
        Object.values(t.args || {}).flat().forEach(v => { if (Number.isFinite(Number(v))) toolValues.push(Number(v)); });
    });
    const historyText = history.map(h => `${h.q}\n${h.a}`).join('\n');
    const suspiciousNumbers = auditNumbers(answer, { allowedText: `${question}\n${docBlock}\n${historyText}`, toolValues });
    return {
        answer, truncated, toolCalls, suspiciousNumbers, usage, ms: Date.now() - t0, refused: false,
        sources: sources.map(({ tag, docId, title, source, idx, text, score }) => ({ tag, docId, title, source, idx, score, excerpt: text.slice(0, 900) })),
    };
}

/* Nhờ AI đọc lại file (PDF scan, ảnh, công thức MathType): gửi file + bản code đã dựng làm gợi ý. */
export async function runTranscribe({ gen, mimeType, dataBase64, draft = '' }) {
    const t0 = Date.now();
    const parts = [{ text: TRANSCRIBE_PROMPT + (draft ? '\n\nBản trích bằng code (có thể sai công thức, chỉ để tham khảo chính tả tiếng Việt):\n\n' + draft.slice(0, 30000) : '') }, { inlineData: { mimeType, data: dataBase64 } }];
    const resp = await gen({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0 } }, { timeoutMs: 180000 });
    const { content, finishReason } = candidateContent(resp);
    let text = textOf(content).trim();
    const fence = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i.exec(text);
    if (fence) text = fence[1];
    return { markdown: text, truncated: finishReason === 'MAX_TOKENS', usage: usageOf(resp), ms: Date.now() - t0 };
}
