/*
 * UEHNEST — trang riêng cho mentor (thư mục baocaomentor/, đường dẫn thật trên web xem functions/_middleware.js).
 * Chạy hoàn toàn trên trình duyệt + Firebase gói Spark (không cần Cloud Functions):
 *  1. Nạp file & sửa lỗi hiển thị (phông TCVN3/VNI/Symbol, công thức Word, chỉ số, bảng) — bằng code.
 *  2. Giải thích chuyên sâu kiểu notebook: thư viện nguồn + prompt chuyên gia (ẩn) + công cụ tính.
 *  3. Nhật ký lỗi của AI khác.
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import { getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, setDoc, deleteDoc, writeBatch, query, orderBy, limit } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

import { renderMarkdown, analyze, esc, setKatex, linkCites } from './lib/markdown.js';
import { docxToMarkdown } from './lib/docx.js';
import { pdfToMarkdown } from './lib/pdf.js';
import { autoDecode, fixPrivateUse, normalizeText } from './lib/vnfont.js';
import { latexToPlain } from './lib/textfix.js';
import { buildIndex } from './lib/retrieval.js';
import { gradeAnswer, finalAnswer } from './lib/grade.js';
import { makeGeminiGen, runDeep, runGeneral, runTranscribe, FALLBACK_MODELS } from './lib/ai.js';
import { NEEDS } from './lib/prompts.js';
import { describeCall, cleanToolText } from './lib/toolview.js';
import { createFirestoreStore, createLocalStore, RULES_SNIPPET, sourceTooLong, newId } from './lib/store.js';
import { fileKind, decodeText, MAX_FILE_BYTES } from './lib/files.js';
import { subjectToSources, documentsToSources, defaultSubject } from './lib/library.js';

/* Cấu hình web công khai của Firebase (giống trang chính) — không phải bí mật. */
const FIREBASE = {
    apiKey: 'AIzaSyBUimWro0Bvc_qxsixDRaSv7E0hRtU8aCo',
    authDomain: 'khaidayy-hub.firebaseapp.com',
    projectId: 'khaidayy-hub',
    storageBucket: 'khaidayy-hub.firebasestorage.app',
    messagingSenderId: '391963324847',
    appId: '1:391963324847:web:0f2a0f49af7710f67a3f5a',
};
const MAIN_ADMIN_EMAIL = 'khaianhxuanai@khaidayyhub.com';
const AI_TOOLS = ['NotebookLM', 'ChatGPT', 'Gemini', 'Claude', 'Copilot', 'Perplexity', 'Astro AI', 'Uni Network', 'Khác'];
const ERROR_TYPES = ['Lỗi hiển thị phông chữ', 'Lỗi hiển thị công thức', 'Bảng lệch cột', 'Sai công thức', 'Tính toán sai', 'Bịa nguồn / ảo giác', 'Đọc sai file / OCR', 'Trả lời ngoài tài liệu', 'Thiếu bước giải', 'Khác'];
const SEVERITY = ['Nhẹ', 'Vừa', 'Nặng'];
const VERDICT = { dung: 'Đúng', sai: 'Sai', khong_ro: 'Không rõ' };
const LIB = {
    pdf: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    pdfWorker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
    jszip: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
};
/* Mã kiểm tra của từng thư viện: file trên CDN bị sửa thì trình duyệt từ chối chạy. Đổi phiên bản thì phải đổi mã. */
const SRI = {
    [LIB.pdf]: 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e',
    [LIB.jszip]: 'sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG',
};

const app = initializeApp(FIREBASE);
const auth = getAuth(app);
const fdb = getFirestore(app);
const EMU = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emu');
if (EMU) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(fdb, '127.0.0.1', 8080);
}

const $ = id => document.getElementById(id);
const fmtTime = ms => ms ? new Date(ms).toLocaleString('vi-VN', { hour12: false }) : '';
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const ss = { get: k => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* bỏ qua */ } } };
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* bỏ qua */ } } };
let USER = null, STORE = null;
let SESSION = 0; // tăng mỗi lần đổi tài khoản/đăng xuất: việc đang chạy dở của phiên cũ thấy số khác thì tự bỏ

const SCRIPTS = new Map(); // mỗi thư viện chỉ tải một lần dù nhiều nơi cùng gọi; tải lỗi thì lần sau tải lại
function loadScript(src) {
    if (!SCRIPTS.has(src)) SCRIPTS.set(src, new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src; s.crossOrigin = 'anonymous'; s.referrerPolicy = 'no-referrer';
        if (SRI[src]) s.integrity = SRI[src];
        s.onload = () => resolve();
        s.onerror = () => { s.remove(); SCRIPTS.delete(src); reject(new Error('Không tải được thư viện, kiểm tra mạng rồi thử lại: ' + src)); };
        document.head.appendChild(s);
    }));
    return SCRIPTS.get(src);
}
/* Chờ KaTeX tối đa 8 giây; quá giờ thì hiện công thức dạng chữ. */
const katexReady = async () => {
    for (const end = Date.now() + 8000; !window.katex && Date.now() < end;) await new Promise(r => setTimeout(r, 50));
    if (window.katex) setKatex(window.katex);
};

document.addEventListener('click', e => {
    const c = e.target.closest('[data-close]'); if (c) c.closest('dialog')?.close();
    const o = e.target.closest('[data-open]'); if (o) $(o.dataset.open)?.showModal();
});

/* ==================== CỔNG QUYỀN ==================== */
function gate(title, msg, showLogin = false) {
    $('app').classList.add('hidden');
    $('gate').classList.remove('hidden');
    $('gate-title').textContent = title;
    $('gate-msg').innerHTML = msg;
    $('login-form').classList.toggle('hidden', !showLogin);
}
$('login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const u = $('login-user').value.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!u) return;
    $('login-status').textContent = 'Đang đăng nhập…'; $('login-status').classList.remove('err');
    try { await signInWithEmailAndPassword(auth, `${u}@khaidayyhub.com`, $('login-pass').value); $('login-status').textContent = ''; }
    catch { $('login-status').textContent = 'Sai ID hoặc mật khẩu.'; $('login-status').classList.add('err'); }
});
$('btn-logout').addEventListener('click', () => signOut(auth));

/* Kiểm tra trên trình duyệt chỉ để hiện/ẩn giao diện; dữ liệu chung được bảo vệ bằng Firestore rules. */
async function isMentor(user) {
    const email = String(user.email || '').toLowerCase();
    if (email === MAIN_ADMIN_EMAIL) return true;
    try { if ((await user.getIdTokenResult()).claims.admin === true) return true; } catch { /* bỏ qua */ }
    const name = email.endsWith('@khaidayyhub.com') ? email.split('@')[0] : '';
    if (!name) return false;
    try {
        const s = await getDoc(doc(fdb, 'artifacts', FIREBASE.appId, 'public', 'data', 'tempAdmins', name));
        if (!s.exists()) return false;
        const d = s.data();
        const exp = d.expiresAt?.toMillis ? d.expiresAt.toMillis() : Number(d.expiresAt || 0);
        return ['mod', 'admin', 'main_admin'].includes(d.role) && exp > Date.now(); // giống dashboard và RULES_SNIPPET
    } catch { return false; }
}

/* Xoá mọi dữ liệu của phiên trước khỏi bộ nhớ và khỏi trang. Cài đặt của máy (key đã chọn ghi nhớ, môn, nguồn đã tick) giữ nguyên. */
const EMPTY_THREAD = $('thread').innerHTML;
function resetSession() {
    SESSION++;
    if (USER) ss.set(K_KEY, null); // key "đến khi đóng tab" là của người vừa thoát; tải lại trang thì vẫn giữ
    USER = null; STORE = null;
    aiAbort.abort(); aiAbort = new AbortController();
    CUR = null; clearTimeout(editTimer); setView('render');
    SUBJ = ''; LOAD_ERR = {}; SUBJECT_DATA = new Map(); KHO_DOCS = []; MINE = []; SOURCES = [];
    LIMITS = { chats: PAGE, ailog: PAGE };
    HISTORY = []; CHATS = []; LOGS = []; shots = []; CITES.clear();
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    ['login-form', 'nb-form', 'log-form', 'src-form'].forEach(id => $(id).reset());
    ['src-id', 'ai-key', 'src-filter', 'md-edit'].forEach(id => { $(id).value = ''; });
    ['dlg-title', 'dlg-body', 'pill-user', 'subject-name', 'src-subject', 'src-list', 'src-sum', 'hist-kpi', 'hist-table', 'log-table', 'log-count', 'log-thumbs', 'hist-more', 'log-more',
        'file-name', 'fixes', 'warns', 'raw-view', 'raw-meta', 'md-view', 'md-src', 'plain-src', 'flags', 'flag-count', 'sym-table',
        'src-status', 'ai-status'].forEach(id => { $(id).textContent = ''; });
    $('flags').onclick = null;
    $('thread').innerHTML = EMPTY_THREAD;
    ['file-report', 'file-cols', 'log-tool-other-wrap'].forEach(id => $(id).classList.add('hidden'));
    fileStatus(''); nbStatus(''); logStatus('');
}

