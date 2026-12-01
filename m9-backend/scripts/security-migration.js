/**
 * UEHNEST — Dọn dữ liệu sau bản vá bảo mật. Chạy 1 lần bằng quyền Admin SDK.
 *
 *   cd m9-backend
 *   GOOGLE_APPLICATION_CREDENTIALS=/duong/dan/service-account.json node scripts/security-migration.js          # chạy thử (chỉ báo cáo)
 *   GOOGLE_APPLICATION_CREDENTIALS=/duong/dan/service-account.json node scripts/security-migration.js --apply  # ghi thật
 *
 * Việc làm:
 *  1. Xóa trường geminiApiKey còn sót trong mọi hồ sơ (users/{uid}/profile/info).
 *  2. registeredUsers: xóa mọi trường ngoài [exists, username, email, uid] (vd. mật khẩu thô cũ), bổ sung uid.
 *  3. tempAdmins: bổ sung uid người được cấp (rules mới bắt buộc uid khớp).
 *  4. documents: link tài liệu Premium chuyển vào documents/{id}/secret/main; băm urlKey.
 *  5. kdUnlocked cũ trong hồ sơ → tạo users/{uid}/unlocks/{docId}.
 *  6. Gắn custom claim admin=true cho tài khoản Admin chính.
 */
const admin = require('firebase-admin');
admin.initializeApp();
const { getFirestore, FieldValue: FV } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const db = getFirestore();

const APPLY = process.argv.includes('--apply');
const APP_ID = process.env.M9_APP_ID || '1:391963324847:web:0f2a0f49af7710f67a3f5a';
const MAIN_ADMIN_EMAIL = 'khaianhxuanai@khaidayyhub.com';
const base = `artifacts/${APP_ID}`;
const pub = col => db.collection(`${base}/public/data/${col}`);
const REG_FIELDS = ['exists', 'username', 'email', 'uid'];
const subjectCode = s => String(s || '').trim().replace(/[\/.\s]+/g, '_');
// Giống hệt hàm cyrb53 trong ueh-dashboard.html
const cyrb53 = (str, seed = 0) => {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
};

let writer = null, writes = 0;
const log = (...a) => console.log(APPLY ? '[GHI]' : '[THỬ]', ...a);
async function write(fn) { writes++; if (APPLY) await fn(writer); }
async function uidByEmail(email) { try { return (await getAuth().getUserByEmail(email)).uid; } catch { return null; } }

async function main() {
  writer = db.bulkWriter();

  // 1. geminiApiKey
  const users = await db.collection(`${base}/users`).listDocuments();
  for (const u of users) {
    const ref = u.collection('profile').doc('info'), s = await ref.get();
    if (!s.exists) continue;
    const p = s.data();
    if ('geminiApiKey' in p) { log('Xóa geminiApiKey của', u.id); await write(w => w.update(ref, { geminiApiKey: FV.delete() })); }
    // 5. kdUnlocked → unlocks
    for (const docId of Object.keys(p.kdUnlocked || {})) {
      const uRef = u.collection('unlocks').doc(docId);
      if (!(await uRef.get()).exists) { log('Tạo unlock', u.id, docId); await write(w => w.set(uRef, { at: Number(p.kdUnlocked[docId]) || Date.now(), price: 0, legacy: true })); }
    }
  }

  // 2. registeredUsers
  const regs = await pub('registeredUsers').get(), regUid = {};
  for (const s of regs.docs) {
    const d = s.data(), extra = Object.keys(d).filter(k => !REG_FIELDS.includes(k)), patch = {};
    if (extra.length) { log('registeredUsers/' + s.id, 'xóa trường thừa:', extra.join(', ')); extra.forEach(k => { patch[k] = FV.delete(); }); }
    let uid = d.uid || await uidByEmail(d.email || `${s.id}@khaidayyhub.com`);
    if (uid && !d.uid) { log('registeredUsers/' + s.id, 'gắn uid', uid); patch.uid = uid; }
    if (!uid) console.warn('  ⚠ registeredUsers/' + s.id + ': không tìm thấy tài khoản Auth tương ứng');
    regUid[s.id] = uid;
    if (Object.keys(patch).length) await write(w => w.update(s.ref, patch));
  }

  // 3. tempAdmins
  const grants = await pub('tempAdmins').get();
  for (const s of grants.docs) {
    if (s.data().uid) continue;
    const uid = regUid[s.id] || await uidByEmail(`${s.id}@khaidayyhub.com`);
    if (uid) { log('tempAdmins/' + s.id, 'gắn uid', uid); await write(w => w.update(s.ref, { uid })); }
    else console.warn('  ⚠ tempAdmins/' + s.id + ': không xác định được uid — quyền này sẽ không còn hiệu lực, hãy cấp lại.');
  }

  // 4. documents
  const docs = await pub('documents').get();
  for (const s of docs.docs) {
    const d = s.data(), patch = {};
    if (d.urlKey && !String(d.urlKey).startsWith('h:')) patch.urlKey = 'h:' + cyrb53(String(d.urlKey));
    if (d.premium && d.url) {
      log('documents/' + s.id, 'chuyển link Premium vào secret');
      await write(w => w.set(s.ref.collection('secret').doc('main'), { url: d.url, subjectCode: subjectCode(d.subject) }));
      patch.url = FV.delete();
    }
    if (Object.keys(patch).length) { if (patch.urlKey) log('documents/' + s.id, 'băm urlKey'); await write(w => w.update(s.ref, patch)); }
  }

  // 6. custom claim Admin chính
  try {
    const u = await getAuth().getUserByEmail(MAIN_ADMIN_EMAIL);
    if (!(u.customClaims && u.customClaims.admin === true)) {
      log('Gắn custom claim admin=true cho', MAIN_ADMIN_EMAIL);
      writes++; if (APPLY) await getAuth().setCustomUserClaims(u.uid, Object.assign({}, u.customClaims, { admin: true, role: 'main_admin' }));
    }
  } catch (e) { console.warn('  ⚠ Không tìm thấy tài khoản Admin chính:', e.message); }

  await writer.close();
  console.log(`\nXong. ${writes} thao tác ${APPLY ? 'đã ghi' : 'sẽ ghi (chạy lại với --apply để ghi thật)'}.`);
}
main().catch(e => { console.error(e); process.exit(1); });
