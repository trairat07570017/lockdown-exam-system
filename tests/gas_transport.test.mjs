import test from 'node:test';
import assert from 'node:assert/strict';
import { createGasTransport, resolveTeacherWorkspace, buildWorkspaceHref, TEACHER_WORKSPACES, DEFAULT_GAS_URL } from '../js/gas_transport.mjs';
import { EXAM_SETS } from '../js/exam_sets.mjs';

function createFakeStorage() {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); }
  };
}

test('demo mode handles full lifecycle: blind student submission (no scores leaked) and teacher rubric saveGrade', async () => {
  const storage = createFakeStorage();
  const customExamSets = {
    midterm_m4: {
      id: 'midterm_m4',
      title: 'Test Exam',
      subject: 'Math',
      durationSeconds: 3000,
      questions: [
        {
          id: 1,
          type: 'mcq',
          points: 1,
          promptHtml: 'Q1',
          choices: [{ id: 'ก', label: 'A' }, { id: 'ข', label: 'B' }],
          correctChoice: 'ข'
        },
        {
          id: 2,
          type: 'constructed',
          points: 5,
          promptHtml: 'Q2',
          requiresCanvas: true
        }
      ]
    }
  };
  const transport = createGasTransport({ examSets: customExamSets, storage });

  assert.equal(transport.isDemoMode(), true);

  const loginRes = await transport.login({
    examId: 'midterm_m4',
    studentId: '40199',
    examPin: '1234',
    studentName: 'ชูใจ',
    classroom: 'ม.4/1'
  });
  assert.equal(loginRes.ok, true);
  // Student examSet must NOT contain correctChoice
  assert.equal(loginRes.examSet.questions[0].correctChoice, undefined);

  // Student answers Q1 (correct 'ข') and Q2 (constructed)
  const subRes = await transport.submitExam({
    examId: 'midterm_m4',
    sessionToken: loginRes.sessionToken,
    student: loginRes.student,
    answers: {
      0: { choiceId: 'ข' },
      1: { textValue: '{4}' }
    },
    incidentLogs: [{ time: '10:05:00', reason: 'Blur', question: 2 }],
    canvasImages: { 1: 'data:image/png;base64,iVBORw0KGgoAAAANS' }
  });

  assert.equal(subRes.ok, true);
  // Blind grading: student response MUST NOT expose grading/mcqScore
  assert.equal(subRes.grading, undefined);
  assert.equal(subRes.mcqScore, undefined);

  const subs = await transport.getSubmissions('midterm_m4');
  assert.equal(subs.submissions.length, 1);
  assert.equal(subs.submissions[0].student.name, 'ชูใจ');
  assert.equal(subs.submissions[0].mcqScore, 1);

  const lazyImgs = await transport.getSubmissionImages({
    submissionId: subs.submissions[0].submissionId,
    questionIndices: [1]
  });
  assert.equal(lazyImgs.ok, true);
  assert.equal(lazyImgs.canvasImages[1], 'data:image/png;base64,iVBORw0KGgoAAAANS');

  // Teacher grades constructed Q2 (4.5 pts)
  const gradeRes = await transport.saveGrade({
    submissionId: subs.submissions[0].submissionId,
    examId: 'midterm_m4',
    rubricScores: { 1: 4.5 },
    teacherComment: 'แสดงวิธีทำครบถ้วนดีมาก',
    annotatedImages: { 1: 'data:image/png;base64,RED_PEN_OVERLAY' }
  });

  assert.equal(gradeRes.ok, true);
  assert.equal(gradeRes.submission.mcqScore, 1);
  assert.equal(gradeRes.submission.constructedScore, 4.5);
  assert.equal(gradeRes.submission.totalScore, 5.5);
  assert.equal(gradeRes.submission.gradingStatus, 'GRADED');
});

