import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createExamEngine,
  getActiveStudentKeyPrefix,
  clearWorkspaceStorage,
  sha256Hex
} from '../js/exam_engine.mjs';

function createFakeStorage() {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    key(idx) {
      return Array.from(store.keys())[idx] ?? null;
    },
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    _dump() {
      return store;
    }
  };
}

function createFakeTransport({ validExamPin = '1234', validPassword = 'pass' } = {}) {
  const activeTokens = new Map();
  const submissions = [];
  let shouldFailNetwork = false;

  return {
    setNetworkFailure(flag) {
      shouldFailNetwork = flag;
    },
    getSubmissionsLog() {
      return submissions;
    },
    getActiveToken(studentId) {
      return activeTokens.get(studentId);
    },
    async login({ studentId, password, examPin, studentName, classroom }) {
      if (shouldFailNetwork) throw new Error('Network unavailable');
      if (examPin !== validExamPin) {
        return { ok: false, error: 'รหัสเข้าสอบ (Exam PIN) ไม่ถูกต้อง' };
      }
      if (password && password !== validPassword) {
        return { ok: false, error: 'รหัสผ่านนักเรียนไม่ถูกต้อง' };
      }
      const token = `tok_${studentId}_${activeTokens.size + 1}_${Date.now()}`;
      activeTokens.set(studentId, token);
      return {
        ok: true,
        sessionToken: token,
        student: { id: studentId, name: studentName || 'นักเรียนทดสอบ', classroom: classroom || 'ม.4/1' }
      };
    },
    async submitExam(payload) {
      if (shouldFailNetwork) throw new Error('Network unavailable');
      const expectedToken = activeTokens.get(payload.student.id);
      if (expectedToken && payload.sessionToken !== expectedToken) {
        return { ok: false, code: 'SESSION_INVALIDATED', error: 'บัญชีนี้ถูกเข้าสู่ระบบจากเครื่องอื่นแล้ว (Single Active Session)' };
      }
      submissions.push(payload);
      return { ok: true, driveUrl: 'https://drive.google.com/drive/folders/mock123' };
    }
  };
}

test('student logs in with valid credentials and exam PIN, enters AGREEMENT phase, and enforces Single Active Session', async () => {
  const storage = createFakeStorage();
  const transport = createFakeTransport({ validExamPin: '1234', validPassword: 'secret' });

  const engine = createExamEngine({
    examId: 'quiz_m4_1',
    durationSeconds: 3000,
    masterPin: '9999',
    storage,
    transport
  });

  // Invalid PIN fails
  const badRes = await engine.login({
    studentId: '40125',
    password: 'secret',
    examPin: '0000',
    studentName: 'สมชาย รักเรียน',
    classroom: 'ม.4/1'
  });
  assert.equal(badRes.ok, false);
  assert.equal(engine.getState().phase, 'LOGIN');

  // Valid login succeeds
  const okRes = await engine.login({
    studentId: '40125',
    password: 'secret',
    examPin: '1234',
    studentName: 'สมชาย รักเรียน',
    classroom: 'ม.4/1'
  });
  assert.equal(okRes.ok, true);
  const state = engine.getState();
  assert.equal(state.phase, 'AGREEMENT');
  assert.equal(state.student.id, '40125');
  assert.ok(state.sessionToken);

  // Second device logging in updates active token on server -> first device submission fails SESSION_INVALIDATED
  const device2 = createExamEngine({
    examId: 'quiz_m4_1',
    durationSeconds: 3000,
    masterPin: '9999',
    storage: createFakeStorage(),
    transport
  });
  await device2.login({
    studentId: '40125',
    password: 'secret',
    examPin: '1234',
    studentName: 'สมชาย รักเรียน',
    classroom: 'ม.4/1'
  });

  engine.startExam();
  const subRes = await engine.submitExam({});
  assert.equal(subRes.ok, false);
  assert.equal(subRes.code, 'SESSION_INVALIDATED');
});

