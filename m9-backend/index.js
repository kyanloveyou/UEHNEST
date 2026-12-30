const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue: FV } = require('firebase-admin/firestore');
initializeApp();
const db = getFirestore();

const M9_CONFIG = {
  APP_ID: process.env.M9_APP_ID || '1:391963324847:web:0f2a0f49af7710f67a3f5a',
  MAIN_ADMIN: 'khaianhxuanai',
  MIN_GPA: 8.0,
  REPORT_THRESHOLD_N: 3,
  DAILY_CAP_KD: 60,
  REWARD_PER_DOC: 15,
  LEGACY_DOC_REWARD: 20,
  MIN_REVIEWERS_PER_SUBJECT: 1,
  WRONG_PENALTY_ENABLED: false,
  AUTO_SUSPEND_RATE: 0.2,
  LEGACY_DAILY_CAP_KD: 60,
  CALLS_PER_MINUTE: 30
};
const IN_EMULATOR = process.env.FUNCTIONS_EMULATOR === 'true';
const OPT = {
  region: 'asia-southeast1',
  cors: ['https://uehnest.id.vn', ...(IN_EMULATOR ? [/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/] : [])],
  enforceAppCheck: !IN_EMULATOR && process.env.M9_APP_CHECK !== 'off',
  maxInstances: 10,
  concurrency: 20,
  timeoutSeconds: 30
};

const path = (col, id) => `artifacts/${M9_CONFIG.APP_ID}/public/data/${col}${id ? '/' + id : ''}`;
const D = (col, id) => db.doc(path(col, id));
const C = col => db.collection(path(col));
const userInfo = uid => db.doc(`artifacts/${M9_CONFIG.APP_ID}/users/${uid}/profile/info`);
const proofDoc = id => db.doc(`artifacts/${M9_CONFIG.APP_ID}/private/m5/reviewer_proofs/${id}`);
const subjectCode = s => String(s || '').trim().replace(/[\/.\s~*[\]`]+/g, '_');
const verOf = d => Number(d && d.contentVersion) || 1;

const dateVN = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const rate = st => (st.confirmedWrongVersionsCount || 0) / Math.max(1, st.totalVerifiedVersions || 0);
async function roleOf(req) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Cần đăng nhập.');
  const { uid, token } = req.auth, email = String(token.email || '').toLowerCase();
  const internal = email.endsWith('@khaidayyhub.com'), student = email.endsWith('@st.ueh.edu.vn') && token.email_verified === true;
  const uname = internal || student ? email.split('@')[0] : '';
  if (token.admin === true || token.role === 'main_admin' || email === M9_CONFIG.MAIN_ADMIN + '@khaidayyhub.com') return { role: 'main_admin', uname };
  const s = /^[a-z0-9._-]+$/.test(uname) && !/^\.+$/.test(uname) ? await D('tempAdmins', uname).get() : null;
  const g = s && s.exists ? s.data() : null;
  if (g && g.uid === uid && Number.isFinite(g.expiresAt) && g.expiresAt > Date.now() && ['mod', 'admin'].includes(g.role)) return { role: g.role, uname };
  return { role: 'user', uname };
}
const needMain = async req => { const r = await roleOf(req); if (r.role !== 'main_admin') throw new HttpsError('permission-denied', 'Chỉ Admin chính.'); return r; };
const need = (c, msg, code) => { if (!c) throw new HttpsError(code || 'failed-precondition', msg); };
const bad = msg => { throw new HttpsError('invalid-argument', msg); };
const idArg = (v, name) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : bad(name + ' không hợp lệ.'));
const appIdArg = v => (typeof v === 'string' && v.length <= 200 && /^[A-Za-z0-9-]{1,128}_[^\/.\s~*[\]`]+$/.test(v) ? v : bad('appDocId không hợp lệ.'));
const versionArg = v => (Number.isInteger(v) && v >= 1 && v <= 1e6 ? v : bad('contentVersion không hợp lệ.'));
const webUrl = v => { try { return ['http:', 'https:'].includes(new URL(v).protocol); } catch { return false; } };
async function throttle(uid) {
  const ref = db.doc(`artifacts/${M9_CONFIG.APP_ID}/private/m9/rate/${uid}`), minute = Math.floor(Date.now() / 60e3);
  await db.runTransaction(async tx => {
    const s = await tx.get(ref), r = s.exists ? s.data() : {}, count = r.minute === minute ? r.count || 0 : 0;
    need(count < M9_CONFIG.CALLS_PER_MINUTE, 'Bạn thao tác quá nhanh, hãy chờ một phút.', 'resource-exhausted');
    tx.set(ref, { minute, count: count + 1 });
  });
}
const callable = fn => onCall(OPT, async req => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Cần đăng nhập.');
  await throttle(req.auth.uid);
  return fn(req);
});
async function displayName(uid) { const s = await userInfo(uid).get(); const p = s.exists ? s.data() : {}; return p.fullname || p.username || 'Ẩn danh'; }
const isActive = (prof, subj) => !!(prof && prof.activeSubjects && prof.activeSubjects[subjectCode(subj)] && prof.activeSubjects[subjectCode(subj)].status === 'active');