test('saveExamSet & getExamCatalog manage dynamic exam sets without leaking keys to students', async () => {
  const storage = createFakeStorage();
  const examSets = {};
  const transport = createGasTransport({ examSets, storage });

  await transport.saveExamSet({
    teacherPin: 'T1',
    examId: 'quiz_m5_1',
    examPin: '1234',
    proctorPin: '8888',
    isOpen: true,
    title: 'Complex Numbers Quiz',
    subject: 'ค32202',
    durationMinutes: 45,
    examJson: {
      questions: [
        { id: 1, type: 'mcq', points: 2, promptHtml: '$i^2 = ?$', choices: [{ id: 'ก', label: '-1' }, { id: 'ข', label: '1' }], correctChoice: 'ก' }
      ]
    }
  });

  const studentCat = await transport.getExamCatalog();
  assert.equal(studentCat.exams.length, 1);
  assert.equal(studentCat.exams[0].id, 'quiz_m5_1');
  assert.equal(studentCat.examSets, undefined);

  const teacherCat = await transport.getExamCatalog({ teacherPin: 'T1', includeExamSets: true });
  assert.equal(teacherCat.examSets.quiz_m5_1.questions[0].correctChoice, 'ก');
});

test('live GAS mode sends POST JSON with text/plain header to avoid CORS preflight', async () => {
  const capturedCalls = [];
  const fakeFetcher = async (url, opts) => {
    capturedCalls.push({ url, opts });
    return {
      ok: true,
      async json() { return { ok: true, sessionToken: 'live_tok_1', student: { id: '40100', name: 'A', classroom: '4/1' } }; }
    };
  };

  const transport = createGasTransport({
    gasUrl: 'https://script.google.com/macros/s/FAKE_ID/exec',
    examSets: EXAM_SETS,
    fetcher: fakeFetcher
  });

  assert.equal(transport.isDemoMode(), false);
  const res = await transport.login({ examId: 'quiz_m4_1', studentId: '40100', examPin: '1234' });
  assert.equal(res.ok, true);
  assert.equal(capturedCalls.length, 1);
  assert.equal(capturedCalls[0].opts.method, 'POST');
  assert.equal(capturedCalls[0].opts.headers['Content-Type'], 'text/plain;charset=utf-8');

  // Verify teacher pin sends action verifyTeacherPin
  await transport.verifyTeacherPin('9999');
  assert.equal(capturedCalls.length, 2);
  const verifyCall = JSON.parse(capturedCalls[1].opts.body);
  assert.equal(verifyCall.action, 'verifyTeacherPin');
  assert.equal(verifyCall.pin, '9999');
});

test('teacher-exclusive session control: studentLogout forbidden, forceLogoutAll preserves SUBMITTED, resetAllSessions clears all with classroom filter', async () => {
  const storage = createFakeStorage();
  const transport = createGasTransport({ examSets: EXAM_SETS, storage });

  // Two students log in: 40125 (ม.4/1) and 40126 (ม.4/2)
  const login1 = await transport.login({
    examId: 'quiz_m4_1',
    studentId: '40125',
    examPin: '1234',
    studentName: 'สมชาย รักเรียน',
    classroom: 'ม.4/1'
  });
  const login2 = await transport.login({
    examId: 'quiz_m4_1',
    studentId: '40126',
    examPin: '1234',
    studentName: 'มานี มีนา',
    classroom: 'ม.4/2'
  });
  assert.equal(login1.ok, true);
  assert.equal(login2.ok, true);

  // Student CANNOT self-logout
  const forbiddenLogout = await transport.studentLogout({ studentId: '40125', sessionToken: login1.sessionToken });
  assert.equal(forbiddenLogout.ok, false);
  assert.equal(forbiddenLogout.code, 'STUDENT_LOGOUT_FORBIDDEN');

  // Session remains active after forbidden student logout attempt
  const check1 = await transport.checkSession({ studentId: '40125', sessionToken: login1.sessionToken });
  assert.equal(check1.ok, true);
  assert.equal(check1.active, true);

  // Student 40126 submits exam -> status becomes SUBMITTED
  const sub2 = await transport.submitExam({
    examId: 'quiz_m4_1',
    sessionToken: login2.sessionToken,
    student: login2.student,
    answers: {}
  });
  assert.equal(sub2.ok, true);

  // Teacher forces logout ALL across sheet -> kicks active 40125, preserves SUBMITTED 40126
  const forceAll = await transport.forceLogoutAll({ teacherPin: 'T1234', classroomFilter: 'ALL' });
  assert.equal(forceAll.ok, true);
  assert.equal(forceAll.affectedCount, 1);

  const checkAfterForceAll = await transport.checkSession({ studentId: '40125', sessionToken: login1.sessionToken });
  assert.equal(checkAfterForceAll.ok, false);
  assert.equal(checkAfterForceAll.code, 'FORCE_LOGOUT');

  // Roster confirms 40126 is still SUBMITTED for quiz_m4_1 while 40125 is logged out
  const roster = await transport.getRosterStatus('T1234', 'quiz_m4_1');
  assert.equal(roster.students.find((s) => s.studentId === '40126').status, 'ส่งข้อสอบแล้ว');
  assert.equal(roster.students.find((s) => s.studentId === '40125').isOnline, false);

  // Teacher resets all sessions specifically for ม.4/2 and quiz_m4_1 -> clears SUBMITTED 40126
  const resetRoom = await transport.resetAllSessions({ teacherPin: 'T1234', classroomFilter: 'ม.4/2', examId: 'quiz_m4_1' });
  assert.equal(resetRoom.ok, true);
  assert.equal(resetRoom.affectedCount, 1);

  const rosterAfterReset = await transport.getRosterStatus('T1234', 'quiz_m4_1');
  assert.equal(rosterAfterReset.students.find((s) => s.studentId === '40126').status, 'ยังไม่เข้าสอบ');
});