onAuthStateChanged(auth, async user => {
    if (user && USER && user.uid === USER.uid) return; // cùng một người (vd vừa làm mới đăng nhập): giữ việc đang làm
    resetSession();
    const ses = SESSION;
    ['pill-user', 'btn-logout', 'pill-store', 'pill-ai'].forEach(id => $(id).classList.toggle('hidden', !user));
    if (!user) { return gate('Đăng nhập', 'Khu riêng cho mentor UEHNEST. Dùng tài khoản admin/mentor.', true); }
    $('pill-user').textContent = user.email;
    gate('Đang kiểm tra quyền…', '');
    const allowed = await isMentor(user);
    if (ses !== SESSION) return;
    if (!allowed) {
        return gate('Không có quyền', 'Tài khoản <b>' + esc(user.email) + '</b> không phải mentor/admin. <a href="/">Về trang chính</a>');
    }
    let store = createFirestoreStore({ collection, doc, getDoc, getDocs, setDoc, deleteDoc, writeBatch, query, orderBy, limit }, fdb);
    try { await store.probe(); }
    catch (e) {
        store = createLocalStore();
        try { await store.probe(); } catch { /* IndexedDB bị chặn: vẫn dùng được phần 1 */ }
    }
    if (ses !== SESSION) return;
    USER = user; STORE = store;
    $('pill-store').textContent = STORE.mode === 'cloud' ? '☁ Lưu chung (Firestore)' : '💾 Chỉ lưu trên máy này';
    $('banner-local').classList.toggle('hidden', STORE.mode === 'cloud');
    $('gate').classList.add('hidden');
    $('app').classList.remove('hidden');
    refreshAiState();
    setupLogForm();
    loadSources(); loadHistory(); loadLogs();
});
$('pill-store').addEventListener('click', () => { if (STORE?.mode !== 'cloud') $('dlg-rules').showModal(); });
$('rules-text').textContent = RULES_SNIPPET;
$('rules-copy').addEventListener('click', () => copyText(RULES_SNIPPET, $('rules-copy')));

/* ==================== TABS ==================== */
const TABS = ['file', 'nb', 'log'];
function showTab(name) {
    // Phím Tab chỉ dừng ở tab đang mở; chuyển giữa các tab bằng phím mũi tên.
    TABS.forEach(t => { $('tab-' + t).setAttribute('aria-selected', String(t === name)); $('tab-' + t).tabIndex = t === name ? 0 : -1; $('panel-' + t).classList.toggle('hidden', t !== name); });
    ss.set('mentor_tab', name);
}
TABS.forEach(t => $('tab-' + t).addEventListener('click', () => showTab(t)));
document.querySelector('[role=tablist]').addEventListener('keydown', e => {
    const i = TABS.findIndex(t => e.target.id === 'tab-' + t), n = TABS.length;
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: n - 1 }[e.key];
    if (i < 0 || to === undefined) return;
    e.preventDefault();
    const t = TABS[(to + n) % n]; showTab(t); $('tab-' + t).focus();
});
showTab(TABS.includes(ss.get('mentor_tab')) ? ss.get('mentor_tab') : 'file');

/* ==================== CÀI ĐẶT AI (key riêng của từng mentor) ==================== */
const K_KEY = 'mentor_gemini_key', K_MODEL = 'mentor_gemini_model';
const dashboardKey = () => USER ? ss.get(`uehnest_gemini_key_${FIREBASE.appId}_${USER.uid}`) : null;
const getKey = () => ss.get(K_KEY) || ls.get(K_KEY) || dashboardKey() || '';
// Chỉ dùng model còn mở cho người dùng mới. Model cũ đã lưu (vd gemini-2.5-flash, Google đã ngừng) tự chuyển sang mặc định.
const [DEFAULT_MODEL] = FALLBACK_MODELS, MODELS = FALLBACK_MODELS;
$('ai-model').innerHTML = MODELS.map(m => `<option value="${m}">${m}${m === DEFAULT_MODEL ? ' (mặc định)' : ''}</option>`).join('');
const getModel = () => { const m = ls.get(K_MODEL); if (m && !MODELS.includes(m)) ls.set(K_MODEL, null); return MODELS.includes(m) ? m : DEFAULT_MODEL; };
let aiAbort = new AbortController(); // đăng xuất thì huỷ các lần gọi AI đang chờ
const gen = (body, opt) => makeGeminiGen({ getKey, model: getModel(), onModel: m => refreshAiState(m) })(body, { ...opt, signal: aiAbort.signal });
/* used: model vừa trả lời, có thể là model dự phòng. */
function refreshAiState(used = getModel()) {
    const own = ss.get(K_KEY) || ls.get(K_KEY);
    const st = own ? `đã có key${ls.get(K_KEY) ? ' (ghi nhớ trên máy này)' : ' (đến khi đóng tab)'}` : dashboardKey() ? 'dùng key đã nhập ở trang chính' : 'chưa có key';
    $('ai-state').textContent = '· ' + st + ' · ' + (used === getModel() ? used : `${used} (dự phòng, ${getModel()} đang quá tải)`);
    $('pill-ai').textContent = getKey() ? '✦ AI sẵn sàng' : '✦ Chưa có key AI';
    $('ai-model').value = getModel();
    $('ai-remember').checked = !!ls.get(K_KEY);
}
$('pill-ai').addEventListener('click', () => { $('ai-card').open = true; $('ai-card').scrollIntoView({ behavior: 'smooth' }); $('ai-key').focus(); });
$('ai-save').addEventListener('click', () => {
    const k = $('ai-key').value.trim();
    ls.set(K_MODEL, MODELS.includes($('ai-model').value) ? $('ai-model').value : null);
    if (k) {
        if (!/^[A-Za-z0-9][\w.-]{19,199}$/.test(k)) { $('ai-status').textContent = 'Key không đúng định dạng (key Gemini thường bắt đầu bằng AQ. hoặc AIza).'; $('ai-status').classList.add('err'); return; }
        ss.set(K_KEY, k);
    }
    const own = ss.get(K_KEY) || ls.get(K_KEY); // bật/tắt "ghi nhớ" cho key đang dùng, không phải dán lại
    if (own) { ss.set(K_KEY, own); ls.set(K_KEY, $('ai-remember').checked ? own : null); }
    $('ai-key').value = '';
    $('ai-status').classList.remove('err'); $('ai-status').textContent = 'Đã lưu.';
    refreshAiState();
});
$('ai-clear').addEventListener('click', () => { ss.set(K_KEY, null); ls.set(K_KEY, null); $('ai-status').classList.remove('err'); $('ai-status').textContent = 'Đã xoá key của trang này.'; refreshAiState(); });

/* ==================== 1. NẠP FILE & SỬA LỖI HIỂN THỊ ==================== */
let CUR = null; // { fileName, kind, mime, buf, raw, codeMd, aiMd, version, stats, warns }
let VIEW = 'render';
const fileStatus = (t, err = false) => { $('file-status').textContent = t; $('file-status').classList.toggle('err', err); };
const curMd = () => !CUR ? '' : CUR.version === 'ai' ? CUR.aiMd : CUR.codeMd;

function fixPlainText(text) {
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    let tc = 0, vn = 0;
    const out = lines.map(l => { const r = autoDecode(l); if (r.enc === 'tcvn3') tc++; if (r.enc === 'vni') vn++; return fixPrivateUse(r.text); });
    return { md: normalizeText(out.join('\n')), stats: { autoTcvn3: tc, autoVni: vn } };
}

let fileRun = 0;
async function handleFile(file) {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return fileStatus('File lớn hơn 15 MB.', true);
    const kind = fileKind(file);
    if (!kind) return fileStatus('Chỉ nhận PDF, DOCX, TXT/MD, PNG, JPG, WEBP. File .doc (Word cũ) hãy mở bằng Word rồi lưu thành .docx.', true);
    ['file-report', 'file-cols'].forEach(id => $(id).classList.add('hidden'));
    // Nạp file khác (hoặc đăng xuất) khi file này chưa đọc xong thì bỏ kết quả của file này.
    const run = ++fileRun, ses = SESSION, stale = () => run !== fileRun || ses !== SESSION;
    const status = t => { if (!stale()) fileStatus(t); };
    CUR = null; clearTimeout(editTimer);
    let cur = null;
    try {
        status('Đang mở file…');
        const buf = await file.arrayBuffer();
        cur = { fileName: file.name, kind, mime: file.type || (kind === 'pdf' ? 'application/pdf' : ''), buf, raw: '', codeMd: '', aiMd: '', version: 'code', stats: {}, warns: [] };
        await katexReady();
        if (kind === 'pdf') {
            status('Đang đọc PDF…');
            await loadScript(LIB.pdf);
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = LIB.pdfWorker;
            const r = await pdfToMarkdown(window.pdfjsLib, new Uint8Array(buf.slice(0)), { onProgress: (p, n) => status(`Đang dựng lại trang ${p}/${n}…`) });
            Object.assign(cur, { raw: r.raw, codeMd: r.markdown, stats: r.stats, warns: r.warns, scanned: r.scanned });
        } else if (kind === 'docx') {
            status('Đang đọc Word…');
            await loadScript(LIB.jszip);
            const zip = await window.JSZip.loadAsync(buf);
            const r = await docxToMarkdown(zip);
            Object.assign(cur, { raw: r.raw, codeMd: r.markdown, stats: r.stats, warns: r.warns });
        } else if (kind === 'text') {
            const text = decodeText(buf);
            const r = fixPlainText(text);
            Object.assign(cur, { raw: text, codeMd: r.md, stats: r.stats });
        } else {
            cur.warns = ['Ảnh không có lớp chữ nên code không đọc được. Bấm “Nhờ AI đọc lại” để Gemini chép nội dung và công thức.'];
            cur.scanned = true;
        }
    } catch (e) {
        if (stale()) return;
        return fileStatus('Không đọc được file: ' + (e.message || e), true);
    }
    if (stale()) return;
    CUR = cur;
    showFile();
    fileStatus(`Xong: ${file.name}`);
    if (CUR.stats?.brokenMath) fileStatus(`Xong: ${file.name}. Có ${CUR.stats.brokenMath} công thức nhiều tầng bị tách dòng — bấm “Nhờ AI đọc lại” để dựng lại.`);
    if (CUR.scanned && getKey()) fileStatus(`Xong: ${file.name}. File không có chữ — bấm “Nhờ AI đọc lại”.`);
}

