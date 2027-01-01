import { test, before, beforeEach, after } from 'node:test';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, query, where, serverTimestamp, setLogLevel } from 'firebase/firestore';

setLogLevel('silent');
const APP = '1:391963324847:web:0f2a0f49af7710f67a3f5a';
const HOUR = 3600000;
let env, main, admin, mod, alice, bob, student, gmail, unverified, fakeOwner, twin;

const as = (uid, email, extra = {}) => env.authenticatedContext(uid, { email, ...extra }).firestore();
const data = (db, ...p) => doc(db, 'artifacts', APP, 'public', 'data', ...p);
const list = (db, name) => collection(db, 'artifacts', APP, 'public', 'data', name);
const mine = (db, uid, ...p) => doc(db, 'artifacts', APP, 'users', uid, ...p);
const seed = fn => env.withSecurityRulesDisabled(c => fn(c.firestore()));
const newDoc = (uid, more = {}) => ({ title: 'Đề', url: 'https://a.vn/x', subject: 'Vi mô', teacher: '', type: 'Đề thi', note: '', premium: false, price: 0, uid, authorName: 'A', status: 'pending', verified: false, rewardClaimed: false, ratings: {}, flags: {}, flagsResetAt: 0, urlKey: 'a', titleKey: 'de', createdAt: serverTimestamp(), ...more });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'khaidayy-hub', firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 } });
});
after(() => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  main = as('main', 'khaianhxuanai@khaidayyhub.com');
  admin = as('adm', 'sep@khaidayyhub.com');
  mod = as('mod', 'mod1@khaidayyhub.com');
  alice = as('alice', 'alice@khaidayyhub.com');
  bob = as('bob', 'bob@khaidayyhub.com');
  student = as('sv', 'an.nguyen@st.ueh.edu.vn', { email_verified: true });
  gmail = as('gm', 'alice@gmail.com', { email_verified: true });
  unverified = as('uv', 'khach@st.ueh.edu.vn', { email_verified: false });
  fakeOwner = as('fo', 'khaianhxuanai@st.ueh.edu.vn', { email_verified: true });
  twin = as('tw', 'mod1@st.ueh.edu.vn', { email_verified: true });
  await seed(async db => {
    await setDoc(data(db, 'tempAdmins', 'sep'), { uid: 'adm', role: 'admin', expiresAt: Date.now() + HOUR });
    await setDoc(data(db, 'tempAdmins', 'mod1'), { uid: 'mod', role: 'mod', expiresAt: Date.now() + HOUR });
    await setDoc(data(db, 'documents', 'd1'), newDoc('alice', { status: 'approved' }));
    await setDoc(data(db, 'documents', 'cho'), newDoc('alice'));
    await setDoc(data(db, 'kdGifts', 'g1'), { to: 'alice', amount: 100, msg: '', by: 'x', claimed: false, createdAt: 1 });
    await setDoc(data(db, 'kdDrops', 'current'), { title: 'T', reward: 5, total: 2, remaining: 2, claimed: {}, host: 'x', expireAt: Date.now() + HOUR });
    await setDoc(data(db, 'subjects', 'Vi mô'), { chapters: [] });
  });
});

test('chiếm quyền admin bằng email trùng phần đầu bị chặn', async () => {
  for (const db of [fakeOwner, as('x', 'khaianhxuanai@gmail.com', { email_verified: true })]) {
    await assertFails(setDoc(data(db, 'tempAdmins', 'bob'), { uid: 'bob', role: 'admin', expiresAt: Date.now() + HOUR }));
    await assertFails(getDocs(list(db, 'registeredUsers')));
    await assertFails(setDoc(doc(db, 'examPool', 'p'), { title: 't' }));
    await assertFails(getDocs(collection(db, 'mentorLab', 'root', 'chats')));
  }
});

test('tài khoản khác miền trùng tên với mod không nhận được quyền mod', async () => {
  await assertFails(setDoc(data(twin, 'subjects', 'Luật'), { chapters: [] }));
  await assertSucceeds(setDoc(data(mod, 'subjects', 'Luật'), { chapters: [] }));
});