test('multi-exam tracking: submitting one exam allows taking another exam, enforces cross-exam Single Active Session, and resets per examId', async () => {
  const storage = createFakeStorage();
  const transport = createGasTransport({ examSets: EXAM_SETS, storage });

  // Student 40125 logs into quiz_m4_1
  const loginQuiz = await transport.login({
    examId: 'quiz_m4_1',
    studentId: '40125',
    examPin: '1234',
    studentName: 'สมชาย',
    classroom: 'ม.4/1'
  });
  assert.equal(loginQuiz.ok, true);

  // While active on quiz_m4_1, logging into midterm_m4 on another device is blocked (Single Active Session)
  const blockedCrossExam = await transport.login({
    examId: 'midterm_m4',
    studentId: '40125',
    examPin: '1234'
  });
  assert.equal(blockedCrossExam.ok, false);
  assert.equal(blockedCrossExam.code, 'SESSION_ACTIVE_ON_ANOTHER_DEVICE');

  // Submit quiz_m4_1
  const subQuiz = await transport.submitExam({
    examId: 'quiz_m4_1',
    sessionToken: loginQuiz.sessionToken,
    student: loginQuiz.student,
    answers: {}
  });
  assert.equal(subQuiz.ok, true);

  // Re-entering quiz_m4_1 is blocked
  const reenterQuiz = await transport.login({
    examId: 'quiz_m4_1',
    studentId: '40125',
    examPin: '1234'
  });
  assert.equal(reenterQuiz.ok, false);

  // Entering a DIFFERENT exam (midterm_m4) succeeds immediately without teacher reset
  const loginMidterm = await transport.login({
    examId: 'midterm_m4',
    studentId: '40125',
    examPin: '1234',
    studentName: 'สมชาย',
    classroom: 'ม.4/1'
  });
  assert.equal(loginMidterm.ok, true);

  const subMidterm = await transport.submitExam({
    examId: 'midterm_m4',
    sessionToken: loginMidterm.sessionToken,
    student: loginMidterm.student,
    answers: {}
  });
  assert.equal(subMidterm.ok, true);

  // Reset ONLY quiz_m4_1 -> midterm_m4 remains submitted while quiz_m4_1 is unlocked
  await transport.resetStudentSession('40125', 'T1234', 'quiz_m4_1');
  const rosterQuiz = await transport.getRosterStatus('T1234', 'quiz_m4_1');
  const rosterMidterm = await transport.getRosterStatus('T1234', 'midterm_m4');
  assert.equal(rosterQuiz.students.find((s) => s.studentId === '40125').status, 'ยังไม่เข้าสอบ');
  assert.equal(rosterMidterm.students.find((s) => s.studentId === '40125').status, 'ส่งข้อสอบแล้ว');

  const retakeQuiz = await transport.login({ examId: 'quiz_m4_1', studentId: '40125', examPin: '1234' });
  assert.equal(retakeQuiz.ok, true);
});

