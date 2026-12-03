/**
 * UEHNEST · Cloud Functions (onCall Gen 2, Node 20, asia-southeast1)
 * Nguồn ghi DUY NHẤT cho: KD Credit (điểm danh, nhiệm vụ, thưởng làm bài, thưởng tài liệu,
 * mở khóa Premium, quà tặng, event phát KD) và Module 9 (duyệt đơn, nhận bài, gắn nhãn, báo cáo, phúc tra).
 * Client KHÔNG được tự ghi kdCoins / kdUnlocked / kdStreak / kdQuests / kdStats / kdDaily / m9Badge / sổ cái.
 */
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const { getFirestore, FieldValue: FV } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
admin.initializeApp();
const db = getFirestore();

const M9_CONFIG = {
  APP_ID: process.env.M9_APP_ID || '1:391963324847:web:0f2a0f49af7710f67a3f5a',
  MAIN_ADMIN_EMAIL: 'khaianhxuanai@khaidayyhub.com',
  MIN_GPA: 8.0,
  REPORT_THRESHOLD_N: 3,            // B05: mặc định đề xuất, chờ Sếp chốt
  REPORTER_MIN_ACCOUNT_AGE_DAYS: 7, // chỉ báo cáo từ tài khoản ≥ 7 ngày tuổi mới được tính vào ngưỡng tự gỡ nhãn
  DAILY_CAP_KD: 60,
  REWARD_PER_DOC: 15,
  LEGACY_DOC_REWARD: 20,
  WRONG_PENALTY_ENABLED: false,     // B06: thu hồi 15 KD + tự đình chỉ — CHỜ Sếp chốt, mặc định TẮT
  AUTO_SUSPEND_RATE: 0.2
};
const KD = {
  CHECKIN: 5, STREAK_BONUS: 30, QUIZ_DAILY_CAP: 30, MAX_MULT: 3, MAX_DISCOUNT: 50,
  QUESTS: {
    perfect: { reward: 50, target: 1, progress: p => (p.kdStats || {}).perfect || 0 },
    bee: { reward: 80, target: 100, progress: p => (p.kdStats || {}).answered || 0 },
    streak7: { reward: 60, target: 7, progress: p => liveStreak(p) }
  }
};
const OPT = { region: 'asia-southeast1', cors: true };

/* ── tiện ích ── */
const path = (col, id) => `artifacts/${M9_CONFIG.APP_ID}/public/data/${col}${id ? '/' + id : ''}`;
const D = (col, id) => db.doc(path(col, id));
const C = col => db.collection(path(col));
const userInfo = uid => db.doc(`artifacts/${M9_CONFIG.APP_ID}/users/${uid}/profile/info`);
const unlockDoc = (uid, docId) => db.doc(`artifacts/${M9_CONFIG.APP_ID}/users/${uid}/unlocks/${docId}`);
const secretDoc = docId => db.doc(path('documents', docId) + '/secret/main');
const proofDoc = id => db.doc(`artifacts/${M9_CONFIG.APP_ID}/private/m5/reviewer_proofs/${id}`);
const subjectCode = s => String(s || '').trim().replace(/[\/.\s]+/g, '_');
const verOf = d => Number(d && d.contentVersion) || 1;

const dateVN = (offsetDays = 0) => new Date(Date.now() + 7 * 3600e3 + offsetDays * 864e5).toISOString().slice(0, 10);   // Asia/Ho_Chi_Minh (UTC+7)
const rate = st => (st.confirmedWrongVersionsCount || 0) / Math.max(1, st.totalVerifiedVersions || 0);   // COO #8: KHÔNG dùng falseReportRate
const liveStreak = p => { const s = p.kdStreak || {}; return (s.last === dateVN() || s.last === dateVN(-1)) ? (s.count || 0) : 0; };

/* ── kiểm tra tham số đầu vào ── */
const need = (c, msg, code) => { if (!c) throw new HttpsError(code || 'failed-precondition', msg); };
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const vId = (v, name) => { need(typeof v === 'string' && ID_RE.test(v), 'Tham số ' + name + ' không hợp lệ.', 'invalid-argument'); return v; };
const vVer = v => { const n = Number(v); need(Number.isInteger(n) && n >= 1 && n <= 1e6, 'contentVersion không hợp lệ.', 'invalid-argument'); return n; };
const vInt = (v, min, max, name) => { const n = Number(v); need(Number.isInteger(n) && n >= min && n <= max, 'Tham số ' + name + ' không hợp lệ.', 'invalid-argument'); return n; };

/* ── danh tính & vai trò ──
   Chỉ chấp nhận <id>@khaidayyhub.com (mật khẩu) và <mssv>@st.ueh.edu.vn (Google, đã xác minh).
   main_admin = custom claim, hoặc ĐÚNG email quản trị đầy đủ. Quyền tạm (tempAdmins/{id}) phải khớp uid. */
