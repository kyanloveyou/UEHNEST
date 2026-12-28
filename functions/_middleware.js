/**
 * UEHNEST — đường dẫn khó đoán cho các trang (Cloudflare Pages Functions).
 *
 * File trong repo giữ nguyên tên (ueh-dashboard.html, baocaomentor/), nhưng trên web:
 *   - Dashboard chỉ mở được ở  /dp2c64b1t9oetqwe
 *   - Trang mentor chỉ mở được ở /ef22f1y62zcs777r/
 *   - Đường cũ /ueh-dashboard(.html) chuyển về trang chủ; /baocaomentor trả 404.
 *   - Mã nguồn backend, README, CLAUDE.md, package.json, .env... không còn tải được từ web.
 *
 * Đổi đường dẫn chỉ làm trang khó đoán. Quyền xem dữ liệu vẫn do Firebase Auth +
 * Firestore rules quyết định, không phải do đường dẫn.
 */
const DASHBOARD_PATH = '/dp2c64b1t9oetqwe';
const MENTOR_PATH = '/ef22f1y62zcs777r';
// Gia sư AI, Ôn thi, Giảng lại của dashboard: file .js trong giasuai/ và thư viện dùng chung với trang mentor (baocaomentor/lib).
const TUTOR_FILE = /^\/giasuai\/([a-z]+\.js|lib\/[a-z]+\.js)$/;

// Thư mục chỉ để chứa mã nguồn / cấu hình, không bao giờ phục vụ ra web.
const BLOCKED_PREFIXES = ['/mentor-backend', '/m9-backend', '/functions', '/baocaomentor', '/.git', '/.claude', '/node_modules'];
// Tên file không phục vụ ra web ở bất kỳ thư mục nào.
const BLOCKED_FILE = /(^|\/)(readme\.md|claude\.md|package(-lock)?\.json|\.env[^/]*|\.gitignore|\.firebaserc|firebase\.json|firestore\.[^/]*|storage\.rules|[^/]*\.test\.js)$/i;

function notFound() {
  return new Response(
    '<!doctype html><meta charset="utf-8"><title>404</title><p style="font-family:sans-serif">Không tìm thấy trang.</p>',
    { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } },
  );
}

// Đường dẫn có thể "leo" ra ngoài thư mục: đoạn . hoặc .., dấu \, ký tự điều khiển (trình phân tích URL tự bỏ tab/xuống dòng),
// hoặc vẫn còn mã hoá sau khi đã giải mã một lần (%252e%252e → %2e%2e). File thật của web không có dạng nào trong số này.
function unsafePath(path) {
  return /[\\\u0000-\u001f\u007f]/.test(path) || /%(2e|2f|5c|25|0[0-9a-f]|1[0-9a-f])/i.test(path) || path.split('/').some((s) => s === '.' || s === '..');
}

function under(path, prefix) {
  const p = path.toLowerCase();
  return p === prefix || p.startsWith(prefix + '/');
}

async function fromAssets(env, request, assetPath) {
  const url = new URL(request.url);
  url.pathname = assetPath;
  const res = await env.ASSETS.fetch(new Request(url.toString(), request));
  const out = new Response(res.body, res);
  out.headers.set('x-robots-tag', 'noindex, nofollow, noarchive');
  return out;
}

/*
 * Mã phiên bản của trang mentor: băm nội dung app.js và mọi file nó import (dò tự động, không phải khai báo).
 * Trang được gửi kèm ./v-<mã>/app.js nên code đổi là địa chỉ đổi: trình duyệt tải bản mới ngay, không cần Ctrl+F5,
 * và không bao giờ ghép trang mới với file cũ còn trong bộ nhớ đệm.
 */