test('quyền hết hạn hoặc thiếu uid thì mất tác dụng', async () => {
  await seed(async db => {
    await setDoc(data(db, 'tempAdmins', 'alice'), { role: 'admin', expiresAt: Date.now() + HOUR });
    await setDoc(data(db, 'tempAdmins', 'bob'), { uid: 'bob', role: 'admin', expiresAt: Date.now() - 1 });
  });
  for (const db of [alice, bob]) await assertFails(setDoc(data(db, 'subjects', 'Luật'), { chapters: [] }));
});

test('chỉ admin chính cấp và thu hồi quyền', async () => {
  const grant = { uid: 'bob', grantedBy: 'x', role: 'mod', durationText: '1 giờ', grantedAt: 1, expiresAt: Date.now() + HOUR };
  await assertSucceeds(setDoc(data(main, 'tempAdmins', 'bob'), grant));
  for (const db of [admin, mod, bob, alice]) await assertFails(setDoc(data(db, 'tempAdmins', 'bob'), { ...grant, role: 'admin' }));
  await assertFails(setDoc(data(main, 'tempAdmins', 'bob'), { ...grant, uid: '' }));
  await assertSucceeds(getDoc(data(bob, 'tempAdmins', 'bob')));
  await assertFails(getDoc(data(alice, 'tempAdmins', 'bob')));
  await assertFails(getDocs(list(admin, 'tempAdmins')));
  await assertSucceeds(deleteDoc(data(main, 'tempAdmins', 'bob')));
});

test('email lạ hoặc chưa xác minh không vào được dữ liệu', async () => {
  for (const db of [gmail, unverified, env.unauthenticatedContext().firestore()]) {
    await assertFails(getDocs(list(db, 'subjects')));
    await assertFails(getDocs(list(db, 'documents')));
  }
  await assertSucceeds(getDocs(list(student, 'subjects')));
});

test('danh bạ tài khoản: chỉ ghi được mục của mình, không đọc được cả danh sách', async () => {
  await assertSucceeds(setDoc(data(alice, 'registeredUsers', 'alice'), { exists: true, username: 'alice', uid: 'alice' }, { merge: true }));
  await assertSucceeds(setDoc(data(student, 'registeredUsers', 'annguyen'), { exists: true, username: 'annguyen', email: 'an.nguyen@st.ueh.edu.vn', uid: 'sv' }, { merge: true }));
  await assertFails(setDoc(data(alice, 'registeredUsers', 'bob'), { exists: true, username: 'bob', uid: 'alice' }));
  await assertFails(setDoc(data(as('al2', 'alice@st.ueh.edu.vn', { email_verified: true }), 'registeredUsers', 'alice'), { exists: true, username: 'alice', uid: 'al2' }, { merge: true }));
  await assertFails(getDocs(list(alice, 'registeredUsers')));
  await assertFails(getDoc(data(bob, 'registeredUsers', 'alice')));
  await assertSucceeds(getDocs(list(mod, 'registeredUsers')));
});

test('tài khoản cũ chưa có uid được nhận lại đúng chủ', async () => {
  await seed(async db => {
    await setDoc(data(db, 'registeredUsers', 'alice'), { exists: true, username: 'alice' });
    await setDoc(data(db, 'registeredUsers', 'annguyen'), { exists: true, username: 'annguyen', email: 'an.nguyen@st.ueh.edu.vn' });
  });
  await assertFails(setDoc(data(as('z', 'annguyen@khaidayyhub.com'), 'registeredUsers', 'annguyen'), { uid: 'z' }, { merge: true }));
  await assertSucceeds(setDoc(data(alice, 'registeredUsers', 'alice'), { exists: true, username: 'Alice', uid: 'alice' }, { merge: true }));
  await assertSucceeds(setDoc(data(student, 'registeredUsers', 'annguyen'), { exists: true, username: 'annguyen', email: 'an.nguyen@st.ueh.edu.vn', uid: 'sv' }, { merge: true }));
});