exports.m9_reviewApplication = callable(async req => {
  const { uname } = await needMain(req);
  const { action } = req.data || {}, appDocId = appIdArg((req.data || {}).appDocId);
  const uid = appDocId.split('_')[0], code = appDocId.slice(uid.length + 1);
  const appRef = D('m5_reviewer_applications', appDocId), profRef = D('m5_reviewer_profiles', uid);
  return db.runTransaction(async tx => {
    const [appS, profS] = await Promise.all([tx.get(appRef), tx.get(profRef)]);
    if (action === 'suspend' || action === 'reinstate') {
      need(profS.exists && profS.data().activeSubjects && profS.data().activeSubjects[code], 'Người này chưa có quyền ở môn này.');
      tx.update(profRef, { [`activeSubjects.${code}.status`]: action === 'suspend' ? 'suspended' : 'active', updatedAt: FV.serverTimestamp() });
      return { ok: true };
    }
    need(appS.exists, 'Không thấy đơn.', 'not-found');
    const a = appS.data(), base = { reviewedBy: uname, reviewedAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() };
    if (action === 'check_pass' || action === 'check_fail') { tx.update(appRef, Object.assign({ proofCheckStatus: action === 'check_pass' ? 'passed' : 'failed' }, base)); return { ok: true }; }
    need(a.status === 'pending', 'Đơn không còn ở trạng thái chờ.');
    if (action === 'reject') { tx.update(appRef, Object.assign({ status: 'rejected' }, base)); return { ok: true }; }
    need(action === 'approve', 'Hành động không hợp lệ.', 'invalid-argument');
    need(a.proofCheckStatus === 'passed', 'Cần đánh dấu bảng điểm "đạt" trước khi duyệt.');
    const proofS = await tx.get(proofDoc(appDocId));
    need(proofS.exists && Number(proofS.data().gpaScore) >= M9_CONFIG.MIN_GPA, 'Điểm chưa đạt ngưỡng ' + M9_CONFIG.MIN_GPA + '.');
    const stats = profS.exists && profS.data().stats ? profS.data().stats : { totalVerifiedVersions: 0, reportedDocsCount: 0, confirmedWrongVersionsCount: 0, confirmedWrongRate: 0 };
    tx.update(appRef, Object.assign({ status: 'approved' }, base));
    tx.set(profRef, { uid, displayName: a.authorName || uid, school: 'UEH', stats, dailyReward: (profS.exists && profS.data().dailyReward) || { dateVN: '', totalKD: 0 },
      activeSubjects: { [code]: { status: 'active', learnedSemester: a.learnedSemester || 'chưa xác định', approvedAt: Date.now(), approvedBy: uname } }, updatedAt: FV.serverTimestamp() }, { merge: true });
    return { ok: true };
  });
});

