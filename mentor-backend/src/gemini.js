'use strict';
/*
 * Gọi Gemini API qua REST (fetch có sẵn trong Node 20). Key chỉ nằm ở server,
 * truyền bằng header x-goog-api-key, không bao giờ trả về trình duyệt.
 */

class LlmError extends Error {
    constructor(message, status) { super(message); this.status = status; }
}

async function generate({ apiKey, model, baseUrl, body, timeoutMs = 90000 }) {
    const url = `${baseUrl.replace(/\/$/, '')}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                body: JSON.stringify(body),
                signal: ctrl.signal,
            });
            const text = await res.text();
            let json = null;
            try { json = JSON.parse(text); } catch { /* giữ nguyên */ }
            if (res.ok && json) return json;
            const msg = json?.error?.message || text.slice(0, 300) || `HTTP ${res.status}`;
            lastErr = new LlmError(msg, res.status);
            // Chỉ thử lại khi quá tải / giới hạn tốc độ.
            if (res.status !== 429 && res.status < 500) break;
        } catch (e) {
            lastErr = e.name === 'AbortError' ? new LlmError('Gemini phản hồi quá lâu', 504) : new LlmError(e.message || 'Lỗi mạng', 502);
        } finally {
            clearTimeout(timer);
        }
        await new Promise(r => setTimeout(r, 800 * (attempt + 1) ** 2));
    }
    throw lastErr;
}

function candidateContent(resp) {
    const c = resp?.candidates?.[0];
    if (!c) {
        const why = resp?.promptFeedback?.blockReason;
        throw new LlmError(why ? `Gemini chặn yêu cầu (${why})` : 'Gemini không trả về nội dung', 502);
    }
    return { content: c.content || { role: 'model', parts: [] }, finishReason: c.finishReason };
}

/* Không bao giờ trả câu trả lời trống mà không báo lý do (SAFETY, RECITATION, MAX_TOKENS...). */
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

module.exports = { generate, candidateContent, textOf, requireText, usageOf, LlmError };