const ENTRY = '<script type="module" src="./app.js">';
// Tăng số này khi cần mọi trình duyệt bỏ file đã lưu dù code không đổi (2: gỡ file hỏng lưu lại trong lần deploy đầu tiên có mã).
const CACHE_ROUND = 2;
const VERSIONED = /^\/v-([0-9a-f]{12})(\/.+\.js)$/;
// Pages trả trang chủ (HTML, mã 200) cho đường dẫn không tồn tại.
const isHtml = (res) => /^text\/html/i.test(res.headers.get('content-type') || '');
async function computeVersion(env, origin) {
  const files = new Map();
  let queue = ['/baocaomentor/app.js'];
  while (queue.length) {
    const got = await Promise.all(queue.map(async (p) => {
      const res = await env.ASSETS.fetch(new Request(origin + p));
      if (!res.ok || isHtml(res)) throw new Error(`${p}: không có file`);
      return [p, await res.text()];
    }));
    got.forEach(([p, text]) => files.set(p, text));
    const next = got.flatMap(([p, text]) => [...text.matchAll(/^import\s[^'"]*['"](\.{1,2}\/[^'"]+)['"]/gm)].map((m) => new URL(m[1], origin + p).pathname));
    queue = [...new Set(next)].filter((p) => !files.has(p));
  }
  const all = [...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, text]) => p + '\n' + text).join('\n');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(CACHE_ROUND + '\n' + all));
  return [...new Uint8Array(hash)].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Mỗi lần deploy có env.ASSETS mới nên chỉ cần tính một lần. Lỗi thì trả null (trang chạy như cũ) và lần sau tính lại.
const versions = new WeakMap();
function mentorVersion(env, origin) {
  if (!versions.has(env.ASSETS)) {
    versions.set(env.ASSETS, computeVersion(env, origin).catch((e) => { console.error('mentorVersion', e); versions.delete(env.ASSETS); return null; }));
  }
  return versions.get(env.ASSETS);
}

async function mentorPage(env, request, url) {
  // Bỏ If-None-Match: HTML gốc có thể không đổi trong khi mã phiên bản đã đổi.
  const headers = new Headers(request.headers);
  for (const h of ['if-none-match', 'if-modified-since', 'range']) headers.delete(h);
  const [res, version] = await Promise.all([
    fromAssets(env, new Request(request.url, { method: 'GET', headers }), '/baocaomentor/'),
    mentorVersion(env, url.origin),
  ]);
  if (!res.ok) return res;
  const html = await res.text();
  const out = new Response(request.method === 'HEAD' ? null : version ? html.replace(ENTRY, ENTRY.replace('./', `./v-${version}/`)) : html, res);
  for (const h of ['etag', 'last-modified', 'content-length']) out.headers.delete(h);
  out.headers.set('cache-control', 'no-cache');
  return out;
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { return notFound(); }
  if (unsafePath(path)) return notFound();
  path = path.replace(/\/{2,}/g, '/');

  // Dashboard ở đường mới.
  if (path === DASHBOARD_PATH || path === DASHBOARD_PATH + '/') {
    return fromAssets(env, request, '/ueh-dashboard');
  }

  // Trang mentor ở đường mới; file con (app.js, lib/...) ánh xạ sang baocaomentor/.
  if (path === MENTOR_PATH) {
    return Response.redirect(new URL(MENTOR_PATH + '/' + url.search, url).toString(), 308);
  }
  if (path.startsWith(MENTOR_PATH + '/')) {
    const [, version, file] = VERSIONED.exec(path.slice(MENTOR_PATH.length)) || [];
    const rest = file || path.slice(MENTOR_PATH.length); // bắt đầu bằng "/"
    if (!file && /^\/v-/i.test(rest)) return notFound(); // địa chỉ có mã chỉ dùng cho file .js
    if (BLOCKED_FILE.test(rest) || rest.toLowerCase().startsWith('/test/')) return notFound();
    const page = rest === '/' && (request.method === 'GET' || request.method === 'HEAD');
    const res = page ? await mentorPage(env, request, url) : await fromAssets(env, request, '/baocaomentor' + rest);
    // File code không có thật: báo 404, đừng để trình duyệt lưu một trang HTML dưới tên file .js.
    if (/\.js$/i.test(rest) && isHtml(res)) return notFound();
    // Đúng lúc đang deploy, máy chủ cũ có thể nhận địa chỉ của bản mới (hoặc ngược lại): không cho lưu lại.
    if (version && version !== await mentorVersion(env, url.origin)) res.headers.set('cache-control', 'no-store');
    // Trang mentor không được nhúng vào trang khác (chống lừa bấm), trình duyệt không tự đoán kiểu file.
    res.headers.set('content-security-policy', "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
    res.headers.set('x-frame-options', 'DENY');
    res.headers.set('x-content-type-options', 'nosniff');
    res.headers.set('referrer-policy', 'no-referrer');
    return res;
  }

  if (under(path, '/giasuai')) {
    const file = TUTOR_FILE.exec(path)?.[1];
    if (!file) return notFound();
    const res = await fromAssets(env, request, file.startsWith('lib/') ? '/baocaomentor/' + file : path);
    if (isHtml(res)) return notFound();
    // Không lưu lại: sau mỗi lần deploy không bao giờ ghép file mới với file cũ.
    res.headers.set('cache-control', 'no-store');
    return res;
  }

  // Đường cũ của dashboard: đưa về trang chủ (trang chủ tự chuyển sang đường mới).
  if (/^\/ueh-dashboard(\.html)?\/?$/i.test(path)) {
    return Response.redirect(new URL('/' + url.search, url).toString(), 302);
  }

  if (BLOCKED_PREFIXES.some((p) => under(path, p)) || BLOCKED_FILE.test(path)) {
    return notFound();
  }

  return next();
}