test('lockout persists across F5 reload, preserves answers & strokes, and unlocks only with valid Master PIN hash', async () => {
  const storage = createFakeStorage();
  const transport = createFakeTransport();
  const pinHash = await sha256Hex('9999');

  const engine = createExamEngine({
    examId: 'quiz_m4_1',
    durationSeconds: 3000,
    masterPinHash: pinHash,
    storage,
    transport,
    nowProvider: () => new Date('2026-11-30T10:15:00+07:00')
  });

  await engine.login({ studentId: '40126', password: 'pass', examPin: '1234', studentName: 'มานี มีนา', classroom: 'ม.4/2' });
  engine.startExam();

  // Student selects MCQ answer and draws a stroke on question 2
  engine.setCurrentQuestion(1);
  engine.recordAnswer(1, { textValue: '2*sqrt(7) - sqrt(2)' });
  engine.recordStrokes(1, [{ tool: 'pen', color: '#1e293b', width: 2.5, points: [{ x: 10, y: 10 }, { x: 50, y: 50 }] }]);

  // Tick 10 seconds
  for (let i = 0; i < 10; i++) engine.tickTimer();
  assert.equal(engine.getState().remainingSeconds, 2990);

  // Trigger window blur violation
  const triggered = engine.handleViolation('สลับหน้าต่าง (Window Blur)');
  assert.equal(triggered, true);
  assert.equal(engine.getState().phase, 'LOCKED');
  assert.equal(engine.getState().incidentLogs.length, 1);

  // Simulate student hitting F5 (new engine instance restores from localStorage)
  const reloadedEngine = createExamEngine({
    examId: 'quiz_m4_1',
    durationSeconds: 3000,
    masterPinHash: pinHash,
    storage,
    transport
  });
  const restored = reloadedEngine.restoreSession();
  assert.equal(restored, true);

  const rehydratedState = reloadedEngine.getState();
  assert.equal(rehydratedState.phase, 'LOCKED', 'Must stay LOCKED after browser refresh');
  assert.equal(rehydratedState.remainingSeconds, 2990);
  assert.equal(rehydratedState.answers[1].textValue, '2*sqrt(7) - sqrt(2)');
  assert.equal(rehydratedState.strokeHistory[1].length, 1);
  assert.equal(rehydratedState.incidentLogs[0].question, 2);

  // Wrong PIN fails
  const badUnlock = await reloadedEngine.unlockWithPin('1111');
  assert.equal(badUnlock.ok, false);
  assert.equal(reloadedEngine.getState().phase, 'LOCKED');

  // Correct PIN unlocks back to ACTIVE
  const goodUnlock = await reloadedEngine.unlockWithPin('9999');
  assert.equal(goodUnlock.ok, true);
  assert.equal(reloadedEngine.getState().phase, 'ACTIVE');
});

test('handles offline network failure gracefully on submission and recovers on retry', async () => {
  const storage = createFakeStorage();
  const transport = createFakeTransport();

  const engine = createExamEngine({
    examId: 'midterm_m4',
    durationSeconds: 3300,
    masterPin: '9999',
    storage,
    transport
  });

  await engine.login({ studentId: '40127', password: 'pass', examPin: '1234', studentName: 'ปิติ', classroom: 'ม.4/1' });
  engine.startExam();
  engine.recordAnswer(0, { choiceId: 'ข' });

  // Simulate school Wi-Fi drop during submit
  transport.setNetworkFailure(true);
  const failedSub = await engine.submitExam({ '1': 'data:image/png;base64,AAA' });
  assert.equal(failedSub.ok, false);
  assert.equal(failedSub.networkError, true);
  assert.equal(engine.getState().pendingRetry, true);
  assert.equal(engine.getState().phase, 'ACTIVE');

  // Wi-Fi comes back -> retry submission succeeds
  transport.setNetworkFailure(false);
  const retrySub = await engine.submitExam({ '1': 'data:image/png;base64,AAA' });
  assert.equal(retrySub.ok, true);
  assert.equal(engine.getState().phase, 'SUBMITTED');
  assert.equal(engine.getState().pendingRetry, false);
  assert.equal(transport.getSubmissionsLog().length, 1);
  assert.equal(transport.getSubmissionsLog()[0].answers[0].choiceId, 'ข');
});

test('fail-closed: reject unlock with empty or default 9999 PIN when no masterPin/masterPinHash is configured', async () => {
  const storage = createFakeStorage();
  const transport = createFakeTransport();

  const engine = createExamEngine({
    examId: 'quiz_m4_1',
    durationSeconds: 3000,
    storage,
    transport
  });

  await engine.login({ studentId: '40128', password: 'pass', examPin: '1234', studentName: 'ทดสอบ', classroom: 'ม.4/1' });
  engine.startExam();
  engine.handleViolation('สลับแท็บ');
  assert.equal(engine.getState().phase, 'LOCKED');

  // Previously hardcoded default '9999' must NOT unlock when not configured
  const attempt9999 = await engine.unlockWithPin('9999');
  assert.equal(attempt9999.ok, false);
  assert.equal(engine.getState().phase, 'LOCKED');

  // Student logout is also forbidden
  const attemptLogout = await engine.logout();
  assert.equal(attemptLogout.ok, false);
  assert.equal(attemptLogout.code, 'STUDENT_LOGOUT_FORBIDDEN');
});

