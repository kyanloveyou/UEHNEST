'use strict';
class LlmError extends Error {
    constructor(message, status, { detail = '', nextModel = false } = {}) { super(message); this.status = status; this.detail = detail; this.nextModel = nextModel; }
}

function publicMessage(status) {
    if (status === 400) return 'Gemini từ chối yêu cầu (nội dung hoặc file không hợp lệ, hoặc key sai)';
    if (status === 401 || status === 403) return 'Key Gemini trên server không dùng được';
    if (status === 404) return 'Model Gemini đang cấu hình không còn dùng được';
    if (status === 429) return 'Gemini đã hết lượt hoặc đang bị giới hạn tốc độ, hãy thử lại sau';
    return 'Gemini đang quá tải hoặc gặp sự cố, hãy thử lại sau';
}

function retryAfterMs(res, json) {
    const h = Number(res.headers?.get?.('retry-after'));
    if (h > 0) return h * 1000;
    const info = json?.error?.details?.find?.(d => typeof d?.retryDelay === 'string');
    return info ? (parseFloat(info.retryDelay) || 0) * 1000 : 0;
}

const MIN_LEFT = 2000;
const MAX_WAIT = 15000;
async function generate({ apiKey, model, baseUrl, body, timeoutMs = 60000, deadline = Infinity, attempts = 3, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), random = Math.random, onTry = () => { } }) {
    const url = `${baseUrl.replace(/\/+$/, '')}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    let lastErr;
    for (let attempt = 0; attempt < attempts; attempt++) {
        const left = deadline - Date.now();
        if (left < MIN_LEFT) throw new LlmError('AI phản hồi quá lâu, hãy thử lại hoặc chia nhỏ câu hỏi', 504, { detail: lastErr?.detail });
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), Math.min(timeoutMs, left));
        let wait = 0;
        try {
            onTry();
            const res = await fetchImpl(url, {
                method: 'POST',
                redirect: 'error',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                body: JSON.stringify(body),
                signal: ctrl.signal,
            });
            const text = await res.text();
            let json = null;
            try { json = JSON.parse(text); } catch { }
            if (res.ok && json && typeof json === 'object') return json;
            const status = res.ok ? 502 : res.status;
            const again = status === 429 || status >= 500;
            lastErr = new LlmError(publicMessage(status), status, { detail: `${model} HTTP ${res.status}: ${String(json?.error?.message || text).slice(0, 300)}`, nextModel: again || status === 404 });
            if (!again) throw lastErr;
            wait = retryAfterMs(res, json);
        } catch (e) {
            if (e === lastErr) throw e;
            if (e.name === 'AbortError') throw new LlmError('AI phản hồi quá lâu, hãy thử lại hoặc chia nhỏ câu hỏi', 504, { detail: model + ' timeout' });
            lastErr = new LlmError('Server không kết nối được tới Gemini', 502, { detail: `${model}: ${e.message}` });
        } finally {
            clearTimeout(timer);
        }
        if (attempt === attempts - 1) break;
        wait ||= 800 * (attempt + 1) ** 2 * (0.75 + random() * 0.5);
        if (wait > MAX_WAIT || Date.now() + wait + MIN_LEFT > deadline) break;
        await sleep(wait);
    }
    throw lastErr;
}

function createGen({ models, ...opt }) {
    const state = { model: null, calls: 0, tries: 0 };
    const all = [...new Set(models.map(m => String(m).trim()).filter(Boolean))];
    const gen = async body => {
        const list = state.model ? [state.model] : all;
        for (let i = 0; ; i++) {
            try {
                const r = await generate({ ...opt, onTry: () => { state.tries++; }, body, model: list[i], attempts: i < list.length - 1 ? 2 : 3 });
                state.model = list[i]; state.calls++;
                return r;
            } catch (e) {
                if (!e.nextModel || i >= list.length - 1) throw e;
            }
        }
    };
    gen.state = state;
    return gen;
}

function candidateContent(resp) {
    const c = resp?.candidates?.[0];
    if (!c) {
        const why = resp?.promptFeedback?.blockReason;
        throw new LlmError(why ? `Gemini chặn yêu cầu (${why})` : 'Gemini không trả về nội dung', 502);
    }
    return { content: c.content || { role: 'model', parts: [] }, finishReason: c.finishReason };
}

function requireText(text, finishReason) {
    if (!text.trim()) throw new LlmError(`AI không đưa ra câu trả lời (${finishReason && finishReason !== 'STOP' ? finishReason : 'nội dung trống'})`, 502);
    return text;
}

function textOf(content) {
    return (content.parts || []).filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('');
}

function usageOf(resp) {
    const u = resp?.usageMetadata || {};
    return { input: u.promptTokenCount || 0, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
}

module.exports = { generate, createGen, candidateContent, textOf, requireText, usageOf, LlmError };