const emailOf = req => String((req.auth && req.auth.token.email) || '').toLowerCase();
const myIdOf = email => email.split('@')[0].replace(/[^a-z0-9]/g, '');
function isMember(req) {
  const e = emailOf(req);
  return /^[a-z0-9._%+-]+@khaidayyhub\.com$/.test(e) || (/^[a-z0-9._%+-]+@st\.ueh\.edu\.vn$/.test(e) && req.auth.token.email_verified === true);
}
async function roleOf(req) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Cần đăng nhập.');
  const email = emailOf(req), uname = myIdOf(email);
  if (req.auth.token.admin === true || req.auth.token.role === 'main_admin' || email === M9_CONFIG.MAIN_ADMIN_EMAIL) return { role: 'main_admin', uname };
  if (!isMember(req)) throw new HttpsError('permission-denied', 'Tài khoản không thuộc hệ thống UEHNEST.');
  const s = uname ? await D('tempAdmins', uname).get() : null;
  if (s && s.exists) {
    const g = s.data();
    if (g.uid === req.auth.uid && g.expiresAt > Date.now() && ['mod', 'admin'].includes(g.role)) return { role: g.role, uname };
  }
  return { role: 'user', uname };
}
const needMain = async req => { const r = await roleOf(req); if (r.role !== 'main_admin') throw new HttpsError('permission-denied', 'Chỉ Admin chính.'); return r; };
async function displayName(uid) { const s = await userInfo(uid).get(); const p = s.exists ? s.data() : {}; return p.fullname || p.username || 'Ẩn danh'; }
const isActive = (prof, subj) => !!(prof && prof.activeSubjects && prof.activeSubjects[subjectCode(subj)] && prof.activeSubjects[subjectCode(subj)].status === 'active');

/* ── KD Credit: ghi sổ cái + cộng/trừ trong cùng transaction ── */
function credit(tx, uid, amount, eventId, eventType, extra) {
  tx.set(D('m5_kd_ledger', eventId), Object.assign({ eventId, uid, eventType, amount, dateVN: dateVN(), createdAt: FV.serverTimestamp() }, extra || {}));
  if (amount) tx.set(userInfo(uid), { kdCoins: FV.increment(amount) }, { merge: true });
}
function eventBoost(evSnap) {
  const e = evSnap.exists ? evSnap.data() : null, live = e && e.endsAt > Date.now();
  return {
    mult: live && Number(e.coinMult) > 1 ? Math.min(KD.MAX_MULT, Number(e.coinMult)) : 1,
    discount: live && Number(e.discountPct) > 0 ? Math.min(KD.MAX_DISCOUNT, Number(e.discountPct)) : 0
  };
}

/* ── 1. Duyệt đơn / kiểm tra bảng điểm / đình chỉ (chỉ main_admin) ── */
exports.m9_reviewApplication = onCall(OPT, async req => {
  const { uname } = await needMain(req);
  const { appDocId, action } = req.data || {};
  need(typeof appDocId === 'string' && /^[A-Za-z0-9]{1,128}_[^\/]{1,120}$/.test(appDocId), 'appDocId không hợp lệ.', 'invalid-argument');
  need(['suspend', 'reinstate', 'check_pass', 'check_fail', 'reject', 'approve'].includes(action), 'Hành động không hợp lệ.', 'invalid-argument');
  const uid = appDocId.split('_')[0], code = appDocId.slice(uid.length + 1);
  const appRef = D('m5_reviewer_applications', appDocId), profRef = D('m5_reviewer_profiles', uid);
  return db.runTransaction(async tx => {
    const [appS, profS, proofS] = await Promise.all([tx.get(appRef), tx.get(profRef), tx.get(proofDoc(appDocId))]);
    if (action === 'suspend' || action === 'reinstate') {
      need(profS.exists && profS.data().activeSubjects && profS.data().activeSubjects[code], 'Người này chưa có quyền ở môn này.');
      tx.update(profRef, { [`activeSubjects.${code}.status`]: action === 'suspend' ? 'suspended' : 'active', updatedAt: FV.serverTimestamp() });
      return { ok: true };
    }
    need(appS.exists, 'Không thấy đơn.', 'not-found');
    const a = appS.data(), base = { reviewedBy: uname, reviewedAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() };
    if (action === 'check_pass' || action === 'check_fail') {
      need(a.status === 'pending', 'Đơn không còn ở trạng thái chờ.');
      // Chốt lại điểm & file tại thời điểm kiểm tra để người nộp không đổi được sau đó
      tx.update(appRef, Object.assign({ proofCheckStatus: action === 'check_pass' ? 'passed' : 'failed' }, base));
      if (proofS.exists) tx.update(proofDoc(appDocId), { checkedGpa: proofS.data().gpaScore, checkedPath: proofS.data().proofStoragePath, checkedAt: FV.serverTimestamp() });
      return { ok: true };
    }
    need(a.status === 'pending', 'Đơn không còn ở trạng thái chờ.');
    if (action === 'reject') { tx.update(appRef, Object.assign({ status: 'rejected' }, base)); return { ok: true }; }
    need(a.proofCheckStatus === 'passed', 'Cần đánh dấu bảng điểm "đạt" trước khi duyệt.');
    const pr = proofS.exists ? proofS.data() : {};
    need(Number(pr.checkedGpa) >= M9_CONFIG.MIN_GPA && pr.checkedGpa === pr.gpaScore && pr.checkedPath === pr.proofStoragePath,
      'Điểm chưa đạt ngưỡng ' + M9_CONFIG.MIN_GPA + ' hoặc minh chứng đã thay đổi sau khi kiểm tra — hãy kiểm tra lại.');
    const stats = profS.exists && profS.data().stats ? profS.data().stats : { totalVerifiedVersions: 0, reportedDocsCount: 0, confirmedWrongVersionsCount: 0, confirmedWrongRate: 0 };
    tx.update(appRef, Object.assign({ status: 'approved' }, base));
    tx.set(profRef, { uid, displayName: String(a.authorName || uid).slice(0, 100), school: 'UEH', stats, dailyReward: (profS.exists && profS.data().dailyReward) || { dateVN: '', totalKD: 0 },
      activeSubjects: { [code]: { status: 'active', learnedSemester: String(a.learnedSemester || 'chưa xác định').slice(0, 40), approvedAt: Date.now(), approvedBy: uname } }, updatedAt: FV.serverTimestamp() }, { merge: true });
    return { ok: true };
  });
});