function fixChips(s) {
    const chips = [];
    const add = (n, label, cls = 'dung') => { if (n) chips.push(`<span class="chip ${cls}">${label}: ${n}</span>`); };
    add(s.tcvn3 || 0, 'Ký tự phông TCVN3 (.VnTime) đã sửa');
    add(s.vni || 0, 'Ký tự phông VNI đã sửa');
    add((s.autoTcvn3 || 0) + (s.autoVni || 0), 'Dòng chữ mã cũ tự nhận diện');
    add((s.symbol || 0) + (s.pua || 0), 'Ký hiệu Symbol đã khôi phục');
    add(s.omml || 0, 'Công thức Word → LaTeX');
    add(s.scripts || 0, 'Chỉ số trên/dưới giữ lại');
    add(s.tables || 0, 'Bảng dựng lại', 'info');
    if (s.mathtype) chips.push(`<span class="chip error">Công thức MathType chưa đọc được: ${s.mathtype}</span>`);
    if (s.fonts?.length) chips.push(`<span class="chip info" title="${esc(s.fonts.join(', '))}">Phông trong file: ${esc(s.fonts.slice(0, 4).join(', '))}${s.fonts.length > 4 ? '…' : ''}</span>`);
    return chips.join('') || '<span class="chip info">Không thấy lỗi phông cần sửa</span>';
}

function showFile() {
    const md = curMd();
    $('file-name').textContent = CUR.fileName;
    $('fixes').innerHTML = CUR.version === 'ai' ? '<span class="chip info">Bản do AI đọc lại từ file gốc — nhớ soát kỹ trước khi dùng</span>' : fixChips(CUR.stats);
    $('warns').innerHTML = (CUR.warns || []).map(w => `<li style="cursor:default"><span class="chip warn">Lưu ý</span><span style="flex:1">${esc(w)}</span></li>`).join('');
    $('raw-view').innerHTML = String(CUR.raw || '(không có lớp chữ)').split('\n').map((l, i) => `<div class="ln" data-n="${i + 1}">${esc(l) || ' '}</div>`).join('');
    $('raw-meta').textContent = CUR.kind.toUpperCase() + (CUR.stats.pages ? ` · ${CUR.stats.pages} trang` : '');
    $('ver-switch').classList.toggle('hidden', !CUR.aiMd);
    $('ver-chip').classList.toggle('hidden', !CUR.aiMd);
    $('ver-chip').textContent = CUR.version === 'ai' ? 'Bản AI' : 'Bản code';
    $('ver-note').textContent = CUR.version === 'ai' ? 'Đang xem bản AI đọc lại.' : 'Đang xem bản code dựng lại.';
    $('btn-ver').textContent = CUR.version === 'ai' ? 'Xem bản code' : 'Xem bản AI';
    renderFix(md);
    if (VIEW === 'edit') $('md-edit').value = md; // đang mở ô sửa: không để chữ của file trước ghi đè file này
    ['file-report', 'file-cols'].forEach(id => $(id).classList.remove('hidden'));
}

function renderFix(md) {
    const r = renderMarkdown(md || '_Chưa có nội dung. Nếu là bản scan/ảnh, bấm “Nhờ AI đọc lại”._');
    $('md-view').innerHTML = r.html;
    $('md-src').innerHTML = esc(md).split('\n').map((l, i) => `<div class="ln" data-n="${i + 1}">${l || ' '}</div>`).join('');
    $('plain-src').textContent = latexToPlain(md);
    const { flags, sym } = analyze(CUR.raw, md, r, { brokenMath: CUR.version === 'code' ? CUR.stats?.brokenMathAt : null });
    const flagLines = {};
    flags.filter(f => f.where === 'raw').forEach(f => { if (!flagLines[f.line] || f.sev === 'error') flagLines[f.line] = f.sev; });
    $('raw-view').querySelectorAll('.ln').forEach(el => { el.className = 'ln' + (flagLines[el.dataset.n] ? ' flag-' + flagLines[el.dataset.n] : ''); });
    const fixSide = flags.filter(f => f.where === 'ai');
    const rawSide = flags.filter(f => f.where === 'raw');
    const list = [...fixSide, ...rawSide];
    $('flags').innerHTML = list.length ? list.map((f, i) =>
        `<li data-i="${i}"><span class="chip ${f.sev}">${{ error: 'Lỗi', warn: 'Nghi lỗi', info: 'Lưu ý' }[f.sev]}</span><span style="flex:1">${esc(f.msg)}</span><span class="where">${f.where === 'raw' ? 'Bản thô' : 'Đã sửa'} · dòng ${f.line}</span></li>`).join('')
        : '<li><span class="chip dung">Ổn</span><span>Không còn chỗ nghi lỗi theo các quy tắc hiện có. Vẫn nên đọc lại bằng mắt.</span></li>';
    $('flags').onclick = e => {
        const li = e.target.closest('li[data-i]'); if (!li) return;
        const f = list[Number(li.dataset.i)];
        if (f.where === 'raw') jump($('raw-view').querySelector(`.ln[data-n="${f.line}"]`));
        else { setView('render'); jump([...$('md-view').querySelectorAll('[data-line]')].filter(el => Number(el.dataset.line) <= f.line).pop()); }
    };
    const c = { error: 0, warn: 0, info: 0 }; fixSide.forEach(f => c[f.sev]++);
    $('flag-count').textContent = `· bản đã sửa: ${c.error} lỗi, ${c.warn} nghi lỗi · bản thô: ${rawSide.length} chỗ`;
    $('sym-table').innerHTML = '<tr><th>Ký hiệu</th><th>Bản thô</th><th>Đã sửa</th></tr>' + sym.map(([k, a, b]) => `<tr><td>${k}</td><td>${a}</td><td>${b}</td></tr>`).join('');
}
function jump(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('pulse'); setTimeout(() => el.classList.remove('pulse'), 1600);
}
function setView(v) {
    VIEW = v;
    document.querySelectorAll('.views button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
    $('md-view').classList.toggle('hidden', v !== 'render');
    $('md-src').classList.toggle('hidden', v !== 'md');
    $('plain-src').classList.toggle('hidden', v !== 'plain');
    $('fix-pane').classList.toggle('hidden', v === 'edit');
    $('md-edit').classList.toggle('hidden', v !== 'edit');
    if (v === 'edit') { $('md-edit').value = curMd(); $('md-edit').focus(); }
}
document.querySelectorAll('.views button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
let editTimer = null;
$('md-edit').addEventListener('input', () => {
    if (!CUR) return;
    if (CUR.version === 'ai') CUR.aiMd = $('md-edit').value; else CUR.codeMd = $('md-edit').value;
    clearTimeout(editTimer); editTimer = setTimeout(() => renderFix(curMd()), 400);
});
$('btn-ver').addEventListener('click', () => { if (!CUR?.aiMd) return; CUR.version = CUR.version === 'ai' ? 'code' : 'ai'; showFile(); setView(VIEW === 'edit' ? 'render' : VIEW); });

$('file-in').addEventListener('change', e => { handleFile(e.target.files[0]); e.target.value = ''; });
const drop = $('drop');
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => handleFile(e.dataTransfer.files[0]));
const baseName = () => CUR.fileName.replace(/\.[^.]+$/, '');
$('btn-dl-pdf').addEventListener('click', e => downloadPdf(e.currentTarget));
$('btn-dl-md').addEventListener('click', () => CUR && download(`${baseName()}_UEHNEST.md`, curMd(), 'text/markdown'));
$('btn-dl-txt').addEventListener('click', () => CUR && download(`${baseName()}_UEHNEST.txt`, latexToPlain(curMd()).replace(/^<!--\s*(.*?)\s*-->$/gm, '— $1 —'), 'text/plain'));
$('btn-copy').addEventListener('click', () => CUR && copyText(VIEW === 'plain' ? latexToPlain(curMd()) : curMd(), $('btn-copy')));
$('btn-to-src').addEventListener('click', () => { if (!CUR) return; openSourceForm({ title: baseName(), source: '', content: curMd(), verified: false }); $('src-status').textContent = 'Soát lại nội dung, ghi nguồn (giáo trình, trang) rồi mới tick “Đã kiểm”.'; });

const toBase64 = buf => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = reject; r.readAsDataURL(new Blob([buf])); });
$('btn-ai-read').addEventListener('click', async () => {
    if (!CUR) return;
    if (!getKey()) { fileStatus('Cần Gemini API key: mở “Cài đặt AI” ở đầu trang.', true); $('ai-card').open = true; return; }
    if (CUR.kind === 'docx') return fileStatus('Gemini không nhận file .docx. Mở bằng Word → Lưu thành PDF rồi nạp file PDF đó và bấm lại.', true);
    if (CUR.kind === 'text') return fileStatus('File chữ không cần AI đọc lại.', true);
    if (CUR.buf.byteLength > 15 * 1024 * 1024) return fileStatus('File quá lớn để gửi cho AI.', true);
    const cur = CUR;
    $('btn-ai-read').disabled = true;
    fileStatus('Gemini đang đọc file (20–90 giây)…');
    try {
        const r = await runTranscribe({ gen, mimeType: cur.mime || 'application/pdf', dataBase64: await toBase64(cur.buf), draft: cur.codeMd });
        if (CUR !== cur) return; // đã nạp file khác hoặc đăng xuất trong lúc chờ
        CUR.aiMd = r.markdown; CUR.version = 'ai';
        if (r.truncated) CUR.warns = [...(CUR.warns || []), `Bản AI bị cắt (${r.stopNote}): phần cuối có thể thiếu.`];
        showFile();
        fileStatus(`AI đọc xong sau ${Math.round(r.ms / 1000)} giây. So sánh với bản code bằng nút “Xem bản code”.`);
    } catch (e) { if (CUR === cur) fileStatus(e.message, true); }
    finally { $('btn-ai-read').disabled = false; }
});