test('hồ sơ: chỉ chủ tài khoản đọc ghi, vẫn lưu được tiến độ', async () => {
  await assertSucceeds(setDoc(mine(alice, 'alice', 'profile', 'info'), { username: 'alice', fullname: 'A' }, { merge: true }));
  await assertSucceeds(setDoc(mine(alice, 'alice', 'profile', 'info'), { huongDan: { on: true, seen: ['hub'] } }, { merge: true }));
  await assertFails(setDoc(mine(bob, 'alice', 'profile', 'info'), { huongDan: { on: false, seen: [] } }, { merge: true }));
  await assertSucceeds(setDoc(mine(alice, 'alice', 'profile', 'info'), { kdCoins: 5, kdStreak: { n: 1 } }, { merge: true }));
  await assertSucceeds(getDoc(mine(main, 'alice', 'profile', 'info')));
  await assertFails(getDoc(mine(bob, 'alice', 'profile', 'info')));
  await assertFails(setDoc(mine(alice, 'alice', 'profile', 'info'), { role: 'admin' }, { merge: true }));
  await assertFails(setDoc(mine(alice, 'alice', 'profile', 'info'), { geminiApiKey: 'k' }, { merge: true }));
  for (const kind of ['scores', 'mistakes', 'schedules']) {
    await assertSucceeds(setDoc(mine(alice, 'alice', kind, 'x'), { a: 1 }));
    await assertFails(getDoc(mine(bob, 'alice', kind, 'x')));
    await assertFails(getDoc(mine(main, 'alice', kind, 'x')));
  }
});

test('tài liệu: không sửa được bài người khác, vẫn chấm sao và báo cáo được', async () => {
  await assertFails(updateDoc(data(bob, 'documents', 'd1'), { title: 'hack' }));
  await assertFails(updateDoc(data(bob, 'documents', 'd1'), { url: 'https://xau.vn' }));
  await assertFails(updateDoc(data(bob, 'documents', 'd1'), { status: 'rejected' }));
  await assertSucceeds(updateDoc(data(bob, 'documents', 'd1'), { 'ratings.bob': 5 }));
  await assertSucceeds(updateDoc(data(bob, 'documents', 'd1'), { 'flags.bob': { r: 'Sai', t: 1 } }));
  await assertFails(updateDoc(data(bob, 'documents', 'd1'), { 'ratings.alice': 1 }));
  await assertFails(updateDoc(data(bob, 'documents', 'd1'), { 'ratings.bob': 99 }));
  await assertFails(updateDoc(data(alice, 'documents', 'd1'), { 'ratings.alice': 5 }));
  await assertFails(deleteDoc(data(bob, 'documents', 'cho')));
  await assertFails(deleteDoc(data(alice, 'documents', 'd1')));
  await assertSucceeds(deleteDoc(data(alice, 'documents', 'cho')));
});

test('tài liệu: người dùng không tự duyệt, mod đăng và duyệt được', async () => {
  await assertSucceeds(addDoc(list(bob, 'documents'), newDoc('bob')));
  await assertFails(addDoc(list(bob, 'documents'), newDoc('bob', { status: 'approved' })));
  await assertFails(addDoc(list(bob, 'documents'), newDoc('alice')));
  await assertFails(addDoc(list(bob, 'documents'), newDoc('bob', { url: 'javascript:alert(1)' })));
  await assertFails(addDoc(list(bob, 'documents'), newDoc('bob', { m9Badge: { ok: true } })));
  await assertSucceeds(addDoc(list(mod, 'documents'), newDoc('mod', { status: 'approved' })));
  await assertSucceeds(setDoc(data(mod, 'documents', 'cho'), { reviewedBy: 'm', reviewedAt: 1, status: 'approved', verified: true, premium: true, price: 20, rejectReason: '' }, { merge: true }));
  await assertFails(updateDoc(data(mod, 'documents', 'cho'), { uid: 'mod' }));
  await assertSucceeds(deleteDoc(data(admin, 'documents', 'd1')));
});

test('thưởng tài liệu: đúng tác giả, đúng một lần', async () => {
  await assertFails(updateDoc(data(bob, 'documents', 'd1'), { rewardClaimed: true }));
  await assertFails(updateDoc(data(alice, 'documents', 'cho'), { rewardClaimed: true }));
  await assertSucceeds(updateDoc(data(alice, 'documents', 'd1'), { rewardClaimed: true }));
  await assertFails(updateDoc(data(alice, 'documents', 'd1'), { rewardClaimed: true, title: 'x' }));
  await assertFails(updateDoc(data(alice, 'documents', 'd1'), { rewardClaimed: false }));
});