/* ── 2. Nhận duyệt tài liệu ── */
exports.m9_claimDocument = onCall(OPT, async req => {
  await roleOf(req); const uid = req.auth.uid;
  const docId = vId((req.data || {}).docId, 'docId'), contentVersion = vVer((req.data || {}).contentVersion);
  const name = await displayName(uid);
  return db.runTransaction(async tx => {
    const dRef = D('documents', docId), vRef = D('m5_verifications', docId + '_v' + contentVersion), pRef = D('m5_reviewer_profiles', uid);
    const [dS, vS, pS] = await Promise.all([tx.get(dRef), tx.get(vRef), tx.get(pRef)]);
    need(dS.exists, 'Không thấy tài liệu.', 'not-found');
    const d = dS.data(); need(d.status === 'approved', 'Tài liệu chưa được duyệt hiển thị.');
    need(d.uid !== uid, 'Không thể tự bảo chứng bài của mình.', 'permission-denied');              // I3
    need(verOf(d) === contentVersion, 'Phiên bản tài liệu đã thay đổi, hãy tải lại.');
    const prof = pS.exists ? pS.data() : null; need(isActive(prof, d.subject), 'Bạn chưa là người bảo chứng đang hoạt động của môn này.', 'permission-denied');
    if (vS.exists) {                                                                                    // I2
      const v = vS.data();
      if (v.status === 'claimed') throw new HttpsError('failed-precondition', 'Tài liệu đang có người nhận duyệt.');
      if (['suspended_by_reports', 'revoked_wrong'].includes(v.status)) throw new HttpsError('failed-precondition', 'Phiên bản này đang/đã bị báo cáo, chờ phúc tra.');
      if (v.status === 'verified') { const cur = await tx.get(D('m5_reviewer_profiles', v.reviewerUid)); need(!isActive(cur.exists ? cur.data() : null, d.subject), 'Tài liệu đã được bảo chứng.'); }
    }
    const hist = (vS.exists && vS.data().claimHistory) || [];
    tx.set(vRef, { docId, contentVersion: verOf(d), subjectCode: subjectCode(d.subject), docTargetSemester: d.targetSemester || 'chưa xác định', reviewerUid: uid, reviewerName: name,
      reviewerLearnedSemester: (prof.activeSubjects[subjectCode(d.subject)].learnedSemester) || 'chưa xác định', status: 'claimed',
      checklist: { correctAnswers: false, correctLecturer: false, stillRelevant: false }, claimHistory: hist.concat([{ uid, action: 'claim', at: Date.now(), by: uid }]),
      lastResolutionId: vS.exists ? vS.data().lastResolutionId || null : null, claimedAt: FV.serverTimestamp(), verifiedAt: null, updatedAt: FV.serverTimestamp() });
    if (d.contentVersion == null) tx.update(dRef, { contentVersion: 1, targetSemester: d.targetSemester || 'chưa xác định' });   // migration lười
    return { ok: true };
  });
});