/* ==================== 2. THƯ VIỆN NGUỒN (lấy từ kho có sẵn của UEHNEST) ==================== */
let LOAD_ERR = {}; // nhóm nguồn nào tải lỗi: { bank, kho, mine } → câu báo lỗi
let SUBJ = '', SUBJECT_DATA = new Map(), KHO_DOCS = [], MINE = [], SOURCES = [];
const OVR_KEY = 'mentor_src_pick';
let OVR = (() => { try { return JSON.parse(ls.get(OVR_KEY) || '{}') || {}; } catch { return {}; } })();
const pickKey = s => `${SUBJ}|${s.id}`;
const isPicked = s => (pickKey(s) in OVR ? OVR[pickKey(s)] : !s.linkOnly) && s.verified;
const pub = (...p) => collection(fdb, 'artifacts', FIREBASE.appId, 'public', 'data', ...p);

async function loadSources() {
    const ses = SESSION, store = STORE;
    const errs = {}, fail = (k, back) => e => { errs[k] = e.message || String(e); return back; };
    $('src-list').innerHTML = '<li><span class="muted">Đang tải kho của UEHNEST…</span></li>';
    try {
        const snap = await getDocs(pub('subjects'));
        if (ses !== SESSION) return;
        SUBJECT_DATA = new Map(snap.docs.map(d => [d.id, d.data()]));
    } catch (e) { if (ses !== SESSION) return; fail('bank')(e); }
    const [kho, mine] = await Promise.all([
        getDocs(pub('documents')).then(r => r.docs.map(d => ({ id: d.id, ...d.data() }))).catch(fail('kho', KHO_DOCS)),
        store.list('sources').catch(fail('mine', MINE)),
    ]);
    if (ses !== SESSION) return;
    KHO_DOCS = kho; MINE = mine; LOAD_ERR = errs;
    const names = [...SUBJECT_DATA.keys()].sort((a, b) => a.localeCompare(b, 'vi'));
    const saved = ls.get('mentor_subject');
    SUBJ = names.includes(saved) ? saved : defaultSubject(names);
    $('src-subject').innerHTML = names.length ? names.map(n => `<option ${n === SUBJ ? 'selected' : ''}>${esc(n)}</option>`).join('') : `<option value="">${errs.bank ? '(không tải được môn)' : '(chưa có môn)'}</option>`;
    buildSources();
}
function buildSources() {
    $('subject-name').textContent = SUBJ || 'chưa chọn môn';
    const bank = SUBJ ? subjectToSources(SUBJ, SUBJECT_DATA.get(SUBJ)) : [];
    const attached = new Map(MINE.filter(m => String(m.id).startsWith('kho:')).map(m => [m.id, m]));
    const kho = documentsToSources(KHO_DOCS, SUBJ, [...SUBJECT_DATA.keys()]).map(k => {
        const a = attached.get(k.id);
        return a?.content ? { ...k, content: a.content, linkOnly: false, verified: !!a.verified, attachedBy: a.updatedBy } : k;
    });
    const mine = MINE.filter(m => !String(m.id).startsWith('kho:') && (!m.subject || m.subject === SUBJ)).map(m => ({ ...m, origin: 'mine' }));
    SOURCES = [...bank, ...kho, ...mine];
    renderSources();
}
function usableSources() { return SOURCES.filter(isPicked); }
function srcItem(s) {
    const meta = s.origin === 'bank' ? `${s.count} câu · ${(s.content || '').length.toLocaleString('vi-VN')} ký tự`
        : s.origin === 'kho' ? (s.linkOnly ? 'chỉ có tên + mô tả, chưa gắn nội dung' : `đã gắn nội dung · ${(s.content || '').length.toLocaleString('vi-VN')} ký tự`)
            : `${esc(s.source || 'chưa ghi nguồn')} · ${(s.content || '').length.toLocaleString('vi-VN')} ký tự`;
    const acts = s.origin === 'bank' ? `<button class="btn sm" type="button" data-src-view="${esc(s.id)}">Xem</button>`
        : s.origin === 'kho' ? `${s.url ? `<a class="btn sm" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">Mở link</a>` : ''}<button class="btn sm" type="button" data-src-edit="${esc(s.id)}">${s.linkOnly ? 'Gắn nội dung' : 'Sửa nội dung'}</button>`
            : `<button class="btn sm" type="button" data-src-edit="${esc(s.id)}">Sửa</button><button class="btn sm danger" type="button" data-src-del="${esc(s.id)}">Xoá</button>`;
    const chip = !s.verified ? '<span class="chip khong_ro">Chưa kiểm</span>' : s.premium ? '<span class="chip warn">Premium</span>' : '';
    return `<li class="${s.verified ? '' : 'off'}">
        <input type="checkbox" data-sel="${esc(s.id)}" ${isPicked(s) ? 'checked' : ''} ${s.verified ? '' : 'disabled title="Chưa kiểm: AI không dùng"'} aria-label="Dùng nguồn ${esc(s.title)}">
        <div><div class="t">${esc(s.title)}</div><div class="s">${meta}</div>${chip ? `<div style="margin-top:4px">${chip}</div>` : ''}</div>
        <div class="acts">${acts}</div></li>`;
}
function renderSources() {
    const f = $('src-filter').value.trim().toLowerCase();
    const groups = [
        ['bank', 'Ngân hàng đề của môn', 'Câu hỏi, đáp án và giải thích đang dùng trong phần Huấn luyện.'],
        ['kho', 'Kho tài liệu', 'Tài liệu đã duyệt. AI chỉ đọc được tên và mô tả, trừ khi mentor gắn nội dung.'],
        ['mine', 'Mentor bổ sung', ''],
    ];
    const html = groups.map(([o, name, hint]) => {
        const items = SOURCES.filter(s => s.origin === o && (!f || (s.title + ' ' + (s.source || '')).toLowerCase().includes(f)));
        const err = LOAD_ERR[o];
        if (!items.length && o !== 'bank' && !err) return '';
        return `<li class="grp"><b>${name}</b> <span class="muted">(${items.length})</span>${hint ? `<div class="muted" style="font-size:12px">${hint}</div>` : ''}</li>` +
            (err ? `<li><span class="status err">Không tải được: ${esc(err)}</span> <button class="btn sm" type="button" data-src-retry>Thử lại</button></li>` : '') +
            (items.length ? items.map(srcItem).join('') : err ? '' : `<li><span class="muted">${SUBJ ? 'Môn này chưa có câu hỏi trong ngân hàng đề.' : 'Chưa có môn nào.'}</span></li>`);
    }).join('');
    $('src-list').innerHTML = html;
    const u = usableSources(), pick = pickable();
    $('src-all').textContent = pick.length && pick.every(isPicked) ? 'Bỏ chọn hết' : 'Chọn hết';
    $('src-all').disabled = !pick.length;
    $('src-sum').textContent = `Đang dùng ${u.length}/${SOURCES.length} nguồn · ${u.reduce((n, s) => n + (s.content || '').length, 0).toLocaleString('vi-VN')} ký tự${MINE.more ? ` · chỉ tải ${MINE.length} nguồn bổ sung mới nhất` : ''}`;
}
$('src-subject').addEventListener('change', () => { SUBJ = $('src-subject').value; ls.set('mentor_subject', SUBJ); buildSources(); HISTORY = []; CITES.clear(); $('thread').innerHTML = EMPTY_THREAD; nbStatus(''); });
$('src-filter').addEventListener('input', renderSources);
/* "Chọn hết" bỏ qua tài liệu chỉ có link: AI không đọc được nội dung của chúng. */
const pickable = () => SOURCES.filter(s => s.verified && !s.linkOnly);
$('src-all').addEventListener('click', () => {
    const v = pickable(), all = v.every(isPicked);
    v.forEach(s => { OVR[pickKey(s)] = !all; }); ls.set(OVR_KEY, JSON.stringify(OVR)); renderSources();
});
$('src-list').addEventListener('change', e => {
    const c = e.target.closest('[data-sel]'); if (!c) return;
    OVR[`${SUBJ}|${c.dataset.sel}`] = c.checked; ls.set(OVR_KEY, JSON.stringify(OVR)); renderSources();
});
$('src-list').addEventListener('click', async e => {
    if (e.target.closest('[data-src-retry]')) return loadSources();
    const v = e.target.closest('[data-src-view]'), ed = e.target.closest('[data-src-edit]'), del = e.target.closest('[data-src-del]');
    if (v) {
        const s = SOURCES.find(x => x.id === v.dataset.srcView); if (!s) return;
        await katexReady();
        $('dlg-title').textContent = s.title;
        $('dlg-body').innerHTML = `<p class="muted">${esc(s.source)} · ${s.count} câu</p><div class="md src">${renderMarkdown(s.content).html}</div>`;
        $('dlg').showModal();
    }
    if (ed) {
        const s = SOURCES.find(x => x.id === ed.dataset.srcEdit); if (!s) return;
        openSourceForm(s.origin === 'kho' ? { id: s.id, title: s.title, source: s.source, content: s.linkOnly ? '' : s.content, verified: s.linkOnly ? false : s.verified, kho: s } : s);
        if (s.origin === 'kho' && s.linkOnly) $('src-status').textContent = 'Mở link, tải file về, nạp ở phần 1 hoặc bấm “Lấy chữ từ file…” để đưa nội dung đã sửa lỗi vào đây.';
    }
    if (del && confirm('Xoá nguồn này khỏi thư viện?')) {
        try { await STORE.del('sources', del.dataset.srcDel); MINE = await STORE.list('sources'); buildSources(); } catch (err) { alert(err.message); }
    }
});
let srcRun = 0; // tăng khi mở form cho nguồn khác hoặc chọn file khác: file đọc xong muộn không ghi nhầm vào form đang mở
function openSourceForm(s = {}) {
    srcRun++;
    $('src-id').value = s.id || ''; $('src-title').value = s.title || ''; $('src-cite').value = s.source || '';
    $('src-content').value = s.content || ''; $('src-verified').checked = !!s.verified; $('src-status').textContent = '';
    $('src-title').readOnly = $('src-cite').readOnly = !!s.kho;
    $('src-save').textContent = s.kho ? 'Gắn nội dung' : s.id ? 'Cập nhật nguồn' : 'Lưu nguồn';
    $('dlg-src').showModal();
}
$('src-add').addEventListener('click', () => openSourceForm());
$('src-form').addEventListener('submit', async e => {
    e.preventDefault();
    const content = $('src-content').value;
    const tooLong = sourceTooLong(content);
    if (tooLong) { $('src-status').textContent = tooLong; return; }
    if ($('src-save').disabled) return; // đang lưu, bỏ qua lần bấm thứ hai
    $('src-save').disabled = true;
    $('src-status').textContent = 'Đang lưu…';
    const ses = SESSION, store = STORE;
    try {
        const id = $('src-id').value;
        const old = MINE.find(s => s.id === id);
        const saved = await store.put('sources', { ...(old || {}), id: id || undefined, subject: old?.subject || SUBJ, title: $('src-title').value.trim(), source: $('src-cite').value.trim(), content, verified: $('src-verified').checked, updatedBy: USER.email, createdBy: old?.createdBy || USER.email });
        if (ses !== SESSION) return;
        if (saved.verified) { OVR[`${SUBJ}|${saved.id}`] = true; ls.set(OVR_KEY, JSON.stringify(OVR)); }
        $('dlg-src').close();
        const mine = await store.list('sources');
        if (ses !== SESSION) return;
        MINE = mine;
        buildSources();
        showTab('nb');
    } catch (err) { if (ses === SESSION) $('src-status').textContent = err.message; }
    finally { $('src-save').disabled = false; }
});
$('src-file').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const run = ++srcRun, ses = SESSION, stale = () => run !== srcRun || ses !== SESSION;
    const kind = fileKind(f), refuse = f.size > MAX_FILE_BYTES ? 'File lớn hơn 15 MB.'
        : kind === 'image' ? 'Ảnh không có lớp chữ: nạp ở phần 1 rồi bấm “Nhờ AI đọc lại”.'
            : !kind ? 'Chỉ nhận PDF, DOCX, TXT/MD. File .doc (Word cũ) hãy mở bằng Word rồi lưu thành .docx.' : '';
    if (refuse) { $('src-status').textContent = refuse; return; }
    $('src-status').textContent = 'Đang đọc file và sửa lỗi hiển thị…';
    try {
        const buf = await f.arrayBuffer();
        let md;
        if (kind === 'pdf') { await loadScript(LIB.pdf); window.pdfjsLib.GlobalWorkerOptions.workerSrc = LIB.pdfWorker; md = (await pdfToMarkdown(window.pdfjsLib, new Uint8Array(buf))).markdown; }
        else if (kind === 'docx') { await loadScript(LIB.jszip); md = (await docxToMarkdown(await window.JSZip.loadAsync(buf))).markdown; }
        else md = fixPlainText(decodeText(buf)).md;
        if (stale()) return;
        // Bản scan chỉ còn dòng đánh số trang: giữ nguyên nội dung đang có trong ô.
        if (!md.replace(/<!--[\s\S]*?-->/g, '').trim()) { $('src-status').textContent = 'File không có chữ (bản scan?). Nạp ở phần 1 rồi bấm “Nhờ AI đọc lại”.'; return; }
        $('src-content').value = md;
        if (!$('src-title').value) $('src-title').value = f.name.replace(/\.[^.]+$/, '');
        $('src-status').textContent = 'Đã lấy chữ (đã sửa phông/công thức). Soát lại trước khi tick “Đã kiểm”.';
    } catch (err) { if (!stale()) $('src-status').textContent = err.message; }
});

