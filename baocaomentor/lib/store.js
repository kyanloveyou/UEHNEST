/*
 * Nơi lưu dữ liệu của trang mentor (thư viện nguồn, lịch sử hỏi đáp, nhật ký lỗi AI khác).
 *  - Firestore: mentorLab/root/{collection}/{id} — dùng chung cả nhóm, cần dán rules (xem RULES_SNIPPET).
 *  - Khi rules chưa cho phép (permission-denied): lưu tạm trong IndexedDB của trình duyệt này.
 * Gói Spark miễn phí dùng được cả hai cách, không cần Cloud Functions.
 */

export const RULES_SNIPPET = `    // UEHNEST — trang /baocaomentor (dán vào trong khối match /databases/{database}/documents { ... })
    match /mentorLab/{document=**} {
      allow read, write: if request.auth != null
        && request.auth.token.email in [
          'khaianhxuanai@khaidayyhub.com'
          // , 'idmentor@khaidayyhub.com'   ← thêm tài khoản mentor khác ở đây
        ];
    }`;

/* Firestore giới hạn 1.048.576 byte mỗi document và tính theo UTF-8: chữ Việt có dấu chiếm 2–3 byte. Chừa chỗ cho tiêu đề, nguồn... */
export const MAX_SOURCE_BYTES = 900000;
const utf8Bytes = s => new TextEncoder().encode(String(s ?? '')).length;
/* Câu báo lỗi nếu nội dung quá dài, null nếu lưu được. */
export function sourceTooLong(content) {
    const n = utf8Bytes(content);
    if (n <= MAX_SOURCE_BYTES) return null;
    const kb = v => Math.round(v / 1000).toLocaleString('vi-VN');
    return `Nội dung quá dài: ${kb(n)} KB, mỗi nguồn tối đa ${kb(MAX_SOURCE_BYTES)} KB. Hãy tách thành ít nhất ${Math.ceil(n / MAX_SOURCE_BYTES)} nguồn (vd theo chương).`;
}

const stamped = obj => { const now = Date.now(); return { ...obj, id: obj.id || newId(), updatedAt: now, createdAt: obj.createdAt || now }; };

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function createFirestoreStore(F, db) {
    const col = name => F.collection(db, 'mentorLab', 'root', name);
    const ref = (name, id) => F.doc(db, 'mentorLab', 'root', name, id);
    return {
        mode: 'cloud',
        async probe() { await F.getDocs(F.query(col('sources'), F.limit(1))); },
        async list(name, { limit = 300 } = {}) {
            const snap = await F.getDocs(F.query(col(name), F.orderBy('updatedAt', 'desc'), F.limit(limit)));
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        },
        async get(name, id) { const s = await F.getDoc(ref(name, id)); return s.exists() ? { id: s.id, ...s.data() } : null; },
        async put(name, obj) {
            const id = obj.id || newId();
            const data = { ...obj, id, updatedAt: Date.now() };
            if (!obj.createdAt) data.createdAt = data.updatedAt;
            await F.setDoc(ref(name, id), data);
            return data;
        },
        async del(name, id) { await F.deleteDoc(ref(name, id)); },
        /* Ghi/xoá nhiều mục cùng lúc: hoặc xong hết, hoặc không có gì thay đổi. ops: [{ put: tên, obj }, { del: tên, id }] */
        async batch(ops) {
            const b = F.writeBatch(db);
            for (const o of ops) { if (o.put) { const data = stamped(o.obj); b.set(ref(o.put, data.id), data); } else b.delete(ref(o.del, o.id)); }
            await b.commit();
        },
    };
}

export function createLocalStore(dbName = 'uehnest_mentor') {
    const NAMES = ['sources', 'chats', 'ailog', 'shots'];
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((resolve, reject) => {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => NAMES.forEach(n => { if (!req.result.objectStoreNames.contains(n)) req.result.createObjectStore(n, { keyPath: 'id' }); });
        // Trang mở ở tab khác nâng cấp hoặc trình duyệt đóng kho: bỏ kết nối cũ, lần sau mở lại.
        req.onsuccess = () => { const db = req.result; db.onversionchange = () => { db.close(); dbp = null; }; db.onclose = () => { dbp = null; }; resolve(db); };
        req.onerror = () => reject(req.error || new Error('Trình duyệt chặn IndexedDB'));
        req.onblocked = () => reject(new Error('Kho dữ liệu đang bị tab khác giữ, hãy đóng các tab UEHNEST khác rồi thử lại'));
    }).catch(e => { dbp = null; throw e; }));
    const tx = async (name, mode, fn) => {
        const db = await open();
        return new Promise((resolve, reject) => {
            const t = db.transaction(name, mode);
            const r = fn(t.objectStore(name));
            t.oncomplete = () => resolve(r?.result);
            t.onerror = t.onabort = () => reject(t.error || new Error('Không lưu được'));
        });
    };
    return {
        mode: 'local',
        async probe() { await open(); },
        async list(name, { limit = 300 } = {}) {
            const all = await tx(name, 'readonly', s => s.getAll());
            return (all || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, limit);
        },
        async get(name, id) { return (await tx(name, 'readonly', s => s.get(id))) || null; },
        async put(name, obj) {
            const id = obj.id || newId();
            const data = { ...obj, id, updatedAt: Date.now() };
            if (!obj.createdAt) data.createdAt = data.updatedAt;
            await tx(name, 'readwrite', s => s.put(data));
            return data;
        },
        async del(name, id) { await tx(name, 'readwrite', s => s.delete(id)); },
        async batch(ops) {
            const db = await open();
            await new Promise((resolve, reject) => {
                const t = db.transaction([...new Set(ops.map(o => o.put || o.del))], 'readwrite');
                t.oncomplete = () => resolve();
                t.onerror = t.onabort = () => reject(t.error || new Error('Không lưu được'));
                try { for (const o of ops) { if (o.put) t.objectStore(o.put).put(stamped(o.obj)); else t.objectStore(o.del).delete(o.id); } }
                catch (e) { reject(e); t.abort(); } // lỗi giữa chừng: huỷ cả những mục đã ghi trước đó
            });
        },
    };
}