/* ── 3. Nhả bài / chuyển người nhận ── */
exports.m9_reassignClaim = onCall(OPT, async req => {
  const { role } = await roleOf(req); const uid = req.auth.uid, staff = ['admin', 'main_admin'].includes(role);
  const { action, newReviewerUid } = req.data || {};
  const docId = vId((req.data || {}).docId, 'docId'), contentVersion = vVer((req.data || {}).contentVersion);
  need(['release', 'reassign'].includes(action), 'Hành động không hợp lệ.', 'invalid-argument');
  if (action === 'reassign') vId(newReviewerUid, 'newReviewerUid');
  return db.runTransaction(async tx => {
    const vRef = D('m5_verifications', docId + '_v' + contentVersion), vS = await tx.get(vRef);
    need(vS.exists && vS.data().status === 'claimed', 'Bài không ở trạng thái đang nhận.');
    const v = vS.data(), hist = (v.claimHistory || []);
    if (action === 'release') {
      need(v.reviewerUid === uid || staff, 'Bạn không giữ bài này.', 'permission-denied');
      tx.update(vRef, { status: 'released', claimHistory: hist.concat([{ uid: v.reviewerUid, action: 'release', at: Date.now(), by: uid }]), updatedAt: FV.serverTimestamp() });
    } else {
      need(staff, 'Chỉ Phó Tướng/Admin chính được chuyển bài.', 'permission-denied');
      const [dS, pS] = await Promise.all([tx.get(D('documents', docId)), tx.get(D('m5_reviewer_profiles', newReviewerUid))]);
      need(dS.exists && dS.data().uid !== newReviewerUid && isActive(pS.exists ? pS.data() : null, dS.data().subject), 'Người nhận mới không hợp lệ.');
      tx.update(vRef, { reviewerUid: newReviewerUid, reviewerName: pS.data().displayName || newReviewerUid, claimHistory: hist.concat([{ uid: newReviewerUid, action: 'reassign', at: Date.now(), by: uid }]), updatedAt: FV.serverTimestamp() });
    }
    return { ok: true };
  });
});

/* ── 4. Hoàn thành checklist, gắn nhãn Verified, thưởng KD (idempotent, trần theo ngày VN) ── */
exports.m9_submitVerification = onCall(OPT, async req => {
  await roleOf(req); const uid = req.auth.uid;
  const { checklist, targetSemester } = req.data || {};
  const docId = vId((req.data || {}).docId, 'docId'), contentVersion = vVer((req.data || {}).contentVersion);
  need(checklist && checklist.correctAnswers === true && checklist.correctLecturer === true && checklist.stillRelevant === true, 'Cần hoàn thành đủ checklist.', 'invalid-argument');
  const cleanChecklist = { correctAnswers: true, correctLecturer: true, stillRelevant: true };
  const eventId = `VERIFY_${docId}_v${contentVersion}_${uid}`;
  return db.runTransaction(async tx => {
    const refs = { d: D('documents', docId), v: D('m5_verifications', docId + '_v' + contentVersion), p: D('m5_reviewer_profiles', uid), l: D('m5_kd_ledger', eventId) };
    const [dS, vS, pS, lS] = await Promise.all([tx.get(refs.d), tx.get(refs.v), tx.get(refs.p), tx.get(refs.l)]);
    if (lS.exists) return { ok: true, alreadyProcessed: true, amount: lS.data().amount };          // I4
    need(dS.exists && vS.exists && pS.exists, 'Không thấy dữ liệu.', 'not-found');
    const d = dS.data(), v = vS.data(), prof = pS.data();
    need(v.status === 'claimed' && v.reviewerUid === uid, 'Bạn không giữ bài này.', 'permission-denied');
    need(d.uid !== uid, 'Không thể tự bảo chứng bài của mình.', 'permission-denied');               // I3
    need(verOf(d) === contentVersion, 'Phiên bản đã thay đổi.');
    need(isActive(prof, d.subject), 'Quyền bảo chứng môn này đang bị đình chỉ.', 'permission-denied');
    const today = dateVN(), dr = prof.dailyReward || {}, soFar = dr.dateVN === today ? dr.totalKD || 0 : 0;
    const amount = Math.max(0, Math.min(M9_CONFIG.REWARD_PER_DOC, M9_CONFIG.DAILY_CAP_KD - soFar));   // I5: bài vượt trần vẫn duyệt, +0 KD
    const tsem = String(targetSemester || d.targetSemester || 'chưa xác định').slice(0, 40);
    const stats = Object.assign({ totalVerifiedVersions: 0, reportedDocsCount: 0, confirmedWrongVersionsCount: 0 }, prof.stats || {}); stats.totalVerifiedVersions += 1; stats.confirmedWrongRate = rate(stats);
    const sc = prof.activeSubjects[subjectCode(d.subject)];
    tx.update(refs.v, { status: 'verified', checklist: cleanChecklist, docTargetSemester: tsem, verifiedAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() });
    tx.update(refs.d, { contentVersion: verOf(d), targetSemester: tsem, m9Badge: { status: 'verified', contentVersion: verOf(d), reviewerUid: uid, reviewerName: prof.displayName || v.reviewerName, subject: d.subject, learnedSemester: sc.learnedSemester || 'chưa xác định', targetSemester: tsem, verifiedAt: Date.now() } });
    tx.update(refs.p, { stats, dailyReward: { dateVN: today, totalKD: soFar + amount }, updatedAt: FV.serverTimestamp() });
    credit(tx, uid, amount, eventId, 'M9_VERIFY_REWARD', { docId, contentVersion: verOf(d), dailyTotalAfter: soFar + amount });
    return { ok: true, amount };
  });
});