test('quà: chỉ người nhận đọc và nhận một lần', async () => {
  await assertSucceeds(getDocs(query(list(alice, 'kdGifts'), where('to', '==', 'alice'))));
  await assertSucceeds(getDocs(query(list(bob, 'kdGifts'), where('to', '==', 'bob'))));
  await assertFails(getDocs(list(bob, 'kdGifts')));
  await assertFails(updateDoc(data(bob, 'kdGifts', 'g1'), { claimed: true, claimedAt: 1 }));
  await assertFails(updateDoc(data(alice, 'kdGifts', 'g1'), { claimed: true, amount: 9999 }));
  await assertSucceeds(setDoc(data(alice, 'kdGifts', 'g1'), { claimed: true, claimedAt: 1 }, { merge: true }));
  await assertFails(updateDoc(data(alice, 'kdGifts', 'g1'), { claimed: true, claimedAt: 2 }));
  const gift = { to: 'bob', amount: 50, msg: '', by: 'x', claimed: false, createdAt: 1 };
  await assertSucceeds(addDoc(list(admin, 'kdGifts'), gift));
  await assertFails(addDoc(list(admin, 'kdGifts'), { ...gift, amount: 50001 }));
  await assertSucceeds(addDoc(list(main, 'kdGifts'), { ...gift, amount: 50001 }));
  for (const db of [mod, bob]) await assertFails(addDoc(list(db, 'kdGifts'), gift));
});

test('event phát KD: mỗi người một lượt, không sửa được phần thưởng', async () => {
  const take = (db, uid, left) => updateDoc(data(db, 'kdDrops', 'current'), { remaining: left, [`claimed.${uid}`]: { name: 'x', t: 1 } });
  await assertFails(updateDoc(data(alice, 'kdDrops', 'current'), { reward: 999 }));
  await assertFails(take(alice, 'bob', 1));
  await assertFails(take(alice, 'alice', 0));
  await assertSucceeds(take(alice, 'alice', 1));
  await assertFails(take(alice, 'alice', 0));
  await assertSucceeds(take(bob, 'bob', 0));
  await assertFails(take(student, 'sv', -1));
  await assertSucceeds(setDoc(data(admin, 'kdDrops', 'current'), { title: 'M', reward: 5, total: 3, remaining: 3, claimed: {}, host: 'a', expireAt: Date.now() + HOUR }));
  await assertFails(deleteDoc(data(bob, 'kdDrops', 'current')));
});

test('sự kiện và môn học', async () => {
  const ev = { message: 'x', discountPct: 50, coinMult: 1.5, startedAt: 1, endsAt: 2, by: 'a' };
  await assertSucceeds(setDoc(data(admin, 'events', 'current'), ev));
  await assertFails(setDoc(data(admin, 'events', 'current'), { ...ev, coinMult: 100 }));
  await assertFails(setDoc(data(bob, 'events', 'current'), ev));
  await assertSucceeds(getDoc(data(bob, 'events', 'current')));
  await assertFails(setDoc(data(bob, 'subjects', 'Vi mô'), { chapters: [] }));
  await assertFails(deleteDoc(data(bob, 'subjects', 'Vi mô')));
});

test('diễn đàn: không mạo danh, không sửa, có giới hạn độ dài', async () => {
  const room = db => collection(db, 'artifacts', APP, 'public', 'forums', 'Vi mô');
  const msg = { uid: 'alice', authorName: 'A', text: 'chào', createdAt: serverTimestamp() };
  const ref = await assertSucceeds(addDoc(room(alice), msg));
  await assertFails(addDoc(room(bob), msg));
  await assertFails(addDoc(room(alice), { ...msg, text: 'x'.repeat(4001) }));
  await assertFails(updateDoc(ref, { text: 'khác' }));
  await assertFails(deleteDoc(doc(room(bob), ref.id)));
  await assertSucceeds(deleteDoc(doc(room(mod), ref.id)));
});