/* ==================== 2. HỎI ĐÁP CHUYÊN SÂU ==================== */
$('nb-need').innerHTML = Object.entries(NEEDS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
let HISTORY = []; // lượt trong cuộc hội thoại hiện tại: { q, a }
const nbStatus = (t, err = false) => { $('nb-status').textContent = t; $('nb-status').classList.toggle('err', err); };

function citeHtml(html, sources, key) {
    const tags = new Set((sources || []).map(s => s.tag));
    return linkCites(html, t => tags.has(t) ? `<button type="button" class="cite" data-cite="${key}:${t}" title="Xem đoạn nguồn ${t}">${t}</button>` : `[${t}]`);
}
const CITES = new Map();
document.addEventListener('click', async e => {
    const b = e.target.closest('[data-cite]'); if (!b) return;
    const [key, tag] = b.dataset.cite.split(':');
    const s = (CITES.get(key) || []).find(x => x.tag === tag); if (!s) return;
    await katexReady();
    $('dlg-title').textContent = `${tag} · ${s.title}`;
    $('dlg-body').innerHTML = `<p class="muted">${esc(s.source || 'không ghi nguồn')} · đoạn ${s.idx + 1} · điểm khớp ${s.score}</p><div class="md src">${renderMarkdown(s.excerpt).html}</div>`;
    $('dlg').showModal();
});

function gradeRow(g, runId, col) {
    if (!g) return '';
    return `<div class="row" style="align-items:center;gap:8px"><span class="chip ${g.verdict}" style="font-size:13px">${VERDICT[g.verdict] || g.verdict}</span><span class="muted" style="flex:1 1 auto">${esc(g.reason || '')}</span>
        <span style="flex:0 0 auto;display:flex;gap:6px"><button class="btn sm" type="button" data-grade="${runId}:${col}:dung">Chấm Đúng</button><button class="btn sm" type="button" data-grade="${runId}:${col}:sai">Chấm Sai</button></span></div>`;
}

function answerCard(r, { key, general = false, grade, runId } = {}) {
    if (r.error) return `<article class="answer${general ? ' general' : ''}"><b>${general ? '<span class="tag a">A</span> AI thường' : '<span class="tag b">B</span> UEHNEST chuyên sâu'}</b><p class="status err">${esc(r.error)}</p></article>`;
    CITES.set(key, r.sources || []);
    const warns = [];
    if (r.refused) warns.push('Thư viện nguồn chưa có nội dung khớp: AI không trả lời để tránh bịa.');
    if (r.truncated || r.stopNote) warns.push(`Phần trả lời dưới đây có thể thiếu: ${esc(r.stopNote || 'quá dài')}.`);
    if (r.suspiciousNumbers?.length) warns.push(`Có số không đến từ câu hỏi, nguồn hay công cụ tính (nghi AI tự nhẩm): ${r.suspiciousNumbers.map(esc).join(', ')}`);
    const tools = r.toolCalls?.length ? `<details><summary>Phép tính do code thực hiện (${r.toolCalls.length})</summary><div class="scroll-x"><table class="list tools"><tr><th>Phép tính</th><th>Kết quả</th></tr>${r.toolCalls.map(t => { const d = describeCall(t); return `<tr><td class="md">${renderMarkdown(d.call).html}</td><td>${t.ok ? esc(d.result) : '<span class="status err">' + esc(d.result) + '</span>'}</td></tr>`; }).join('')}</table></div></details>` : '';
    const srcs = r.sources?.length ? `<details><summary>Nguồn đã dùng (${r.sources.length})</summary><div class="stack" style="gap:6px;margin-top:8px">${r.sources.map(s => `<div class="src"><button type="button" class="cite" data-cite="${key}:${s.tag}">${s.tag}</button> <b>${esc(s.title)}</b> <span class="muted">— ${esc(s.source || 'không ghi nguồn')}</span></div>`).join('')}</div></details>` : '';
    return `<article class="answer${general ? ' general' : ''}">
        <div class="colhead" style="margin:0"><b>${general ? '<span class="tag a">A</span> AI thường (không nguồn)' : '<span class="tag b">B</span> UEHNEST chuyên sâu'}</b><span class="muted">${(r.ms / 1000).toFixed(1)} giây · ${r.usage?.input || 0}/${r.usage?.output || 0} token</span></div>
        <div data-grade-slot="${runId}:${general ? 'a' : 'b'}">${grade ? gradeRow(grade, runId, general ? 'a' : 'b') : ''}</div>
        ${warns.map(w => `<p class="chip warn" style="display:block;border-radius:12px;padding:8px 12px;margin:0">${w}</p>`).join('')}
        <div class="md">${citeHtml(renderMarkdown(r.answer || '').html, r.sources, key)}</div>
        ${tools}${srcs}
    </article>`;
}

$('nb-new').addEventListener('click', () => { HISTORY = []; $('thread').innerHTML = '<div class="empty card">Cuộc hội thoại mới. Đặt câu hỏi ở dưới.</div>'; nbStatus(''); });
$('nb-q').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('nb-form').requestSubmit(); });
$('nb-form').addEventListener('submit', async e => {
    e.preventDefault();
    if ($('nb-send').disabled) return; // đang chờ AI (Ctrl+Enter vẫn gửi được form dù nút đã khoá)
    $('nb-send').disabled = true;
    try { await ask(); }
    catch (err) { nbStatus(err.message, true); }
    finally { $('nb-send').disabled = false; }
});
/* Sai số cho phép: 0% là hợp lệ (phải khớp tuyệt đối), để trống mới lấy mặc định 1%. */
const readTol = v => String(v).trim() === '' || !Number.isFinite(Number(v)) ? 1 : Math.min(20, Math.max(0, Number(v)));
/* Trả câu hỏi về ô nhập khi AI lỗi, trừ khi người dùng đã gõ câu khác. */
const restoreQuestion = (q, expected) => { if (!$('nb-q').value.trim()) { $('nb-q').value = q; $('nb-exp').value = expected; } };