/* ── 5. Gửi báo cáo sai sót (đủ N báo cáo hợp lệ OPEN ⇒ tự tạm gỡ nhãn) ── */
exports.m9_submitReport = onCall(OPT, async req => {
  await roleOf(req); const uid = req.auth.uid;
  const { reason, detail } = req.data || {};
  const docId = vId((req.data || {}).docId, 'docId'), contentVersion = vVer((req.data || {}).contentVersion);
  need(typeof reason === 'string' && reason.trim() && reason.length <= 500, 'Lý do không hợp lệ (1–500 ký tự).', 'invalid-argument');
  // Chống lập nhiều tài khoản để gỡ nhãn: chỉ tài khoản đủ tuổi mới được tính vào ngưỡng
  const user = await getAuth().getUser(uid);
  const eligible = Date.now() - Date.parse(user.metadata.creationTime) >= M9_CONFIG.REPORTER_MIN_ACCOUNT_AGE_DAYS * 864e5;
  return db.runTransaction(async tx => {
    const rId = `${docId}_v${contentVersion}_${uid}`, rRef = D('m5_reports', rId), vRef = D('m5_verifications', docId + '_v' + contentVersion), dRef = D('documents', docId);
    const openQ = C('m5_reports').where('docId', '==', docId).where('contentVersion', '==', contentVersion).where('status', '==', 'OPEN');
    const [rS, vS, dS, openS] = await Promise.all([tx.get(rRef), tx.get(vRef), tx.get(dRef), tx.get(openQ)]);
    need(dS.exists, 'Không thấy tài liệu.', 'not-found');
    need(dS.data().uid !== uid, 'Không thể báo cáo bài của chính mình.', 'permission-denied');
    need(verOf(dS.data()) === contentVersion, 'Phiên bản đã thay đổi.');
    if (rS.exists) return { ok: true, alreadyOpen: rS.data().status === 'OPEN' };                      // I1: mỗi người 1 báo cáo / phiên bản
    const count = openS.docs.filter(s => s.data().eligible === true).length + (eligible ? 1 : 0);
    const willSuspend = count >= M9_CONFIG.REPORT_THRESHOLD_N && vS.exists && vS.data().status === 'verified';
    const pRef = willSuspend ? D('m5_reviewer_profiles', vS.data().reviewerUid) : null;
    const pS = pRef ? await tx.get(pRef) : null;                                                      // mọi lượt đọc phải xong trước khi ghi
    tx.set(rRef, { docId, contentVersion, reporterUid: uid, reason: reason.trim(), detail: String(detail || '').slice(0, 1000), eligible, status: 'OPEN', resolutionId: null, resolvedBy: null, resolvedAt: null, updatedAt: FV.serverTimestamp(), createdAt: FV.serverTimestamp() });
    let suspended = false;
    if (willSuspend) {                                                                                 // I6
      suspended = true; const v = vS.data();
      tx.update(vRef, { status: 'suspended_by_reports', updatedAt: FV.serverTimestamp() });
      tx.update(dRef, { 'm9Badge.status': 'suspended' });
      if (pS.exists && !v.reportedCounted) { tx.update(pRef, { 'stats.reportedDocsCount': FV.increment(1), updatedAt: FV.serverTimestamp() }); tx.update(vRef, { reportedCounted: true }); }
    }
    return { ok: true, suspended };
  });
});