test('room-scoped exams & 2-step lookupStudentExams: filters exams by student room, marks alreadySubmitted, and blocks cross-room login', async () => {
  const storage = createFakeStorage();
  const examSets = {};
  const transport = createGasTransport({ examSets, storage });

  await transport.saveExamSet({
    teacherPin: 'T1',
    examId: 'exam_room_1',
    examPin: '1234',
    proctorPin: '8888',
    isOpen: true,
    allowedRooms: ['ม.4/1'],
    title: 'เฉพาะห้อง 4/1',
    examJson: { questions: [{ id: 1, type: 'constructed', points: 2, promptHtml: 'Q1' }] }
  });

  await transport.saveExamSet({
    teacherPin: 'T1',
    examId: 'exam_room_2',
    examPin: '1234',
    proctorPin: '8888',
    isOpen: true,
    allowedRooms: ['ม.4/2'],
    title: 'เฉพาะห้อง 4/2',
    examJson: { questions: [{ id: 1, type: 'constructed', points: 2, promptHtml: 'Q2' }] }
  });

  await transport.saveExamSet({
    teacherPin: 'T1',
    examId: 'exam_all',
    examPin: '1234',
    proctorPin: '8888',
    isOpen: true,
    allowedRooms: ['ALL'],
    title: 'สอบรวมทุกห้อง',
    examJson: { questions: [{ id: 1, type: 'constructed', points: 2, promptHtml: 'Q3' }] }
  });

  // Student 40125 (ม.4/1) sees exam_room_1 and exam_all, NOT exam_room_2
  const lookup40125 = await transport.lookupStudentExams('40125');
  assert.equal(lookup40125.ok, true);
  assert.equal(lookup40125.roomName, 'ม.4/1');
  assert.equal(lookup40125.name, undefined, 'Must not expose student full name before Exam PIN');
  const ids40125 = lookup40125.exams.map((e) => e.id);
  assert.deepEqual(ids40125.sort(), ['exam_all', 'exam_room_1']);

  // Attempting to force login to ม.4/2 exam from ม.4/1 student fails
  const wrongRoomLogin = await transport.login({
    examId: 'exam_room_2',
    studentId: '40125',
    examPin: '1234',
    classroom: 'ม.4/1'
  });
  assert.equal(wrongRoomLogin.ok, false);

  // Submit exam_room_1 -> lookupStudentExams marks it alreadySubmitted: true
  const okLogin = await transport.login({ examId: 'exam_room_1', studentId: '40125', examPin: '1234' });
  assert.equal(okLogin.ok, true);
  await transport.submitExam({
    examId: 'exam_room_1',
    sessionToken: okLogin.sessionToken,
    student: okLogin.student,
    answers: {}
  });

  const lookupAfterSubmit = await transport.lookupStudentExams('40125');
  const room1Item = lookupAfterSubmit.exams.find((e) => e.id === 'exam_room_1');
  const allItem = lookupAfterSubmit.exams.find((e) => e.id === 'exam_all');
  assert.equal(room1Item.alreadySubmitted, true);
  assert.equal(allItem.alreadySubmitted, false);

  // While SUBMITTED on result screen, checkSession stays ok; once teacher resets exam_room_1, checkSession triggers FORCE_LOGOUT
  const checkBeforeReset = await transport.checkSession({
    studentId: '40125',
    sessionToken: okLogin.sessionToken,
    phase: 'SUBMITTED',
    examId: 'exam_room_1'
  });
  assert.equal(checkBeforeReset.ok, true);

  await transport.resetStudentSession('40125', 'T1', 'exam_room_1');
  const checkAfterReset = await transport.checkSession({
    studentId: '40125',
    sessionToken: okLogin.sessionToken,
    phase: 'SUBMITTED',
    examId: 'exam_room_1'
  });
  assert.equal(checkAfterReset.ok, false);
  assert.equal(checkAfterReset.code, 'FORCE_LOGOUT');
});