async function ask() {
    const ses = SESSION, conv = HISTORY; // HISTORY được thay mảng mới khi mở cuộc hội thoại khác hoặc đổi môn
    const question = $('nb-q').value.trim();
    if (!question) return;
    if (!getKey()) { nbStatus('Cần Gemini API key: mở “Cài đặt AI” ở đầu trang.', true); $('ai-card').open = true; return; }
    const docs = usableSources().filter(s => s.content);
    if (!docs.length) return nbStatus('Chưa chọn nguồn nào có nội dung ở cột trái (ngân hàng đề của môn đang trống?).', true);
    await katexReady();
    if (ses !== SESSION) return;
    const index = buildIndex(docs);
    const need = $('nb-need').value, compare = $('nb-compare').checked;
    const expected = $('nb-exp').value.trim(), tolPct = readTol($('nb-tol').value);
    $('thread').querySelector('.empty')?.remove();
    const runKey = 'r' + Date.now().toString(36);
    const wrap = document.createElement('div');
    wrap.className = 'stack'; wrap.style.gap = '10px';
    wrap.innerHTML = `<div class="bubble-q">${esc(question)}<small>${esc(NEEDS[need].label)} · ${docs.length} nguồn${compare ? ' · có so với AI thường' : ''}</small></div><div class="answer"><span class="typing" aria-label="AI đang trả lời"><i></i><i></i><i></i></span></div>`;
    $('thread').appendChild(wrap);
    wrap.scrollIntoView({ behavior: 'smooth', block: 'end' });
    $('nb-q').value = $('nb-exp').value = ''; // đáp án chuẩn chỉ thuộc về câu này, để lại sẽ chấm nhầm câu sau
    nbStatus('Đang tìm đoạn nguồn liên quan và hỏi AI…');
    const histSnap = conv.slice();
    const [deep, general] = await Promise.all([
        runDeep({ gen, question, history: histSnap, index, subjectName: SUBJ || 'Tài chính doanh nghiệp', need }).catch(err => ({ error: err.message })),
        compare ? runGeneral({ gen, question }).catch(err => ({ error: err.message })) : Promise.resolve(null),
    ]);
    if (ses !== SESSION) return; // đã đăng xuất trong lúc chờ AI: không lưu, không hiện
    const gB = expected && !deep.error ? gradeAnswer(deep.answer, expected, tolPct) : null;
    const gA = expected && general && !general.error ? gradeAnswer(general.answer, expected, tolPct) : null;
    let rec = null;
    try {
        rec = await STORE.put('chats', {
            question, need, expected, tolPct, subject: SUBJ, model: getModel(), createdBy: USER.email, turn: histSnap.length + 1,
            sources: docs.map(d => d.title).slice(0, 30),
            b: deep.error ? { error: deep.error } : { answer: deep.answer, final: finalAnswer(deep.answer).text, verdict: gB?.verdict || '', reason: gB?.reason || '', refused: !!deep.refused, suspicious: deep.suspiciousNumbers || [], tools: (deep.toolCalls || []).length, cited: (deep.sources || []).map(s => `${s.tag} ${s.title}`) },
            a: !general ? null : general.error ? { error: general.error } : { answer: general.answer, final: finalAnswer(general.answer).text, verdict: gA?.verdict || '', reason: gA?.reason || '' },
        });
    } catch (err) { if (ses === SESSION) nbStatus('Không lưu được lịch sử: ' + err.message, true); }
    if (ses !== SESSION) return;
    if (conv !== HISTORY) { // đã mở cuộc hội thoại mới hoặc đổi môn trong lúc chờ: không trộn câu trả lời cũ vào
        wrap.remove();
        if (rec) nbStatus('Câu trả lời của câu hỏi trước đã lưu ở “Lịch sử hỏi đáp”.');
        loadHistory();
        return;
    }
    const runId = rec?.id || runKey;
    wrap.lastElementChild.outerHTML = (general ? `<div class="grid2">${answerCard(deep, { key: runKey + 'b', grade: gB, runId })}${answerCard(general, { key: runKey + 'a', general: true, grade: gA, runId })}</div>` : answerCard(deep, { key: runKey + 'b', grade: gB, runId }));
    if (deep.error) restoreQuestion(question, expected);
    else conv.push({ q: question, a: deep.answer });
    if (!$('nb-status').classList.contains('err')) nbStatus(deep.error ? '' : 'Xong. Có thể hỏi tiếp (vd “giải thích lại bước 2”).');
    if (deep.error) nbStatus(deep.error, true);
    loadHistory();
}

$('thread').addEventListener('click', async e => {
    const b = e.target.closest('[data-grade]'); if (!b) return;
    const [id, col, verdict] = b.dataset.grade.split(':');
    const ses = SESSION, store = STORE, btns = [...b.parentElement.querySelectorAll('button')];
    btns.forEach(x => { x.disabled = true; });
    try {
        const rec = await store.get('chats', id);
        if (!rec?.[col]) throw new Error('lượt hỏi này không có trong lịch sử (lưu lỗi hoặc đã bị xoá)');
        await store.put('chats', { ...rec, [col]: { ...rec[col], verdict, reason: 'Chấm tay', manual: true } });
        if (ses !== SESSION) return;
        nbStatus('');
        const slot = document.querySelector(`[data-grade-slot="${id}:${col}"]`);
        if (slot) slot.innerHTML = gradeRow({ verdict, reason: 'Đã chấm tay' }, id, col);
        loadHistory();
    } catch (err) {
        if (ses === SESSION) nbStatus('Chưa lưu được điểm chấm tay: ' + err.message, true);
        btns.forEach(x => { x.disabled = false; });
    }
});

/* Lịch sử và nhật ký tải 300 mục mới nhất, bấm "Tải thêm" để lấy tiếp. */
const PAGE = 300;
let LIMITS = { chats: PAGE, ailog: PAGE };
function moreRow(list, name) {
    $(name === 'chats' ? 'hist-more' : 'log-more').innerHTML = list.more ? `Đang hiện ${list.length} mục mới nhất (số liệu và file CSV cũng chỉ tính các mục này). <button class="btn sm" type="button" data-more="${name}">Tải thêm</button>` : '';
}
document.addEventListener('click', e => {
    const b = e.target.closest('[data-more]'); if (!b) return;
    b.disabled = true; LIMITS[b.dataset.more] += PAGE;
    b.dataset.more === 'chats' ? loadHistory() : loadLogs();
});

let CHATS = [];
async function loadHistory() {
    const ses = SESSION;
    try { const list = await STORE.list('chats', { limit: LIMITS.chats }); if (ses !== SESSION) return; CHATS = list; moreRow(list, 'chats'); } catch (e) { if (ses !== SESSION) return; $('hist-table').innerHTML = `<tr><td class="status err">${esc(e.message)}</td></tr>`; return; }
    const graded = CHATS.filter(r => r.expected);
    const ok = c => graded.filter(r => r[c]?.verdict === 'dung').length;
    const withA = graded.filter(r => r.a);
    $('hist-kpi').innerHTML = `<div class="card"><span class="muted">Số câu đã hỏi</span><b>${CHATS.length}</b></div>
        <div class="card"><span class="muted"><span class="tag b">B</span> UEHNEST đúng</span><b>${ok('b')}/${graded.length}</b></div>
        <div class="card"><span class="muted"><span class="tag a">A</span> AI thường đúng</span><b>${withA.filter(r => r.a.verdict === 'dung').length}/${withA.length}</b></div>`;
    $('hist-table').innerHTML = CHATS.length
        ? '<tr><th>Thời gian</th><th>Câu hỏi</th><th>Nhu cầu</th><th>Đáp án chuẩn</th><th>B · UEHNEST</th><th>A · AI thường</th><th>Người hỏi</th><th></th></tr>' + CHATS.map(r => `<tr>
            <td style="white-space:nowrap">${fmtTime(r.createdAt)}</td>
            <td>${esc(String(r.question).slice(0, 140))}${String(r.question).length > 140 ? '…' : ''}</td>
            <td class="muted">${esc(NEEDS[r.need]?.label || '')}</td>
            <td>${esc(r.expected || '')}</td>
            <td>${r.b?.error ? '<span class="chip error">Lỗi</span>' : `<span class="chip ${r.b?.verdict || ''}">${VERDICT[r.b?.verdict] || '—'}${r.b?.manual ? ' (tay)' : ''}</span><div class="muted">${esc(r.b?.final || '')}</div>`}</td>
            <td>${!r.a ? '<span class="muted">—</span>' : r.a.error ? '<span class="chip error">Lỗi</span>' : `<span class="chip ${r.a.verdict || ''}">${VERDICT[r.a.verdict] || '—'}${r.a.manual ? ' (tay)' : ''}</span><div class="muted">${esc(r.a.final || '')}</div>`}</td>
            <td class="muted">${esc(r.createdBy || '')}</td>
            <td style="white-space:nowrap"><button class="btn sm" type="button" data-chat-view="${esc(r.id)}">Xem</button> <button class="btn sm danger" type="button" data-chat-del="${esc(r.id)}">Xoá</button></td></tr>`).join('')
        : '<tr><td class="muted">Chưa có lượt hỏi nào.</td></tr>';
}
$('hist-reload').addEventListener('click', loadHistory);
$('hist-table').addEventListener('click', async e => {
    const v = e.target.closest('[data-chat-view]'), d = e.target.closest('[data-chat-del]');
    if (v) {
        const r = CHATS.find(x => x.id === v.dataset.chatView); if (!r) return;
        await katexReady();
        $('dlg-title').textContent = fmtTime(r.createdAt);
        $('dlg-body').innerHTML = `<div class="bubble-q" style="max-width:100%">${esc(r.question)}</div><p class="muted">Nguồn: ${esc((r.b?.cited || []).join('; ') || '—')}</p><div class="md">${renderMarkdown(cleanToolText(r.b?.answer || r.b?.error)).html}</div>${r.a ? `<hr><p><span class="tag a">A</span> AI thường</p><div class="md">${renderMarkdown(cleanToolText(r.a.answer || r.a.error)).html}</div>` : ''}`;
        $('dlg').showModal();
    }
    if (d && confirm('Xoá lượt hỏi này khỏi lịch sử?')) { try { await STORE.del('chats', d.dataset.chatDel); loadHistory(); } catch (err) { alert(err.message); } }
});
$('hist-csv').addEventListener('click', () => {
    const head = ['Thời gian', 'Câu hỏi', 'Nhu cầu', 'Đáp án chuẩn', 'Model', 'B: kết quả', 'B: đáp án cuối', 'B: lý do', 'B: nguồn trích', 'B: số nghi tự nhẩm', 'B: số phép tính code', 'A: kết quả', 'A: đáp án cuối', 'Người hỏi'];
    const rows = CHATS.map(r => [fmtTime(r.createdAt), r.question, NEEDS[r.need]?.label || r.need, r.expected, r.model, VERDICT[r.b?.verdict] || (r.b?.error ? 'Lỗi' : ''), r.b?.final, r.b?.reason, (r.b?.cited || []).join('; '), (r.b?.suspicious || []).join('; '), r.b?.tools, r.a ? VERDICT[r.a.verdict] || (r.a.error ? 'Lỗi' : '') : '', r.a?.final || '', r.createdBy]);
    download(`uehnest-hoi-dap-${stamp()}.csv`, toCsv([head, ...rows]), 'text/csv');
});

