const DASHBOARD_PATH = '/dp2c64b1t9oetqwe';
const MENTOR_PATH = '/ef22f1y62zcs777r';
const TUTOR_FILE = /^\/giasuai\/([a-z]+\.js|lib\/[a-z]+\.js)$/;

const BLOCKED_PREFIXES = ['/mentor-backend', '/m9-backend', '/functions', '/baocaomentor', '/.git', '/.claude', '/.wrangler', '/node_modules'];
const BLOCKED_FILE = /(^|\/)(readme\.md|claude\.md|package(-lock)?\.json|\.env[^/]*|\.gitignore|\.firebaserc|firebase\.json|firestore\.[^/]*|storage\.rules|[^/]*\.test\.js|[^/]*\.sqlite(-shm|-wal)?|wrangler\.toml)\/?$/i;

const CDNS = 'https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://www.gstatic.com';
const ENFORCED_CSP = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'";
const TRIAL_CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${CDNS} https://cdn.tailwindcss.com https://apis.google.com https://www.google.com`,
  `style-src 'self' 'unsafe-inline' ${CDNS} https://fonts.googleapis.com`,
  `font-src 'self' data: ${CDNS} https://fonts.gstatic.com`,
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.cloudfunctions.net https://*.firebasestorage.app https://cdn.jsdelivr.net",
  'frame-src https://*.firebaseapp.com https://accounts.google.com https://www.google.com',
  "form-action 'self'",
  ENFORCED_CSP,
].join('; ');
const SECURITY_HEADERS = {
  'content-security-policy': ENFORCED_CSP,
  'content-security-policy-report-only': TRIAL_CSP,
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(), payment=(), usb=()',
};
function secured(res) {
  const out = new Response(res.body, res);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) out.headers.set(name, value);
  return out;
}

function notFound() {
  return new Response(
    '<!doctype html><meta charset="utf-8"><title>404</title><p style="font-family:sans-serif">Không tìm thấy trang.</p>',
    { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } },
  );
}

function maintenance() {
  return new Response(
    '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="20"><title>404 | UEHNEST đang cập nhật</title><body style="font-family:sans-serif;max-width:32rem;margin:20vh auto;padding:0 24px;line-height:1.6"><h1>404</h1><p>UEHNEST đang cập nhật trong vài phút. Trang này sẽ tự mở lại, tiến độ học của bạn vẫn còn.</p>',
    { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'clear-site-data': '"cache"', 'x-robots-tag': 'noindex' } },
  );
}

function unsafePath(path) {
  return /[\\%\u0000-\u001f\u007f]/.test(path) || path.split('/').some((s) => s === '.' || s === '..');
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

const ENTRY = '<script type="module" src="./app.js">';
const CACHE_ROUND = 2;
const VERSIONED = /^\/v-([0-9a-f]{12})(\/.+\.js)$/;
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
const versions = new WeakMap();
function mentorVersion(env, origin) {
  if (!versions.has(env.ASSETS)) {
    versions.set(env.ASSETS, computeVersion(env, origin).catch((e) => { console.error('mentorVersion', e); versions.delete(env.ASSETS); return null; }));
  }
  return versions.get(env.ASSETS);
}

async function mentorPage(env, request, url) {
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
  return secured(await route(context));
}

async function route(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  if (url.hostname === 'www.uehnest.id.vn') {
    url.protocol = 'https:';
    url.hostname = 'uehnest.id.vn';
    return Response.redirect(url.toString(), 301);
  }
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { return notFound(); }
  if (unsafePath(path)) return notFound();
  path = path.replace(/\/{2,}/g, '/');

  if (path === DASHBOARD_PATH || path === DASHBOARD_PATH + '/') {
    return maintenance();
  }

  if (path === MENTOR_PATH) {
    return Response.redirect(new URL(MENTOR_PATH + '/' + url.search, url).toString(), 308);
  }
  if (path.startsWith(MENTOR_PATH + '/')) {
    const [, version, file] = VERSIONED.exec(path.slice(MENTOR_PATH.length)) || [];
    const rest = file || path.slice(MENTOR_PATH.length);
    if (!file && /^\/v-/i.test(rest)) return notFound();
    if (BLOCKED_FILE.test(rest) || rest.toLowerCase().startsWith('/test/')) return notFound();
    const page = rest === '/' && (request.method === 'GET' || request.method === 'HEAD');
    const res = page ? await mentorPage(env, request, url) : await fromAssets(env, request, '/baocaomentor' + rest);
    if (/\.js$/i.test(rest) && isHtml(res)) return notFound();
    if (version && version !== await mentorVersion(env, url.origin)) res.headers.set('cache-control', 'no-store');
    return res;
  }

  if (under(path, '/giasuai')) {
    const file = TUTOR_FILE.exec(path)?.[1];
    if (!file) return notFound();
    const res = await fromAssets(env, request, file.startsWith('lib/') ? '/baocaomentor/' + file : path);
    if (isHtml(res)) return notFound();
    res.headers.set('cache-control', 'no-store');
    return res;
  }

  if (/^\/ueh-dashboard(\.html)?\/?$/i.test(path)) {
    return Response.redirect(new URL('/' + url.search, url).toString(), 301);
  }

  if (BLOCKED_PREFIXES.some((p) => under(path, p)) || BLOCKED_FILE.test(path)) {
    return notFound();
  }

  return next();
}