/* ── 6. Phúc tra (chỉ main_admin, idempotent theo resolutionId) ── */
exports.m9_resolveReports = onCall(OPT, async req => {
  const { uname } = await needMain(req);
  const { verdict, resolutionId } = req.data || {};
  const docId = vId((req.data || {}).docId, 'docId'), contentVersion = vVer((req.data || {}).contentVersion);
  need(['valid', 'invalid'].includes(verdict) && typeof resolutionId === 'string' && ID_RE.test(resolutionId), 'Tham số không hợp lệ.', 'invalid-argument');
  return db.runTransaction(async tx => {
    const vRef = D('m5_verifications', docId + '_v' + contentVersion), dRef = D('documents', docId);
    const openQ = C('m5_reports').where('docId', '==', docId).where('contentVersion', '==', contentVersion).where('status', '==', 'OPEN');
    const [vS, dS, openS] = await Promise.all([tx.get(vRef), tx.get(dRef), tx.get(openQ)]);
    need(vS.exists, 'Không thấy bản ghi bảo chứng.', 'not-found');
    const v = vS.data(); if (v.lastResolutionId === resolutionId) return { ok: true, alreadyProcessed: true };
    const pRef = D('m5_reviewer_profiles', v.reviewerUid), pS = await tx.get(pRef), prof = pS.exists ? pS.data() : null;
    const stamp = { resolutionId, resolvedBy: uname, resolvedAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() };
    openS.docs.forEach(r => tx.update(r.ref, Object.assign({ status: verdict === 'valid' ? 'RESOLVED_VALID' : 'RESOLVED_INVALID' }, stamp)));
    if (verdict === 'invalid') {
      if (v.status === 'suspended_by_reports') { tx.update(vRef, { status: 'verified', lastResolutionId: resolutionId, updatedAt: FV.serverTimestamp() }); if (dS.exists) tx.update(dRef, { 'm9Badge.status': 'verified' }); }
      else tx.update(vRef, { lastResolutionId: resolutionId, updatedAt: FV.serverTimestamp() });
      return { ok: true };
    }
    tx.update(vRef, { status: 'revoked_wrong', lastResolutionId: resolutionId, updatedAt: FV.serverTimestamp() });
    if (dS.exists) tx.update(dRef, { 'm9Badge.status': 'none' });
    if (prof) {
      const stats = Object.assign({ totalVerifiedVersions: 0, reportedDocsCount: 0, confirmedWrongVersionsCount: 0 }, prof.stats || {}); stats.confirmedWrongVersionsCount += 1; stats.confirmedWrongRate = rate(stats);
      const upd = { stats, updatedAt: FV.serverTimestamp() };
      if (M9_CONFIG.WRONG_PENALTY_ENABLED) {                                                            // B06 — đang TẮT
        const sc = subjectCode(dS.exists ? dS.data().subject : v.subjectCode), lId = `AUDIT_${docId}_v${contentVersion}_${resolutionId}`;
        credit(tx, v.reviewerUid, -M9_CONFIG.REWARD_PER_DOC, lId, 'M9_AUDIT_PENALTY', { docId, contentVersion, dailyTotalAfter: (prof.dailyReward || {}).totalKD || 0 });
        if (stats.confirmedWrongRate > M9_CONFIG.AUTO_SUSPEND_RATE) upd[`activeSubjects.${sc}.status`] = 'suspended';
      }
      tx.update(pRef, upd);
    }
    return { ok: true };
  });
});

/* ── 7. Sửa nội dung quan trọng ⇒ tăng contentVersion, nhãn cũ hết hiệu lực ── */
exports.m9_updateDocumentContent = onCall(OPT, async req => {
  const { role } = await roleOf(req); const uid = req.auth.uid, { patch } = req.data || {};
  const docId = vId((req.data || {}).docId, 'docId');
  const ALLOWED = ['url', 'title', 'subject', 'teacher', 'note', 'type', 'targetSemester'];
  need(patch && typeof patch === 'object' && Object.keys(patch).length && Object.keys(patch).every(k => ALLOWED.includes(k) && typeof patch[k] === 'string'), 'Trường sửa không hợp lệ.', 'invalid-argument');
  if ('url' in patch) need(/^https?:\/\/\S+$/i.test(patch.url.trim()), 'Link phải bắt đầu bằng http:// hoặc https://', 'invalid-argument');
  return db.runTransaction(async tx => {
    const dRef = D('documents', docId), dS = await tx.get(dRef); need(dS.exists, 'Không thấy tài liệu.', 'not-found');
    const d = dS.data(), staff = role !== 'user'; need(d.uid === uid || staff, 'Không có quyền sửa.', 'permission-denied');
    const old = verOf(d), vRef = D('m5_verifications', docId + '_v' + old), vS = await tx.get(vRef);
    const clean = {}; Object.keys(patch).forEach(k => { clean[k] = patch[k].trim().slice(0, k === 'url' ? 2000 : 500); });
    const subj = clean.subject || d.subject;
    if (d.premium && 'url' in clean) {                // link Premium nằm ở secret, không ghi lên tài liệu công khai
      tx.set(secretDoc(docId), { url: clean.url, subjectCode: subjectCode(subj) });
      delete clean.url;
    } else if (d.premium && 'subject' in clean) tx.set(secretDoc(docId), { subjectCode: subjectCode(subj) }, { merge: true });
    // Người đăng tự sửa ⇒ quay về hàng chờ duyệt (chống "được duyệt xong rồi tráo link").
    const moderation = staff ? {} : { status: 'pending', verified: false };
    tx.update(dRef, Object.assign(clean, moderation, { contentVersion: old + 1, m9Badge: null }));
    if (vS.exists && vS.data().status !== 'superseded') tx.update(vRef, { status: 'superseded', updatedAt: FV.serverTimestamp() });
    return { ok: true, contentVersion: old + 1 };
  });
});

/* ── 8. KD Credit — một hàm duy nhất cho mọi giao dịch KD của người dùng ──
   action: checkin | quest | quiz | claimDocs | unlock | docUrl | claimGifts | claimDrop */
