const ENT = Object.assign(Object.create(null), { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" });
export const MAX_DEPTH = 256;
export function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
        if (e[0] === '#') {
            const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            if (cp < 32 && ![9, 10, 13].includes(cp) || cp >= 0xD800 && cp <= 0xDFFF) return '';
            return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
        }
        return ENT[e] ?? m;
    });
}

export function parseXml(src) {
    const root = { name: '#root', attrs: {}, children: [] };
    const stack = [root];
    const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE(?:[^>[]|\[[^\]]*\])*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(src))) {
        const top = stack[stack.length - 1];
        if (m[1] !== undefined) top.children.push(m[1]);
        else if (m[2]) {
            for (let k = stack.length - 1; k > 0; k--) if (stack[k].name === m[2]) { stack.length = k; break; }
        } else if (m[3]) {
            const attrs = Object.create(null);
            for (const a of (m[4] || '').matchAll(/([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? '');
            const node = { name: m[3], attrs, children: [] };
            top.children.push(node);
            if (!m[5]) stack.push(node);
            if (stack.length > MAX_DEPTH) throw new Error('File Word lồng quá nhiều lớp, không đọc được. Hãy mở bằng Word rồi lưu lại.');
        } else if (m[6] !== undefined && stack.length > 1) {
            top.children.push(decodeEntities(m[6]));
        }
    }
    return root;
}

export const kids = (n, name) => (n?.children || []).filter(c => typeof c !== 'string' && (!name || c.name === name));
export const kid = (n, name) => (n?.children || []).find(c => typeof c !== 'string' && c.name === name) || null;
export function find(n, name) {
    if (!n || typeof n === 'string') return null;
    for (const c of n.children) {
        if (typeof c === 'string') continue;
        if (c.name === name) return c;
        const r = find(c, name);
        if (r) return r;
    }
    return null;
}
export function findAll(n, name, out = []) {
    if (!n || typeof n === 'string') return out;
    for (const c of n.children) {
        if (typeof c === 'string') continue;
        if (c.name === name) out.push(c);
        findAll(c, name, out);
    }
    return out;
}
export const textOf = n => !n ? '' : typeof n === 'string' ? n : n.children.map(textOf).join('');
export const attr = (n, name) => n?.attrs?.[name];