/* ==================== 3. NHẬT KÝ LỖI AI KHÁC ==================== */
let shots = [], LOGS = [];
const logStatus = (t, err = false) => { $('log-status').textContent = t; $('log-status').classList.toggle('err', err); };
function setupLogForm() {
    if ($('log-tool').options.length) return;
    $('log-tool').innerHTML = AI_TOOLS.map(t => `<option>${esc(t)}</option>`).join('');
    $('log-types').innerHTML = ERROR_TYPES.map(t => `<label><input type="checkbox" name="etype" value="${esc(t)}"><span>${esc(t)}</span></label>`).join('');
    $('log-sev').innerHTML = SEVERITY.map((s, i) => `<label><input type="radio" name="sev" value="${esc(s)}" ${i === 1 ? 'checked' : ''}><span>${esc(s)}</span></label>`).join('');
    $('log-filter-tool').innerHTML = '<option value="">Mọi công cụ</option>' + AI_TOOLS.map(t => `<option>${esc(t)}</option>`).join('');
    $('log-filter-type').innerHTML = '<option value="">Mọi loại lỗi</option>' + ERROR_TYPES.map(t => `<option>${esc(t)}</option>`).join('');
}
$('log-tool').addEventListener('change', () => $('log-tool-other-wrap').classList.toggle('hidden', $('log-tool').value !== 'Khác'));

/* Nén ảnh về JPEG ≤ ~600KB, mỗi ảnh một document (Firestore giới hạn 1MB/document). */
async function compressImage(file) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw new Error(`Không đọc được ảnh ${file.name || ''}: file hỏng hoặc sai định dạng`); }
    try { return shrink(bmp); } finally { bmp.close(); } // trả bộ nhớ ngay, ảnh chụp màn hình có thể tới vài chục MB
}
function shrink(bmp) {
    let scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), q = 0.85, url = '';
    for (let k = 0; k < 8; k++) {
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
        url = c.toDataURL('image/jpeg', q);
        if (url.length <= 600000) return url;
        if (q > 0.55) q -= 0.15; else scale *= 0.8;
    }
    throw new Error('Ảnh quá lớn, không nén được');
}
async function addShots(files) {
    const ses = SESSION;
    for (const f of files) {
        if (shots.length >= 3) { logStatus('Tối đa 3 ảnh.', true); break; }
        if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { logStatus(`Bỏ qua ${f.name || 'một file'}: chỉ nhận ảnh PNG, JPG, WEBP.`, true); continue; }
        try { const s = await compressImage(f); if (ses !== SESSION) return; if (shots.length < 3) shots.push(s); } catch (e) { logStatus(e.message, true); }
    }
    renderThumbs();
}
function renderThumbs() { $('log-thumbs').innerHTML = shots.map((s, i) => `<span class="t"><img src="${s}" alt="Ảnh chụp ${i + 1}"><button type="button" data-rm="${i}" aria-label="Bỏ ảnh ${i + 1}">×</button></span>`).join(''); }
$('log-thumbs').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { shots.splice(Number(b.dataset.rm), 1); renderThumbs(); } });
$('log-shots').addEventListener('change', e => { addShots([...e.target.files]); e.target.value = ''; });
document.addEventListener('paste', e => {
    if (!USER || $('panel-log').classList.contains('hidden') || document.querySelector('dialog[open]')) return;
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); addShots(files); }
});
$('log-form').addEventListener('submit', async e => {
    e.preventDefault();
    const errorTypes = [...document.querySelectorAll('input[name=etype]:checked')].map(i => i.value);
    if (!errorTypes.length) return logStatus('Chọn ít nhất một loại lỗi.', true);
    $('log-save').disabled = true; logStatus('Đang lưu…');
    const ses = SESSION, store = STORE, pics = [...shots], id = newId(); // chép ra: dán/bỏ ảnh lúc đang lưu không làm lệch số ảnh
    try {
        const log = {
            id,
            tool: $('log-tool').value, toolOther: $('log-tool-other').value.trim(), modelVersion: $('log-model').value.trim(),
            files: $('log-files').value.split(',').map(s => s.trim()).filter(Boolean).slice(0, 20),
            prompt: $('log-prompt').value, aiOutput: $('log-output').value, expected: $('log-expected').value,
            errorTypes, severity: document.querySelector('input[name=sev]:checked')?.value || '', note: $('log-note').value,
            shotCount: pics.length, createdBy: USER.email,
        };
        await store.batch([{ put: 'ailog', obj: log }, ...pics.map((data, i) => ({ put: 'shots', obj: { id: `${id}_${i}`, logId: id, data } }))]);
        if (ses !== SESSION) return;
        $('log-form').reset(); shots = []; renderThumbs(); $('log-tool-other-wrap').classList.add('hidden');
        logStatus('Đã lưu vào nhật ký.'); loadLogs();
    } catch (err) { if (ses === SESSION) logStatus(err.message, true); }
    finally { $('log-save').disabled = false; }
});
const filteredLogs = () => LOGS.filter(l => (!$('log-filter-tool').value || l.tool === $('log-filter-tool').value) && (!$('log-filter-type').value || (l.errorTypes || []).includes($('log-filter-type').value)));
const toolName = l => l.tool === 'Khác' && l.toolOther ? l.toolOther : l.tool;
function renderLogs() {
    const list = filteredLogs();
    $('log-count').textContent = `· ${list.length}/${LOGS.length} mục`;
    $('log-table').innerHTML = list.length
        ? '<tr><th>Thời gian</th><th>Công cụ</th><th>Loại lỗi</th><th>Mức độ</th><th>Câu hỏi / ghi chú</th><th>Người ghi</th><th></th></tr>' + list.map(l => `<tr>
            <td style="white-space:nowrap">${fmtTime(l.createdAt)}</td>
            <td><b>${esc(toolName(l))}</b><div class="muted">${esc(l.modelVersion)}</div></td>
            <td>${(l.errorTypes || []).map(t => `<span class="chip info" style="margin:2px">${esc(t)}</span>`).join('')}</td>
            <td><span class="chip ${l.severity === 'Nặng' ? 'error' : l.severity === 'Vừa' ? 'warn' : 'info'}">${esc(l.severity)}</span></td>
            <td>${esc((l.prompt || l.note || '').slice(0, 160))}</td>
            <td class="muted">${esc(l.createdBy)}</td>
            <td style="white-space:nowrap"><button class="btn sm" type="button" data-log-view="${esc(l.id)}">Xem${l.shotCount ? ` (${l.shotCount} ảnh)` : ''}</button> <button class="btn sm danger" type="button" data-log-del="${esc(l.id)}">Xoá</button></td></tr>`).join('')
        : '<tr><td class="muted">Chưa có mục nào.</td></tr>';
}
async function loadLogs() {
    const ses = SESSION;
    try { const list = await STORE.list('ailog', { limit: LIMITS.ailog }); if (ses !== SESSION) return; LOGS = list; renderLogs(); moreRow(list, 'ailog'); }
    catch (e) { if (ses !== SESSION) return; $('log-table').innerHTML = `<tr><td class="status err">${esc(e.message)}</td></tr>`; }
}
['log-filter-tool', 'log-filter-type'].forEach(id => $(id).addEventListener('change', renderLogs));
$('log-reload').addEventListener('click', loadLogs);
$('log-table').addEventListener('click', async e => {
    const v = e.target.closest('[data-log-view]'), d = e.target.closest('[data-log-del]');
    if (v) {
        const l = LOGS.find(x => x.id === v.dataset.logView); if (!l) return;
        $('dlg-title').textContent = `${toolName(l)} · ${fmtTime(l.createdAt)}`;
        const field = (k, val) => val ? `<p style="margin:8px 0 2px" class="f">${k}</p><div class="src"><pre style="margin:0;white-space:pre-wrap">${esc(val)}</pre></div>` : '';
        $('dlg-body').innerHTML = field('File đã up', (l.files || []).join(', ')) + field('Câu hỏi', l.prompt) + field('Kết quả AI', l.aiOutput) + field('Đáp án đúng', l.expected) + field('Ghi chú', l.note) + `<div id="dlg-shots" class="muted">${l.shotCount ? 'Đang tải ảnh…' : ''}</div>`;
        $('dlg').showModal();
        if (l.shotCount) {
            const box = $('dlg-shots'); // mở mục khác thì khung này bị thay, ảnh về muộn không ghi nhầm chỗ
            const imgs = [];
            for (let i = 0; i < l.shotCount; i++) { try { const s = await STORE.get('shots', `${l.id}_${i}`); if (s && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s.data)) imgs.push(s.data); } catch { /* bỏ qua ảnh lỗi */ } }
            box.innerHTML = imgs.map((s, i) => `<img src="${esc(s)}" alt="Ảnh chụp ${i + 1}">`).join('') || 'Không tải được ảnh.';
        }
    }
    if (d && confirm('Xoá mục nhật ký này?')) {
        try {
            const l = LOGS.find(x => x.id === d.dataset.logDel);
            const id = d.dataset.logDel;
            await STORE.batch([{ del: 'ailog', id }, ...Array.from({ length: l?.shotCount || 0 }, (_, i) => ({ del: 'shots', id: `${id}_${i}` }))]);
            loadLogs();
        } catch (err) { logStatus(err.message, true); }
    }
});
$('log-csv').addEventListener('click', () => {
    const head = ['Thời gian', 'Công cụ', 'Model/phiên bản', 'File đã up', 'Loại lỗi', 'Mức độ', 'Câu hỏi', 'Kết quả AI', 'Đáp án đúng', 'Ghi chú', 'Số ảnh', 'Người ghi', 'ID'];
    const rows = filteredLogs().map(l => [fmtTime(l.createdAt), l.tool === 'Khác' && l.toolOther ? `Khác: ${l.toolOther}` : l.tool, l.modelVersion, (l.files || []).join('; '), (l.errorTypes || []).join('; '), l.severity, l.prompt, l.aiOutput, l.expected, l.note, l.shotCount, l.createdBy, l.id]);
    download(`uehnest-nhat-ky-loi-ai-${stamp()}.csv`, toCsv([head, ...rows]), 'text/csv');
});