const PROFILE_FIELDS = ['kdCoins', 'kdStreak', 'kdQuests', 'kdStats', 'kdDaily', 'kdUnlocked'];
async function profileView(uid) {
  const s = await userInfo(uid).get(), p = s.exists ? s.data() : {}, out = {};
  PROFILE_FIELDS.forEach(k => { if (k in p) out[k] = p[k]; });
  out.kdCoins = Number(out.kdCoins) || 0;
  return out;
}
async function seedAnswered(uid) {
  const snap = await db.collection(`artifacts/${M9_CONFIG.APP_ID}/users/${uid}/scores`).get();
  return snap.docs.reduce((s, d) => s + Math.min(500, Math.max(0, Number(d.data().total) || 0)), 0);
}
async function canSeeDoc(req, role, d, docId) {
  const uid = req.auth.uid;
  if (role !== 'user' || d.uid === uid) return true;
  const [u, p, rp] = await Promise.all([unlockDoc(uid, docId).get(), userInfo(uid).get(), D('m5_reviewer_profiles', uid).get()]);
  if (u.exists) return true;
  if (p.exists && (p.data().kdUnlocked || {})[docId]) return true;           // mở khóa từ phiên bản cũ
  return isActive(rp.exists ? rp.data() : null, d.subject);
}
async function urlOf(docId, d) {
  if (d.url) return d.url;
  const s = await secretDoc(docId).get();
  return s.exists ? s.data().url : '';
}