test('người kiểm duyệt: không tự duyệt đơn, không tạo nhãn', async () => {
  const id = 'alice_VM';
  const path = `artifacts/${APP}/private/m5/reviewer_proofs/alice/VM/proof.png`;
  const proof = { uid: 'alice', subjectCode: 'VM', gpaScore: 9, proofStoragePath: path, minGpaRequired: 8, updatedAt: serverTimestamp() };
  const proofRef = db => doc(db, 'artifacts', APP, 'private', 'm5', 'reviewer_proofs', id);
  await assertSucceeds(getDoc(data(alice, 'm5_reviewer_applications', id)));
  await assertSucceeds(setDoc(proofRef(alice), proof));
  await assertFails(setDoc(proofRef(alice), { ...proof, gpaScore: 11 }));
  await assertFails(setDoc(proofRef(alice), { ...proof, proofStoragePath: path.replace('/alice/', '/bob/') }));
  const app = { uid: 'alice', authorName: 'A', subjectCode: 'VM', learnedSemester: 'x', proofCheckStatus: 'pending', status: 'pending', attemptCount: 1, reviewedBy: null, reviewedAt: null, updatedAt: serverTimestamp(), createdAt: serverTimestamp() };
  await assertFails(setDoc(data(alice, 'm5_reviewer_applications', id), { ...app, status: 'approved' }));
  await assertSucceeds(setDoc(data(alice, 'm5_reviewer_applications', id), app));
  await assertFails(updateDoc(data(alice, 'm5_reviewer_applications', id), { status: 'approved' }));
  await seed(db => updateDoc(data(db, 'm5_reviewer_applications', id), { proofCheckStatus: 'passed' }));
  await assertFails(setDoc(proofRef(alice), { ...proof, gpaScore: 10 }));
  await assertFails(getDoc(proofRef(bob)));
  for (const name of ['m5_reviewer_profiles', 'm5_verifications', 'm5_reports', 'm5_kd_ledger']) await assertFails(setDoc(data(main, name, 'x'), { a: 1 }));
});

test('bể đề và khu mentor', async () => {
  const item = { title: 'T', subject: 'S', source: '', content: 'c', published: true, createdAt: 1, updatedAt: 1 };
  await assertSucceeds(setDoc(doc(main, 'examPool', 'p'), item));
  await assertFails(setDoc(doc(main, 'examPool', 'p'), { ...item, extra: 1 }));
  await assertFails(setDoc(doc(admin, 'examPool', 'p'), item));
  await assertSucceeds(getDoc(doc(bob, 'examPool', 'p')));
  const lab = (db, kind, id) => doc(db, 'mentorLab', 'root', kind, id);
  const log = { id: 'l', createdBy: 'mod1@khaidayyhub.com', shotCount: 1 };
  await assertSucceeds(setDoc(lab(mod, 'ailog', 'l'), log));
  await assertFails(setDoc(lab(mod, 'ailog', 'l2'), { ...log, shotCount: 100000 }));
  await assertSucceeds(setDoc(lab(mod, 'shots', 'l_0'), { id: 'l_0', logId: 'l', data: 'data:image/jpeg;base64,AA' }));
  await assertFails(setDoc(lab(mod, 'shots', 'l_1'), { data: 'data:image/svg+xml;base64,AA' }));
  await assertSucceeds(setDoc(lab(mod, 'sources', 's'), { content: 'x', updatedBy: 'mod1@khaidayyhub.com', createdBy: 'mod1@khaidayyhub.com' }));
  await assertFails(deleteDoc(lab(admin, 'ailog', 'l')));
  await assertFails(getDoc(lab(bob, 'ailog', 'l')));
  await assertFails(getDoc(lab(twin, 'ailog', 'l')));
  await assertSucceeds(getDoc(lab(admin, 'ailog', 'l')));
  await assertSucceeds(deleteDoc(lab(mod, 'ailog', 'l')));
});

test('ứng dụng khác và đường dẫn lạ bị chặn', async () => {
  await assertFails(setDoc(doc(main, 'artifacts', 'khac', 'public', 'data', 'subjects', 'x'), { chapters: [] }));
  await assertFails(setDoc(doc(main, 'linhtinh', 'x'), { a: 1 }));
});