/* ==================== TIỆN ÍCH ==================== */
function toCsv(rows) {
    const cell = v => {
        let s = v === null || v === undefined ? '' : String(v);
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // chặn công thức khi mở bằng Excel
        return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n');
}
let H2P = null;
function loadHtml2Pdf() {
    if (window.html2pdf) return Promise.resolve(window.html2pdf);
    if (!H2P) H2P = new Promise((ok, no) => {
        const s = Object.assign(document.createElement('script'), { src: 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js', integrity: 'sha384-Yv5O+t3uE3hunW8uyrbpPW3iw6/5/Y7HitWJBLgqfMoA36NogMmy+8wWZMpn3HWc', crossOrigin: 'anonymous', referrerPolicy: 'no-referrer' });
        s.onload = () => window.html2pdf ? ok(window.html2pdf) : no(new Error('thư viện PDF không chạy'));
        s.onerror = () => { H2P = null; no(new Error('không tải được thư viện PDF, kiểm tra mạng rồi thử lại')); };
        document.head.appendChild(s);
    });
    return H2P;
}
let MJ = null;
// MathJax vẽ công thức thành hình vector: chụp sang PDF không lệch như chữ KaTeX (Σ, cận trên/dưới).
function loadMathJax() {
    if (window.MathJax && window.MathJax.tex2svg) return Promise.resolve(window.MathJax);
    if (!MJ) MJ = new Promise((ok, no) => {
        window.MathJax = { tex: {}, svg: { fontCache: 'local' }, options: { enableAssistiveMml: false, enableMenu: false }, startup: { typeset: false } };
        const s = Object.assign(document.createElement('script'), { src: 'https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-svg.js', integrity: 'sha384-KKWa9jJ1MZvssLeOoXG6FiOAZfAgmzsIIfw8BXwI9+kYm0lPCbC6yTQPBC00F1/L', crossOrigin: 'anonymous', referrerPolicy: 'no-referrer' });
        s.onload = () => (window.MathJax && window.MathJax.startup && window.MathJax.startup.promise) ? window.MathJax.startup.promise.then(() => ok(window.MathJax), no) : no(new Error('MathJax không chạy'));
        s.onerror = () => { MJ = null; no(new Error('không tải được MathJax')); };
        document.head.appendChild(s);
    });
    return MJ;
}
const mathJaxAsKatex = mj => ({
    renderToString(tex, opt) {
        const display = !!(opt && opt.displayMode);
        let node = null;
        try { node = mj.tex2svg(tex, { display }); } catch { /* MathJax không vẽ được: dùng KaTeX */ }
        if (!node || node.querySelector('[data-mjx-error]') || !node.querySelector('svg')) {
            if (!window.katex) throw new Error('không vẽ được công thức'); // renderMarkdown sẽ in mã LaTeX thay thế
            return window.katex.renderToString(tex, opt);
        }
        node.querySelectorAll('mjx-assistive-mml').forEach(e => e.remove());
        return node.outerHTML;
    }
});
// Thư viện chụp không vẽ được SVG nằm trong chữ (dấu căn, ngoặc dài của KaTeX): đổi từng SVG thành ảnh cùng kích thước.
async function svgToImages(root) {
    const jobs = [...root.querySelectorAll('svg')].map(svg => {
        const r = svg.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        const c = svg.cloneNode(true);
        c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        c.setAttribute('width', r.width); c.setAttribute('height', r.height);
        c.querySelectorAll('path').forEach(pth => { if (!pth.getAttribute('fill')) pth.setAttribute('fill', '#1C1B1A'); });
        const img = new Image();
        img.width = r.width; img.height = r.height;
        const inMj = !!svg.closest('mjx-container');
        img.style.cssText = `display:${inMj ? 'inline-block' : 'block'};width:${r.width}px;height:${r.height}px;max-width:none;vertical-align:${inMj ? (svg.style.verticalAlign || 'middle') : 'baseline'}`;
        img.alt = '';
        const done = new Promise(ok => { img.onload = img.onerror = ok; });
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(c));
        svg.replaceWith(img);
        return done;
    }).filter(Boolean);
    await Promise.all(jobs);
}
// Chia bản in thành các đoạn cao tối đa PDF_PART_PX (khoảng 5 trang A4): ảnh mỗi đoạn ở tỉ lệ 2 dưới 16 triệu điểm ảnh,
// vừa giới hạn canvas của Safari/iPhone và không chạm giới hạn chiều cao của Chrome.
const PDF_PART_PX = 5000;
function splitSheet(sheet, host) {
    const md = sheet.querySelector('.md');
    const blocks = md ? [...md.children] : [];
    const head = [...sheet.children].filter(el => el !== md);
    const headH = head.reduce((h, el) => h + el.offsetHeight, 0);
    if (!md || sheet.offsetHeight <= PDF_PART_PX) return [sheet];
    const parts = [];
    let cur = null, used = 0;
    const open = () => {
        const p = document.createElement('div'); p.className = 'pdf-sheet';
        const m = document.createElement('div'); m.className = 'md'; p.appendChild(m);
        host.appendChild(p); parts.push(p); cur = m; used = 0;
    };
    open(); head.forEach(el => cur.parentNode.insertBefore(el, cur)); used = headH;
    for (const el of blocks) {
        const st = getComputedStyle(el);
        const h = el.offsetHeight + (parseFloat(st.marginTop) || 0) + (parseFloat(st.marginBottom) || 0);
        if (used > 0 && used + h > PDF_PART_PX && cur.children.length) open();
        cur.appendChild(el); used += h;
    }
    sheet.remove();
    return parts;
}
// Tải bản UEHNEST đã sửa thành PDF: công thức KaTeX được vẽ sẵn, nền trắng dù trang đang ở chế độ tối.
async function downloadPdf(btn) {
    if (!CUR || btn.disabled) return;
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Đang tạo PDF…';
    const host = document.createElement('div');
    host.className = 'pdf-host'; host.setAttribute('aria-hidden', 'true');
    const sheet = document.createElement('div');
    sheet.className = 'pdf-sheet';
    host.appendChild(sheet); document.body.appendChild(host);
    try {
        const [h2p, mj] = await Promise.all([loadHtml2Pdf(), loadMathJax().catch(() => null)]);
        const when = new Date().toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
        let body;
        if (mj) { setKatex(mathJaxAsKatex(mj)); try { body = renderMarkdown(curMd() || '').html; } finally { setKatex(window.katex); } }
        else body = renderMarkdown(curMd() || '').html;
        sheet.innerHTML = `<h1 class="pdf-title">${esc(baseName())}</h1><p class="pdf-meta">Bản đã sửa bởi UEHNEST${CUR.version === 'ai' ? ' (AI đọc lại)' : ''} · ${esc(when)}</p><div class="md">${body}</div>`;
        try { await document.fonts.ready; } catch { }
        await svgToImages(sheet);
        // Chụp cả bản một lần thì tấm ảnh quá cao: trình duyệt trả ảnh trắng (bản dài) hoặc lỗi (điện thoại).
        // Nên chụp từng đoạn khoảng 5 trang rồi ghép vào cùng một PDF.
        const parts = splitSheet(sheet, host);
        let job = h2p().set({
            margin: [12, 12, 14, 12],
            filename: `${baseName()}_UEHNEST.pdf`,
            image: { type: 'jpeg', quality: 0.92 },
            html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false, scrollX: 0, scrollY: 0 },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
            pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', 'p', 'li', 'h1', 'h2', 'h3', 'h4', 'pre', 'img', 'table', '.katex-display', 'mjx-container'] }
        }).from(parts[0]).toPdf();
        for (let i = 1; i < parts.length; i++) {
            const part = parts[i];
            job = job.get('pdf').then(pdf => { pdf.addPage(); }).from(part).toContainer().toCanvas().toPdf();
        }
        await job.save();
        fileStatus(`Đã tạo ${baseName()}_UEHNEST.pdf.`);
    } catch (err) {
        fileStatus('Không tạo được PDF: ' + (err && err.message ? err.message : err), true);
    } finally {
        host.remove(); btn.disabled = false; btn.textContent = label;
    }
}

function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function copyText(text, btn) {
    try { await navigator.clipboard.writeText(text); } catch {
        const t = Object.assign(document.createElement('textarea'), { value: text }); document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
    }
    if (btn) { const o = btn.textContent; btn.textContent = 'Đã sao chép'; setTimeout(() => { btn.textContent = o; }, 1400); }
}

if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__mentorTest = { renderMarkdown, analyze, toCsv, latexToPlain };