exports.kd_economy = onCall(OPT, async req => {
  const { role, uname } = await roleOf(req);
  const uid = req.auth.uid, data = req.data || {}, action = data.action;
  const evRef = D('events', 'current'), profRef = userInfo(uid);
  let amount = 0, extra = {};

  if (action === 'checkin') {
    amount = await db.runTransaction(async tx => {
      const [pS, eS] = await Promise.all([tx.get(profRef), tx.get(evRef)]);
      const p = pS.exists ? pS.data() : {}, s = p.kdStreak || {}, today = dateVN();
      need(s.last !== today, 'Hôm nay bạn đã điểm danh rồi!');
      const count = s.last === dateVN(-1) ? (s.count || 0) + 1 : 1;
      const reward = Math.round((KD.CHECKIN + (count % 7 === 0 ? KD.STREAK_BONUS : 0)) * eventBoost(eS).mult);
      tx.set(profRef, { kdStreak: { last: today, count } }, { merge: true });
      credit(tx, uid, reward, `CHECKIN_${uid}_${today}`, 'CHECKIN', { streak: count });
      return reward;
    });
  } else if (action === 'quest') {
    const q = KD.QUESTS[data.questId]; need(q, 'Nhiệm vụ không tồn tại.', 'invalid-argument');
    amount = await db.runTransaction(async tx => {
      const [pS, eS] = await Promise.all([tx.get(profRef), tx.get(evRef)]);
      const p = pS.exists ? pS.data() : {};
      need(!(p.kdQuests || {})[data.questId], 'Bạn đã nhận nhiệm vụ này rồi.');
      need(q.progress(p) >= q.target, 'Chưa hoàn thành nhiệm vụ này.');
      const reward = Math.round(q.reward * eventBoost(eS).mult);
      tx.set(profRef, { kdQuests: { [data.questId]: Date.now() } }, { merge: true });
      credit(tx, uid, reward, `QUEST_${uid}_${data.questId}`, 'QUEST', { questId: data.questId });
      return reward;
    });
  } else if (action === 'quiz') {
    const total = vInt(data.total, 5, 500, 'total'), score = vInt(data.score, 0, total, 'score');
    const pre = await profRef.get(), stats0 = (pre.exists && pre.data().kdStats) || {};
    const seed = stats0.answered == null ? await seedAnswered(uid) : null;
    amount = await db.runTransaction(async tx => {
      const [pS, eS] = await Promise.all([tx.get(profRef), tx.get(evRef)]);
      const p = pS.exists ? pS.data() : {}, st = p.kdStats || {}, today = dateVN(), dl = p.kdDaily || {};
      const usedToday = dl.date === today ? (dl.quiz || 0) : 0, acc = score / total;
      const reward = Math.min(Math.round((acc === 1 ? 5 : acc >= 0.8 ? 3 : 2) * eventBoost(eS).mult), Math.max(0, KD.QUIZ_DAILY_CAP - usedToday));
      const answered = (st.answered == null ? (seed || 0) : st.answered) + total;
      tx.set(profRef, { kdStats: { answered, perfect: (st.perfect || 0) + (acc === 1 ? 1 : 0) }, kdDaily: { date: today, quiz: usedToday + reward } }, { merge: true });
      if (reward > 0) credit(tx, uid, reward, `QUIZ_${uid}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, 'QUIZ', { score, total });
      return reward;
    });
    extra.capReached = amount === 0;
  } else if (action === 'claimDocs') {
    const snap = await C('documents').where('uid', '==', uid).where('status', '==', 'approved').get();
    const mine = snap.docs.filter(s => !s.data().rewardClaimed).slice(0, 20);
    for (const s of mine) {
      amount += await db.runTransaction(async tx => {
        const lId = `LEGACY_DOC_${s.id}`, [lS, dS, eS] = await Promise.all([tx.get(D('m5_kd_ledger', lId)), tx.get(s.ref), tx.get(evRef)]);
        if (lS.exists || !dS.exists || dS.data().rewardClaimed || dS.data().status !== 'approved' || dS.data().uid !== uid) return 0;
        const reward = Math.round(M9_CONFIG.LEGACY_DOC_REWARD * eventBoost(eS).mult);
        tx.update(s.ref, { rewardClaimed: true });
        credit(tx, uid, reward, lId, 'LEGACY_DOC_REWARD', { docId: s.id, contentVersion: null });
        return reward;
      });
    }
  } else if (action === 'unlock') {
    const docId = vId(data.docId, 'docId'), dRef = D('documents', docId);
    const res = await db.runTransaction(async tx => {
      const [dS, pS, uS, eS] = await Promise.all([tx.get(dRef), tx.get(profRef), tx.get(unlockDoc(uid, docId)), tx.get(evRef)]);
      need(dS.exists && dS.data().status === 'approved', 'Không thấy tài liệu.', 'not-found');
      const d = dS.data(), p = pS.exists ? pS.data() : {};
      if (!d.premium || d.uid === uid || role !== 'user' || uS.exists) return { cost: 0, d };
      if ((p.kdUnlocked || {})[docId]) { tx.set(unlockDoc(uid, docId), { at: Date.now(), price: 0, legacy: true }); return { cost: 0, d }; }
      const cost = Math.max(1, Math.round((Number(d.price) || 0) * (1 - eventBoost(eS).discount / 100)));
      need((Number(p.kdCoins) || 0) >= cost, 'Chưa đủ KD Credit (cần ' + cost + ', bạn có ' + (Number(p.kdCoins) || 0) + ').');
      tx.set(unlockDoc(uid, docId), { at: Date.now(), price: cost });
      tx.set(profRef, { kdUnlocked: { [docId]: Date.now() } }, { merge: true });
      credit(tx, uid, -cost, `UNLOCK_${uid}_${docId}`, 'UNLOCK_DOC', { docId });
      return { cost, d };
    });
    amount = -res.cost; extra.url = await urlOf(docId, res.d);
  } else if (action === 'docUrl') {
    const docId = vId(data.docId, 'docId'), dS = await D('documents', docId).get();
    need(dS.exists, 'Không thấy tài liệu.', 'not-found');
    const d = dS.data();
    need(d.status === 'approved' || d.uid === uid || role !== 'user', 'Tài liệu chưa được duyệt.', 'permission-denied');
    need(!d.premium || await canSeeDoc(req, role, d, docId), 'Bạn cần mở khóa tài liệu này trước.', 'permission-denied');
    extra.url = await urlOf(docId, d);
  } else if (action === 'claimGifts') {
    const reg = await D('registeredUsers', uname).get();
    need(!reg.exists || !reg.data().uid || reg.data().uid === uid, 'ID này thuộc tài khoản khác.', 'permission-denied');
    const snap = await C('kdGifts').where('to', '==', uname).where('claimed', '==', false).limit(50).get();
    for (const g of snap.docs) {
      amount += await db.runTransaction(async tx => {
        const s = await tx.get(g.ref); if (!s.exists || s.data().claimed) return 0;
        const amt = Math.max(0, Math.round(Number(s.data().amount) || 0));
        tx.update(g.ref, { claimed: true, claimedAt: Date.now(), claimedBy: uid });
        credit(tx, uid, amt, `GIFT_${g.id}`, 'GIFT', { giftId: g.id, msg: String(s.data().msg || '').slice(0, 120) });
        return amt;
      });
    }
  } else if (action === 'claimDrop') {
    const dropRef = D('kdDrops', 'current'), name = await displayName(uid);
    amount = await db.runTransaction(async tx => {
      const s = await tx.get(dropRef); need(s.exists, 'Event đã kết thúc.');
      const e = s.data();
      need(e.expireAt > Date.now() && e.remaining > 0, 'Event đã hết hạn hoặc hết slot.');
      need(!(e.claimed && e.claimed[uid]), 'Bạn đã nhận event này rồi.');
      const reward = Math.max(0, Math.round(Number(e.reward) || 0));
      tx.update(dropRef, { remaining: e.remaining - 1, ['claimed.' + uid]: { name, t: Date.now() } });
      credit(tx, uid, reward, `DROP_${e.expireAt}_${uid}`, 'DROP', { title: String(e.title || '').slice(0, 80) });
      return reward;
    });
  } else throw new HttpsError('invalid-argument', 'Hành động không hợp lệ.');

  return Object.assign({ ok: true, amount, profile: await profileView(uid) }, extra);
});
