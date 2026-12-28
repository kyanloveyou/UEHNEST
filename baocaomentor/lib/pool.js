import { sourceTooLong, newId } from './store.js';
import { subjectToSources } from './library.js';

export const POOL_ADMIN = 'khaianhxuanai@khaidayyhub.com';
export const COMMON = 'Dùng chung mọi môn';
export const isPoolAdmin = user => String(user?.email || '').toLowerCase() === POOL_ADMIN;

export const POOL_RULES = `    match /examPool/{id} {
      function isOwner() { return request.auth != null && request.auth.token.get('email', '').lower() == '${POOL_ADMIN}'; }
      allow read: if isOwner() || (request.auth != null && resource.data.published == true);
      allow create, update: if isOwner()
        && request.resource.data.title is string && request.resource.data.subject is string
        && request.resource.data.content is string && request.resource.data.published is bool;
      allow delete: if isOwner();
    }`;

export function createPool(F, db) {
    const col = () => F.collection(db, 'examPool');
    const rows = snap => snap.docs.map(d => ({ ...d.data(), id: d.id })).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return {
        async forSubject(subject) {
            return rows(await F.getDocs(F.query(col(), F.where('published', '==', true), F.where('subject', 'in', [...new Set([subject, COMMON])].filter(Boolean)))));
        },
        async all() { return rows(await F.getDocs(col())); },
        async put(item) {
            const title = String(item.title || '').trim(), content = String(item.content || '');
            if (!title) throw new Error('Chưa đặt tên bộ đề.');
            if (!content.replace(/<!--[\s\S]*?-->/g, '').trim()) throw new Error('Bộ đề chưa có nội dung.');
            const tooLong = sourceTooLong(content);
            if (tooLong) throw new Error(tooLong);
            const now = Date.now(), id = item.id || newId();
            const data = { title, content, subject: item.subject || COMMON, source: String(item.source || '').trim(), published: !!item.published, createdAt: item.createdAt || now, updatedAt: now };
            await F.setDoc(F.doc(db, 'examPool', id), data);
            return { ...data, id };
        },
        async del(id) { await F.deleteDoc(F.doc(db, 'examPool', id)); },
    };
}

export function gatherSources({ useBank, useMine, subject, subjectData, pool = [], mine = [] }) {
    const out = [];
    if (useBank) {
        out.push(...pool.map(p => ({ id: `pool:${p.id}`, title: p.title, source: `Ngân hàng đề UEHNEST${p.source ? ` — ${p.source}` : ''}`, content: p.content })));
        if (subject) out.push(...subjectToSources(subject, subjectData));
    }
    if (useMine) out.push(...mine.filter(m => m.on !== false).map(m => ({ id: `mine:${m.id}`, title: m.title, source: 'Tài liệu của bạn', content: m.content })));
    return out.filter(s => String(s.content || '').trim());
}