exports.m9_claimDocument = callable(async req => {
  const { role } = await roleOf(req); const uid = req.auth.uid;
  const docId = idArg((req.data || {}).docId, 'docId'), contentVersion = versionArg((req.data || {}).contentVersion);
  const name = await displayName(uid);
  return db.runTransaction(async tx => {
    const dRef = D('documents', docId), vRef = D('m5_verifications', docId + '_v' + contentVersion), pRef = D('m5_reviewer_profiles', uid);
    const [dS, vS, pS] = await Promise.all([tx.get(dRef), tx.get(vRef), tx.get(pRef)]);
    need(dS.exists, 'Không thấy tài liệu.', 'not-found');
    const d = dS.data(); need(d.status === 'approved', 'Tài liệu chưa được duyệt hiển thị.');
    need(d.uid !== uid, 'Không thể tự bảo chứng bài của mình.', 'permission-denied');
    need(verOf(d) === Number(contentVersion), 'Phiên bản tài liệu đã thay đổi, hãy tải lại.');
    const prof = pS.exists ? pS.data() : null; need(isActive(prof, d.subject), 'Bạn chưa là người bảo chứng đang hoạt động của môn này.', 'permission-denied');
    if (vS.exists) {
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
    if (d.contentVersion == null) tx.update(dRef, { contentVersion: 1, targetSemester: d.targetSemester || 'chưa xác định' });
    return { ok: true };
  });
});

exports.m9_reassignClaim = callable(async req => {
  const { role } = await roleOf(req); const uid = req.auth.uid, staff = ['admin', 'main_admin'].includes(role);
  const docId = idArg((req.data || {}).docId, 'docId'), contentVersion = versionArg((req.data || {}).contentVersion);
  const { action } = req.data || {};
  return db.runTransaction(async tx => {
    const vRef = D('m5_verifications', docId + '_v' + contentVersion), vS = await tx.get(vRef);
    need(vS.exists && vS.data().status === 'claimed', 'Bài không ở trạng thái đang nhận.');
    const v = vS.data(), hist = (v.claimHistory || []);
    if (action === 'release') {
      need(v.reviewerUid === uid || staff, 'Bạn không giữ bài này.', 'permission-denied');
      tx.update(vRef, { status: 'released', claimHistory: hist.concat([{ uid: v.reviewerUid, action: 'release', at: Date.now(), by: uid }]), updatedAt: FV.serverTimestamp() });
    } else if (action === 'reassign') {
      need(staff, 'Chỉ Phó Tướng/Admin chính được chuyển bài.', 'permission-denied');
      const newReviewerUid = idArg((req.data || {}).newReviewerUid, 'newReviewerUid');
      const [dS, pS] = await Promise.all([tx.get(D('documents', docId)), tx.get(D('m5_reviewer_profiles', newReviewerUid))]);
      need(dS.exists && dS.data().uid !== newReviewerUid && isActive(pS.exists ? pS.data() : null, dS.data().subject), 'Người nhận mới không hợp lệ.');
      tx.update(vRef, { reviewerUid: newReviewerUid, reviewerName: pS.data().displayName || newReviewerUid, claimHistory: hist.concat([{ uid: newReviewerUid, action: 'reassign', at: Date.now(), by: uid }]), updatedAt: FV.serverTimestamp() });
    } else throw new HttpsError('invalid-argument', 'Hành động không hợp lệ.');
    return { ok: true };
  });
});

exports.m9_submitVerification = callable(async req => {
  await roleOf(req); const uid = req.auth.uid;
  const docId = idArg((req.data || {}).docId, 'docId'), contentVersion = versionArg((req.data || {}).contentVersion);
  const { checklist, targetSemester } = req.data || {};
  need(checklist && checklist.correctAnswers === true && checklist.correctLecturer === true && checklist.stillRelevant === true, 'Cần hoàn thành đủ checklist.', 'invalid-argument');
  const eventId = `VERIFY_${docId}_v${contentVersion}_${uid}`;
  return db.runTransaction(async tx => {
    const refs = { d: D('documents', docId), v: D('m5_verifications', docId + '_v' + contentVersion), p: D('m5_reviewer_profiles', uid), l: D('m5_kd_ledger', eventId) };
    const [dS, vS, pS, lS] = await Promise.all([tx.get(refs.d), tx.get(refs.v), tx.get(refs.p), tx.get(refs.l)]);
    if (lS.exists) return { ok: true, alreadyProcessed: true, amount: lS.data().amount };
    need(dS.exists && vS.exists && pS.exists, 'Không thấy dữ liệu.', 'not-found');
    const d = dS.data(), v = vS.data(), prof = pS.data();
    need(v.status === 'claimed' && v.reviewerUid === uid, 'Bạn không giữ bài này.', 'permission-denied');
    need(d.uid !== uid, 'Không thể tự bảo chứng bài của mình.', 'permission-denied');
    need(verOf(d) === Number(contentVersion), 'Phiên bản đã thay đổi.');
    need(isActive(prof, d.subject), 'Quyền bảo chứng môn này đang bị đình chỉ.', 'permission-denied');
    const today = dateVN(), dr = prof.dailyReward || {}, soFar = dr.dateVN === today ? dr.totalKD || 0 : 0;
    const amount = Math.max(0, Math.min(M9_CONFIG.REWARD_PER_DOC, M9_CONFIG.DAILY_CAP_KD - soFar));
    const tsem = String(targetSemester || d.targetSemester || 'chưa xác định').slice(0, 40);
    const stats = Object.assign({ totalVerifiedVersions: 0, reportedDocsCount: 0, confirmedWrongVersionsCount: 0 }, prof.stats || {}); stats.totalVerifiedVersions += 1; stats.confirmedWrongRate = rate(stats);
    const sc = prof.activeSubjects[subjectCode(d.subject)];
    tx.update(refs.v, { status: 'verified', checklist: { correctAnswers: true, correctLecturer: true, stillRelevant: true }, docTargetSemester: tsem, verifiedAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() });
    tx.update(refs.d, { contentVersion: verOf(d), targetSemester: tsem, m9Badge: { status: 'verified', contentVersion: verOf(d), reviewerUid: uid, reviewerName: prof.displayName || v.reviewerName, subject: d.subject, learnedSemester: sc.learnedSemester || 'chưa xác định', targetSemester: tsem, verifiedAt: Date.now() } });
    tx.update(refs.p, { stats, dailyReward: { dateVN: today, totalKD: soFar + amount }, updatedAt: FV.serverTimestamp() });
    tx.set(refs.l, { eventId, uid, eventType: 'M9_VERIFY_REWARD', docId, contentVersion: verOf(d), amount, dateVN: today, dailyTotalAfter: soFar + amount, createdAt: FV.serverTimestamp() });
    if (amount > 0) tx.set(userInfo(uid), { kdCoins: FV.increment(amount) }, { merge: true });
    return { ok: true, amount };
  });
});

exports.m9_submitReport = callable(async req => {
  await roleOf(req); const uid = req.auth.uid;
  const docId = idArg((req.data || {}).docId, 'docId'), contentVersion = versionArg((req.data || {}).contentVersion);
  const { reason, detail } = req.data || {};
  need(typeof reason === 'string' && reason.trim() && reason.length <= 500, 'Lý do không hợp lệ (1–500 ký tự).', 'invalid-argument');
  return db.runTransaction(async tx => {
    const rId = `${docId}_v${contentVersion}_${uid}`, rRef = D('m5_reports', rId), vRef = D('m5_verifications', docId + '_v' + contentVersion), dRef = D('documents', docId);
    const openQ = C('m5_reports').where('docId', '==', docId).where('contentVersion', '==', Number(contentVersion)).where('status', '==', 'OPEN').limit(M9_CONFIG.REPORT_THRESHOLD_N);
    const [rS, vS, dS, openS] = await Promise.all([tx.get(rRef), tx.get(vRef), tx.get(dRef), tx.get(openQ)]);
    need(dS.exists, 'Không thấy tài liệu.', 'not-found');
    need(dS.data().uid !== uid, 'Không thể báo cáo bài của chính mình.', 'permission-denied');
    need(verOf(dS.data()) === Number(contentVersion), 'Phiên bản đã thay đổi.');
    if (rS.exists && rS.data().status === 'OPEN') return { ok: true, alreadyOpen: true };
    const count = openS.size + 1;
    const v = vS.exists ? vS.data() : null, suspended = !!v && v.status === 'verified' && count >= M9_CONFIG.REPORT_THRESHOLD_N;
    const pRef = suspended ? D('m5_reviewer_profiles', v.reviewerUid) : null, pS = pRef ? await tx.get(pRef) : null;
    tx.set(rRef, { docId, contentVersion: Number(contentVersion), reporterUid: uid, reason: reason.trim(), detail: String(detail || '').slice(0, 1000), status: 'OPEN', resolutionId: null, resolvedBy: null, resolvedAt: null, updatedAt: FV.serverTimestamp(), createdAt: rS.exists ? rS.data().createdAt : FV.serverTimestamp() });
    if (suspended) {
      tx.update(vRef, { status: 'suspended_by_reports', updatedAt: FV.serverTimestamp() });
      tx.update(dRef, { 'm9Badge.status': 'suspended' });
      if (pS.exists && !v.reportedCounted) { tx.update(pRef, { 'stats.reportedDocsCount': FV.increment(1), updatedAt: FV.serverTimestamp() }); tx.update(vRef, { reportedCounted: true }); }
    }
    return { ok: true, suspended };
  });
});

exports.m9_resolveReports = callable(async req => {
  const { uname } = await needMain(req);
  const docId = idArg((req.data || {}).docId, 'docId'), contentVersion = versionArg((req.data || {}).contentVersion);
  const { verdict, resolutionId } = req.data || {};
  need(['valid', 'invalid'].includes(verdict) && typeof resolutionId === 'string' && /^[^\/\s]{1,300}$/.test(resolutionId), 'Tham số không hợp lệ.', 'invalid-argument');
  return db.runTransaction(async tx => {
    const vRef = D('m5_verifications', docId + '_v' + contentVersion), dRef = D('documents', docId);
    const openQ = C('m5_reports').where('docId', '==', docId).where('contentVersion', '==', Number(contentVersion)).where('status', '==', 'OPEN').limit(400);
    const [vS, dS, openS] = await Promise.all([tx.get(vRef), tx.get(dRef), tx.get(openQ)]);
    need(vS.exists, 'Không thấy bản ghi bảo chứng.', 'not-found');
    const v = vS.data(); if (v.lastResolutionId === resolutionId) return { ok: true, alreadyProcessed: true };
    const pRef = D('m5_reviewer_profiles', v.reviewerUid), pS = await tx.get(pRef), prof = pS.exists ? pS.data() : null, hasMore = openS.size === 400;
    const stamp = { resolutionId, resolvedBy: uname, resolvedAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() };
    openS.docs.forEach(r => tx.update(r.ref, Object.assign({ status: verdict === 'valid' ? 'RESOLVED_VALID' : 'RESOLVED_INVALID' }, stamp)));
    if (verdict === 'invalid') {
      if (v.status === 'suspended_by_reports') { tx.update(vRef, { status: 'verified', lastResolutionId: resolutionId, updatedAt: FV.serverTimestamp() }); if (dS.exists) tx.update(dRef, { 'm9Badge.status': 'verified' }); }
      else tx.update(vRef, { lastResolutionId: resolutionId, updatedAt: FV.serverTimestamp() });
      return { ok: true, hasMore };
    }
    tx.update(vRef, { status: 'revoked_wrong', lastResolutionId: resolutionId, updatedAt: FV.serverTimestamp() });
    if (dS.exists) tx.update(dRef, { 'm9Badge.status': 'none' });
    if (prof && v.status !== 'revoked_wrong') {
      const stats = Object.assign({ totalVerifiedVersions: 0, reportedDocsCount: 0, confirmedWrongVersionsCount: 0 }, prof.stats || {}); stats.confirmedWrongVersionsCount += 1; stats.confirmedWrongRate = rate(stats);
      const upd = { stats, updatedAt: FV.serverTimestamp() };
      if (M9_CONFIG.WRONG_PENALTY_ENABLED) {
        const sc = subjectCode(dS.exists ? dS.data().subject : v.subjectCode), lId = `AUDIT_${docId}_v${contentVersion}_${resolutionId}`;
        tx.set(D('m5_kd_ledger', lId), { eventId: lId, uid: v.reviewerUid, eventType: 'M9_AUDIT_PENALTY', docId, contentVersion: Number(contentVersion), amount: -M9_CONFIG.REWARD_PER_DOC, dateVN: dateVN(), dailyTotalAfter: (prof.dailyReward || {}).totalKD || 0, createdAt: FV.serverTimestamp() });
        tx.set(userInfo(v.reviewerUid), { kdCoins: FV.increment(-M9_CONFIG.REWARD_PER_DOC) }, { merge: true });
        if (stats.confirmedWrongRate > M9_CONFIG.AUTO_SUSPEND_RATE) upd[`activeSubjects.${sc}.status`] = 'suspended';
      }
      tx.update(pRef, upd);
    }
    return { ok: true, hasMore };
  });
});

exports.m9_claimLegacyReward = callable(async req => {
  await roleOf(req); const uid = req.auth.uid, { type } = req.data || {};
  if (type !== 'doc') throw new HttpsError('unimplemented', 'Nhiệm vụ KD cần danh mục nhiệm vụ phía server (xem README).');
  const snap = await C('documents').where('uid', '==', uid).where('status', '==', 'approved').select('rewardClaimed').limit(500).get();
  const mine = snap.docs.filter(s => !s.data().rewardClaimed).slice(0, 20);
  const today = dateVN(), capRef = db.doc(`artifacts/${M9_CONFIG.APP_ID}/private/m9/daily/${uid}_${today}`);
  let total = 0;
  for (const s of mine) {
    total += await db.runTransaction(async tx => {
      const lId = `LEGACY_DOC_${s.id}`, lRef = D('m5_kd_ledger', lId), [lS, dS, cS] = await Promise.all([tx.get(lRef), tx.get(s.ref), tx.get(capRef)]);
      const soFar = cS.exists ? cS.data().totalKD || 0 : 0;
      if (lS.exists || !dS.exists || dS.data().uid !== uid || dS.data().status !== 'approved' || dS.data().rewardClaimed) return 0;
      if (soFar + M9_CONFIG.LEGACY_DOC_REWARD > M9_CONFIG.LEGACY_DAILY_CAP_KD) return 0;
      tx.set(capRef, { uid, totalKD: soFar + M9_CONFIG.LEGACY_DOC_REWARD });
      tx.set(lRef, { eventId: lId, uid, eventType: 'LEGACY_DOC_REWARD', docId: s.id, contentVersion: null, amount: M9_CONFIG.LEGACY_DOC_REWARD, dateVN: today, dailyTotalAfter: soFar + M9_CONFIG.LEGACY_DOC_REWARD, createdAt: FV.serverTimestamp() });
      tx.update(s.ref, { rewardClaimed: true });
      tx.set(userInfo(uid), { kdCoins: FV.increment(M9_CONFIG.LEGACY_DOC_REWARD) }, { merge: true });
      return M9_CONFIG.LEGACY_DOC_REWARD;
    });
  }
  return { ok: true, amount: total };
});

exports.m9_updateDocumentContent = callable(async req => {
  const { role } = await roleOf(req); const uid = req.auth.uid, { patch } = req.data || {}, docId = idArg((req.data || {}).docId, 'docId');
  const ALLOWED = ['url', 'title', 'subject', 'teacher', 'note', 'type', 'targetSemester'];
  need(patch && typeof patch === 'object' && Object.keys(patch).length && Object.keys(patch).every(k => ALLOWED.includes(k)), 'Trường sửa không hợp lệ.', 'invalid-argument');
  need(Object.values(patch).every(v => typeof v === 'string' && v.length <= 500) && (patch.url === undefined || webUrl(patch.url)), 'Nội dung sửa hoặc đường link không hợp lệ.', 'invalid-argument');
  return db.runTransaction(async tx => {
    const dRef = D('documents', docId), dS = await tx.get(dRef); need(dS.exists, 'Không thấy tài liệu.', 'not-found');
    const d = dS.data(); need(d.uid === uid || role !== 'user', 'Không có quyền sửa.', 'permission-denied');
    const old = verOf(d), vRef = D('m5_verifications', docId + '_v' + old), vS = await tx.get(vRef);
    const clean = {}; Object.keys(patch).forEach(k => { clean[k] = patch[k]; });
    tx.update(dRef, Object.assign(clean, { contentVersion: old + 1, m9Badge: null }));
    if (vS.exists && vS.data().status !== 'superseded') tx.update(vRef, { status: 'superseded', updatedAt: FV.serverTimestamp() });
    return { ok: true, contentVersion: old + 1 };
  });
});