test('allows same-device login reclaim after dropped response, blocks second device, and deduplicates submitExam', async () => {
  const storage = createFakeStorage();
  const transport = createGasTransport({ examSets: EXAM_SETS, storage });

  // 1. Device A logs in (e.g. sheet saved token, response dropped on Device A)
  const firstLogin = await transport.login({
    examId: 'quiz_m4_1',
    studentId: '40125',
    examPin: '1234',
    deviceId: 'ipad_device_A'
  });
  assert.equal(firstLogin.ok, true);

  // 2. Device A retries login for the SAME exam without sessionToken -> reclaimed cleanly!
  const reclaimLogin = await transport.login({
    examId: 'quiz_m4_1',
    studentId: '40125',
    examPin: '1234',
    deviceId: 'ipad_device_A'
  });
  assert.equal(reclaimLogin.ok, true);

  // 3. Different device B tries to log into the same student -> BLOCKED!
  const otherDeviceLogin = await transport.login({
    examId: 'quiz_m4_1',
    studentId: '40125',
    examPin: '1234',
    deviceId: 'phone_device_B'
  });
  assert.equal(otherDeviceLogin.ok, false);
  assert.equal(otherDeviceLogin.code, 'SESSION_ACTIVE_ON_ANOTHER_DEVICE');

  // 4. Simultaneous/duplicate submitExam calls create only 1 submission row
  const sub1 = await transport.submitExam({
    examId: 'quiz_m4_1',
    sessionToken: reclaimLogin.sessionToken,
    student: reclaimLogin.student,
    answers: { 0: { textValue: 'ans' } }
  });
  assert.equal(sub1.ok, true);
  assert.equal(sub1.duplicatePrevented, undefined);

  const subDup = await transport.submitExam({
    examId: 'quiz_m4_1',
    sessionToken: reclaimLogin.sessionToken,
    student: reclaimLogin.student,
    answers: { 0: { textValue: 'ans' } }
  });
  assert.equal(subDup.ok, true);
  assert.equal(subDup.duplicatePrevented, true);
  assert.equal(subDup.submissionId, sub1.submissionId);

  const allSubs = await transport.getSubmissions('quiz_m4_1');
  assert.equal(allSubs.submissions.length, 1);
});

test('postToGas aborts hung requests after timeoutMs with clear Thai error', async () => {
  const hungFetcher = (_url, opts) => new Promise((_resolve, reject) => {
    opts.signal.addEventListener('abort', () => {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
    });
  });

  const transport = createGasTransport({
    gasUrl: 'https://script.google.com/macros/s/fake/exec',
    examSets: {},
    fetcher: hungFetcher,
    timeoutMs: 25
  });

  await assert.rejects(
    () => transport.lookupStudentExams('40125'),
    /หมดเวลา/
  );
});