test('prevents duplicate concurrent submitExam calls and preserves SUBMITTED state across F5 reload', async () => {
  const storage = createFakeStorage();
  let resolveSubmit;
  const transport = {
    async login({ studentId }) {
      return { ok: true, sessionToken: `tok_${studentId}`, student: { id: studentId, name: 'สมหญิง', classroom: 'ม.4/1' } };
    },
    submitExam() {
      return new Promise((resolve) => {
        resolveSubmit = resolve;
      });
    }
  };

  const engine = createExamEngine({
    examId: 'quiz_m4_1',
    durationSeconds: 3000,
    storage,
    transport
  });

  await engine.login({ studentId: '40129', examPin: '1234' });
  engine.startExam();
  engine.recordAnswer(0, { textValue: '42' });

  // Start first submission (remains in SUBMITTING until resolved)
  const firstSubmitPromise = engine.submitExam({ '0': 'data:image/png;base64,AAA' });
  assert.equal(engine.getState().phase, 'SUBMITTING');

  // Second concurrent submitExam call must be rejected cleanly
  const dupRes = await engine.submitExam({ '0': 'data:image/png;base64,AAA' });
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.inProgress, true);

  resolveSubmit({ ok: true, submissionId: 'sub_999', message: 'ส่งเรียบร้อย' });
  const firstRes = await firstSubmitPromise;
  assert.equal(firstRes.ok, true);
  assert.equal(engine.getState().phase, 'SUBMITTED');

  // Simulate F5 reload after SUBMITTED -> restores SUBMITTED phase & receipt, then clearSavedSession resets device cleanly
  const reloadedEngine = createExamEngine({
    examId: 'quiz_m4_1',
    durationSeconds: 3000,
    storage,
    transport
  });
  assert.equal(reloadedEngine.restoreSession(), true);
  assert.equal(reloadedEngine.getState().phase, 'SUBMITTED');
  assert.equal(reloadedEngine.getState().submissionReceipt.submissionId, 'sub_999');
  assert.equal(reloadedEngine.getState().answers[0].textValue, '42');

  // When returning to login or reloading from SUBMITTED, clearSavedSession wipes local state for next examinee
  reloadedEngine.clearSavedSession();
  assert.equal(reloadedEngine.getState().phase, 'LOGIN');
  assert.equal(reloadedEngine.restoreSession(), false);
  assert.equal(storage.getItem('lockdown_exam_state_quiz_m4_1_40129'), null);
});

test('remoteUnlock transitions LOCKED back to ACTIVE while preserving incidentLogs for audit', async () => {
  const storage = createFakeStorage();
  const transport = createFakeTransport();

  const engine = createExamEngine({
    examId: 'quiz_m4_1',
    durationSeconds: 3000,
    storage,
    transport
  });

  await engine.login({ studentId: '40130', examPin: '1234', studentName: 'วิชัย', classroom: 'ม.4/1' });
  engine.startExam();
  engine.handleViolation('สลับแท็บ');
  assert.equal(engine.getState().phase, 'LOCKED');
  assert.equal(engine.getState().incidentLogs.length, 1);

  const unlockRes = engine.remoteUnlock();
  assert.equal(unlockRes.ok, true);
  assert.equal(unlockRes.remoteUnlocked, true);
  assert.equal(engine.getState().phase, 'ACTIVE');
  assert.equal(engine.getState().incidentLogs.length, 1);

  // Paper sections persist per question across reload
  engine.recordPaperSections(2, 3);
  assert.equal(engine.getState().paperSections[2], 3);
  const reloaded = createExamEngine({ examId: 'quiz_m4_1', durationSeconds: 3000, storage, transport });
  assert.equal(reloaded.restoreSession('40130'), true);
  assert.equal(reloaded.getState().paperSections[2], 3);
});

test('tenantKey isolates localStorage sessions across teachers even when examId and studentId match', async () => {
  const storage = createFakeStorage();
  const transport = createFakeTransport();

  const defaultEngine = createExamEngine({
    examId: 'midterm_2569',
    tenantKey: 'default',
    durationSeconds: 3000,
    storage,
    transport
  });
  await defaultEngine.login({ studentId: '40131', examPin: '1234', studentName: 'กิตติ', classroom: 'ม.5/1' });
  defaultEngine.startExam();
  defaultEngine.recordAnswer(0, { choiceId: 'ก' });

  const rruEngine = createExamEngine({
    examId: 'midterm_2569',
    tenantKey: 'rru',
    durationSeconds: 3000,
    storage,
    transport
  });
  // Must NOT restore default teacher's session into rru workspace
  assert.equal(rruEngine.restoreSession(), false);

  await rruEngine.login({ studentId: '40131', examPin: '1234', studentName: 'กิตติ', classroom: 'ม.5/1' });
  rruEngine.startExam();
  rruEngine.recordAnswer(0, { choiceId: 'ง' });

  // Active student prefixes must remain distinct
  const defKeys = Array.from(storage._dump().keys()).filter((k) => k.startsWith(getActiveStudentKeyPrefix('default')));
  const rruKeys = Array.from(storage._dump().keys()).filter((k) => k.startsWith(getActiveStudentKeyPrefix('rru')));
  assert.deepEqual(defKeys, ['lockdown_exam_state_active_student_midterm_2569']);
  assert.deepEqual(rruKeys, ['lockdown_exam_tenant_rru_state_active_student_midterm_2569']);

  // Clearing rru workspace storage preserves default teacher's saved answers
  clearWorkspaceStorage(storage, 'rru');
  const rruAfterClear = createExamEngine({ examId: 'midterm_2569', tenantKey: 'rru', storage, transport });
  assert.equal(rruAfterClear.restoreSession(), false);

  const defAfterClear = createExamEngine({ examId: 'midterm_2569', tenantKey: 'default', storage, transport });
  assert.equal(defAfterClear.restoreSession(), true);
  assert.equal(defAfterClear.getState().answers[0].choiceId, 'ก');
});
