import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.GCLOUD_PROJECT = 'khaidayy-hub';
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
const require = createRequire(import.meta.url);
const fns = require('../index.js');
const { getApp, deleteApp } = require('firebase-admin/app');
const db = require('firebase-admin/firestore').getFirestore();
const ROOT = 'artifacts/1:391963324847:web:0f2a0f49af7710f67a3f5a';
const D = (col, id) => db.doc(`${ROOT}/public/data/${col}/${id}`);
const info = uid => db.doc(`${ROOT}/users/${uid}/profile/info`);
const call = (name, uid, email, data, token = {}) => fns[name].run({ auth: uid && { uid, token: { email, ...token } }, data, rawRequest: {} });
const code = c => e => e.code === c;
const HOUR = 3600000;
const okList = { correctAnswers: true, correctLecturer: true, stillRelevant: true };

beforeEach(async () => {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/khaidayy-hub/databases/(default)/documents`, { method: 'DELETE' });
  await D('documents', 'd1').set({ uid: 'alice', subject: 'Vi mô', status: 'approved', title: 'Đề', url: 'https://a.vn/x' });
  await D('tempAdmins', 'mod1').set({ uid: 'mod', role: 'mod', expiresAt: Date.now() + HOUR });
  await D('tempAdmins', 'cu').set({ role: 'admin', expiresAt: Date.now() + HOUR });
  await D('m5_reviewer_profiles', 'rev').set({ uid: 'rev', displayName: 'R', activeSubjects: { 'Vi_mô': { status: 'active', learnedSemester: 'HK1' } } });
});
after(() => deleteApp(getApp()));

const edit = (uid, email, token) => call('m9_updateDocumentContent', uid, email, { docId: 'd1', patch: { title: 'Mới' } }, token);

test('Quyền mod chỉ theo đúng uid và email nội bộ', async () => {
  await assert.rejects(edit('la', 'mod1@gmail.com', { email_verified: true }), code('permission-denied'));
  await assert.rejects(edit('la', 'mod1@khaidayyhub.com'), code('permission-denied'));
  await assert.rejects(edit('la', 'cu@khaidayyhub.com'), code('permission-denied'));
  await assert.rejects(call('m9_updateDocumentContent', '', '', {}), code('unauthenticated'));
  assert.equal((await edit('mod', 'MOD1@khaidayyhub.com')).contentVersion, 2);
});

test('Email trùng tên với admin chính ở miền khác không có quyền', async () => {
  const review = (email, token) => call('m9_reviewApplication', 'x', email, { appDocId: 'rev_Vi_mô', action: 'suspend' }, token);
  for (const mail of ['khaianhxuanai@gmail.com', 'khaianhxuanai@st.ueh.edu.vn', 'khaianhxuanai@khaidayyhub.com.vn']) await assert.rejects(review(mail, { email_verified: true }), code('permission-denied'), mail);
  await review('khaianhxuanai@khaidayyhub.com');
  assert.equal((await D('m5_reviewer_profiles', 'rev').get()).data().activeSubjects['Vi_mô'].status, 'suspended');
});

test('Id và số phiên bản lạ bị từ chối', async () => {
  for (const docId of ['', 'a/b', '../x', 'a/b/c', 1, null, { a: 1 }, 'x'.repeat(200)]) await assert.rejects(call('m9_claimDocument', 'rev', 'rev@khaidayyhub.com', { docId, contentVersion: 1 }), code('invalid-argument'), String(docId));
  for (const contentVersion of [0, -1, 1.5, '1', NaN, Infinity, null, '1/x']) await assert.rejects(call('m9_submitReport', 'bob', 'bob@khaidayyhub.com', { docId: 'd1', contentVersion, reason: 'sai' }), code('invalid-argument'), String(contentVersion));
  await assert.rejects(call('m9_reviewApplication', 'x', 'khaianhxuanai@khaidayyhub.com', { appDocId: 'rev_a/b', action: 'suspend' }), code('invalid-argument'));
});

test('Sửa tài liệu: chỉ nhận link web và chữ', async () => {
  const patch = p => call('m9_updateDocumentContent', 'alice', 'alice@khaidayyhub.com', { docId: 'd1', patch: p });
  for (const p of [{ url: 'javascript:alert(1)' }, { url: 'data:text/html,x' }, { title: { a: 1 } }, { status: 'approved' }, {}, { rewardClaimed: false }]) await assert.rejects(patch(p), code('invalid-argument'), JSON.stringify(p));
  await patch({ url: 'https://b.vn/y' });
  await assert.rejects(call('m9_updateDocumentContent', 'bob', 'bob@khaidayyhub.com', { docId: 'd1', patch: { title: 'x' } }), code('permission-denied'));
});

test('Bảo chứng rồi bị báo cáo đủ số lần thì tạm khóa', async () => {
  await call('m9_claimDocument', 'rev', 'rev@khaidayyhub.com', { docId: 'd1', contentVersion: 1 });
  const submit = () => call('m9_submitVerification', 'rev', 'rev@khaidayyhub.com', { docId: 'd1', contentVersion: 1, checklist: { ...okList, la: 1 } });
  assert.equal((await submit()).amount, 15);
  assert.equal((await submit()).alreadyProcessed, true);
  assert.equal((await info('rev').get()).data().kdCoins, 15);
  assert.deepEqual((await D('m5_verifications', 'd1_v1').get()).data().checklist, okList);
  const report = uid => call('m9_submitReport', uid, uid + '@khaidayyhub.com', { docId: 'd1', contentVersion: 1, reason: 'sai' });
  assert.equal((await report('b1')).suspended, false);
  assert.equal((await report('b1')).alreadyOpen, true);
  assert.equal((await report('b2')).suspended, false);
  assert.equal((await report('b3')).suspended, true);
  const resolve = resolutionId => call('m9_resolveReports', 'x', 'khaianhxuanai@khaidayyhub.com', { docId: 'd1', contentVersion: 1, verdict: 'valid', resolutionId });
  assert.equal((await resolve('r1')).hasMore, false);
  await resolve('r2');
  const stats = (await D('m5_reviewer_profiles', 'rev').get()).data().stats;
  assert.equal(stats.confirmedWrongVersionsCount, 1);
  assert.equal(stats.reportedDocsCount, 1);
});

test('Nhận thưởng tài liệu có trần mỗi ngày', async () => {
  for (let i = 0; i < 6; i++) await D('documents', 'm' + i).set({ uid: 'alice', status: 'approved', subject: 'Vi mô' });
  const claim = () => call('m9_claimLegacyReward', 'alice', 'alice@khaidayyhub.com', { type: 'doc' });
  assert.equal((await claim()).amount, 60);
  assert.equal((await claim()).amount, 0);
  assert.equal((await info('alice').get()).data().kdCoins, 60);
});

test('Gọi dồn dập thì bị chặn', async () => {
  const hits = [];
  for (let i = 0; i < 40; i++) hits.push(await call('m9_claimLegacyReward', 'spam', 'spam@khaidayyhub.com', { type: 'doc' }).then(() => 'ok', e => e.code));
  assert.ok(hits.includes('resource-exhausted'));
});