test('live proctoring telemetry, remoteUnlockStudent, and redPenStrokes persistence in demo mode', async () => {
  const storage = createFakeStorage();
  const examSets = {
    quiz_m4_1: {
      id: 'quiz_m4_1',
      title: 'Quiz 1',
      questions: [
        { id: 1, type: 'constructed', points: 5, promptHtml: 'Show work', requiresCanvas: true }
      ]
    }
  };
  const transport = createGasTransport({ examSets, storage });

  const loginRes = await transport.login({
    examId: 'quiz_m4_1',
    studentId: '40125',
    examPin: '1234',
    studentName: 'สมชาย รักเรียน',
    classroom: 'ม.4/1 เลขที่ 1'
  });
  assert.equal(loginRes.ok, true);

  // Student heartbeat sends LOCKED telemetry
  const hb1 = await transport.checkSession({
    studentId: '40125',
    sessionToken: loginRes.sessionToken,
    phase: 'LOCKED',
    examId: 'quiz_m4_1',
    answeredCount: 1,
    totalQuestions: 1,
    remainingSeconds: 1800,
    incidentCount: 1,
    lastViolationReason: 'สลับแท็บ',
    lastViolationTime: '10:15:00'
  });
  assert.equal(hb1.ok, true);
  assert.equal(hb1.remoteUnlock, false);

  const roster1 = await transport.getRosterStatus('T_PIN', 'quiz_m4_1');
  const somchai = roster1.students.find((s) => s.studentId === '40125');
  assert.equal(somchai.isOnline, true);
  assert.equal(somchai.live.phase, 'LOCKED');
  assert.equal(somchai.live.answeredCount, 1);
  assert.equal(somchai.live.remainingSeconds, 1800);

  // Teacher triggers remote unlock
  const unlockCmd = await transport.remoteUnlockStudent({ studentId: '40125', teacherPin: 'T_PIN' });
  assert.equal(unlockCmd.ok, true);

  // Next student heartbeat receives remoteUnlock: true once and clears the flag
  const hb2 = await transport.checkSession({
    studentId: '40125',
    sessionToken: loginRes.sessionToken,
    phase: 'LOCKED',
    examId: 'quiz_m4_1',
    answeredCount: 1,
    totalQuestions: 1,
    remainingSeconds: 1790,
    incidentCount: 1
  });
  assert.equal(hb2.ok, true);
  assert.equal(hb2.remoteUnlock, true);

  const hb3 = await transport.checkSession({
    studentId: '40125',
    sessionToken: loginRes.sessionToken,
    phase: 'ACTIVE',
    examId: 'quiz_m4_1',
    answeredCount: 1,
    totalQuestions: 1,
    remainingSeconds: 1780,
    incidentCount: 1
  });
  assert.equal(hb3.remoteUnlock, false);

  // Submission + saveGrade persists vector redPenStrokes
  const sub = await transport.submitExam({
    examId: 'quiz_m4_1',
    sessionToken: loginRes.sessionToken,
    student: loginRes.student,
    answers: { 0: { textValue: 'x = 5' } },
    incidentLogs: [{ time: '10:15:00', reason: 'สลับแท็บ', question: 1 }]
  });
  assert.equal(sub.ok, true);

  const strokesPayload = { 0: [{ tool: 'stamp', stamp: '✓', color: '#16a34a', size: 24, x: 0.5, y: 0.5 }] };
  const graded = await transport.saveGrade({
    submissionId: sub.submissionId,
    examId: 'quiz_m4_1',
    rubricScores: { 0: 5 },
    teacherComment: 'ยอดเยี่ยม',
    redPenStrokes: strokesPayload,
    annotatedImages: { 0: 'data:image/png;base64,COMPOSITE' }
  });
  assert.equal(graded.ok, true);
  assert.deepEqual(graded.submission.redPenStrokes, strokesPayload);

  // Submitted student preserves incident summary in Live Proctoring until teacher resets exam session
  const rosterAfterSubmit = await transport.getRosterStatus('T_PIN', 'quiz_m4_1');
  const somchaiSubmitted = rosterAfterSubmit.students.find((s) => s.studentId === '40125');
  assert.equal(somchaiSubmitted.isOnline, false);
  assert.equal(somchaiSubmitted.submittedIncident.incidentCount, 1);

  await transport.resetStudentSession('40125', 'T_PIN', 'quiz_m4_1');
  const rosterAfterReset = await transport.getRosterStatus('T_PIN', 'quiz_m4_1');
  const somchaiReset = rosterAfterReset.students.find((s) => s.studentId === '40125');
  assert.equal(somchaiReset.submittedIncident, null);
});

test('urgent lockout checkSession uses keepalive + sendBeacon, and monotonic clientSeq prevents stale ACTIVE overwrite', async () => {
  const storage = createFakeStorage();
  const beaconCalls = [];
  const fetchCalls = [];
  const remoteTransport = createGasTransport({
    gasUrl: 'https://script.google.com/macros/s/fake/exec',
    examSets: EXAM_SETS,
    storage,
    beaconSender: (url, body) => {
      beaconCalls.push({ url, body: JSON.parse(body) });
      return true;
    },
    fetcher: async (url, opts) => {
      fetchCalls.push({ url, opts });
      return { ok: true, json: async () => ({ ok: true, active: true, remoteUnlock: false }) };
    }
  });

  await remoteTransport.checkSession({
    studentId: '40125',
    sessionToken: 'tok_1',
    phase: 'LOCKED',
    examId: 'quiz_m4_1',
    incidentCount: 1,
    lastViolationReason: 'สลับแท็บ',
    clientSeq: 1002,
    urgent: true
  });

  assert.equal(beaconCalls.length, 1);
  assert.equal(beaconCalls[0].body.phase, 'LOCKED');
  assert.equal(beaconCalls[0].body.clientSeq, 1002);
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].opts.keepalive, true);

  // Demo mode verifies out-of-order stale ACTIVE heartbeat (lower clientSeq) cannot overwrite LOCKED
  const demoTransport = createGasTransport({ examSets: EXAM_SETS, storage });
  const loginRes = await demoTransport.login({ examId: 'quiz_m4_1', studentId: '40125', examPin: '1234' });
  await demoTransport.checkSession({
    studentId: '40125',
    sessionToken: loginRes.sessionToken,
    phase: 'LOCKED',
    examId: 'quiz_m4_1',
    incidentCount: 1,
    lastViolationReason: 'สลับแอป',
    clientSeq: 2002
  });
  await demoTransport.checkSession({
    studentId: '40125',
    sessionToken: loginRes.sessionToken,
    phase: 'ACTIVE',
    examId: 'quiz_m4_1',
    incidentCount: 0,
    clientSeq: 2001
  });
  const roster = await demoTransport.getRosterStatus('T_PIN', 'quiz_m4_1');
  const st = roster.students.find((s) => s.studentId === '40125');
  assert.equal(st.live.phase, 'LOCKED');
  assert.equal(st.live.incidentCount, 1);
});

test('resolveTeacherWorkspace routes ?t=rru, defaults safely, and fails closed on unknown ?t=', () => {
  const storage = createFakeStorage();
  storage.setItem('lockdown_exam_gas_url', 'https://script.google.com/macros/s/saved_custom/exec');

  const rru = resolveTeacherWorkspace({ search: '?t=RRU', storage });
  assert.equal(rru.alias, 'rru');
  assert.equal(rru.label, 'RRU Student Affairs');
  assert.equal(rru.gasUrl, TEACHER_WORKSPACES.rru.gasUrl);
  assert.equal(rru.unknownAlias, false);

  // Unknown ?t= must fail closed and NOT fall back to DEFAULT_GAS_URL or storage
  const bad = resolveTeacherWorkspace({ search: '?t=typo_teacher', storage });
  assert.equal(bad.unknownAlias, true);
  assert.equal(bad.gasUrl, '');

  // Raw ?gas= override still works
  const custom = resolveTeacherWorkspace({ search: '?gas=https://script.google.com/macros/s/raw123/exec', storage });
  assert.equal(custom.unknownAlias, false);
  assert.equal(custom.isCustom, true);
  assert.equal(custom.gasUrl, 'https://script.google.com/macros/s/raw123/exec');

  // Empty search without storage falls back to default teacher workspace
  const emptyStorage = createFakeStorage();
  const def = resolveTeacherWorkspace({ search: '', storage: emptyStorage });
  assert.equal(def.alias, 'default');
  assert.equal(def.gasUrl, DEFAULT_GAS_URL);
  assert.equal(def.unknownAlias, false);
});

test('buildWorkspaceHref preserves ?t= and ?gas= across redirects and internal links', () => {
  assert.equal(buildWorkspaceHref('./teacher.html', '?t=rru'), './teacher.html?t=rru');
  assert.equal(
    buildWorkspaceHref('/lockdown-exam-system/', '?t=rru&reset=1'),
    '/lockdown-exam-system/?t=rru'
  );
  assert.equal(
    buildWorkspaceHref('/lockdown-exam-system/', '?t=rru&openExternalBrowser=1', { openExternalBrowser: null }),
    '/lockdown-exam-system/?t=rru'
  );
  assert.equal(
    buildWorkspaceHref('./index.html', '?t=rru', { kicked: 'forced' }),
    './index.html?t=rru&kicked=forced'
  );
  assert.equal(buildWorkspaceHref('./teacher.html', ''), './teacher.html');
});
