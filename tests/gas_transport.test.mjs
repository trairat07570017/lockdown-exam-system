import test from 'node:test';
import assert from 'node:assert/strict';
import { createGasTransport } from '../js/gas_transport.mjs';
import { EXAM_SETS } from '../js/exam_sets.mjs';

function createFakeStorage() {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); }
  };
}

test('demo mode handles full lifecycle: login, MCQ auto-grading, submission storage, and teacher rubric saveGrade', async () => {
  const storage = createFakeStorage();
  const transport = createGasTransport({ examSets: EXAM_SETS, storage });

  assert.equal(transport.isDemoMode(), true);

  const loginRes = await transport.login({
    examId: 'midterm_m4',
    studentId: '40199',
    examPin: '1234',
    studentName: 'ชูใจ',
    classroom: 'ม.4/1'
  });
  assert.equal(loginRes.ok, true);

  // Student answers Q1 (correct 'ข') and Q16 (constructed)
  const subRes = await transport.submitExam({
    examId: 'midterm_m4',
    sessionToken: loginRes.sessionToken,
    student: loginRes.student,
    answers: {
      0: { choiceId: 'ข' },
      15: { textValue: '{4}' }
    },
    incidentLogs: [{ time: '10:05:00', reason: 'Blur', question: 2 }],
    canvasImages: { 15: 'data:image/png;base64,iVBORw0KGgoAAAANS' }
  });

  assert.equal(subRes.ok, true);
  assert.equal(subRes.grading.mcqScore, 1);

  const subs = await transport.getSubmissions('midterm_m4');
  assert.equal(subs.submissions.length, 1);
  assert.equal(subs.submissions[0].student.name, 'ชูใจ');

  // Teacher grades constructed Q16 (2.5 pts) and Q17 (2 pts)
  const gradeRes = await transport.saveGrade({
    submissionId: subs.submissions[0].submissionId,
    examId: 'midterm_m4',
    rubricScores: { 15: 2.5, 16: 2 },
    teacherComment: 'แสดงวิธีทำครบถ้วนดีมาก',
    annotatedImages: { 15: 'data:image/png;base64,RED_PEN_OVERLAY' }
  });

  assert.equal(gradeRes.ok, true);
  assert.equal(gradeRes.submission.mcqScore, 1);
  assert.equal(gradeRes.submission.constructedScore, 4.5);
  assert.equal(gradeRes.submission.totalScore, 5.5);
  assert.equal(gradeRes.submission.gradingStatus, 'GRADED');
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

test('session management: studentLogout, checkSession, forceLogoutStudent, and getRosterStatus', async () => {
  const storage = createFakeStorage();
  const transport = createGasTransport({ examSets: EXAM_SETS, storage });

  // Student logs in
  const loginRes = await transport.login({
    examId: 'quiz_m4_1',
    studentId: '40125',
    examPin: '1234',
    studentName: 'สมชาย รักเรียน',
    classroom: 'ม.4/1'
  });
  assert.equal(loginRes.ok, true);

  // Check session is valid
  const check1 = await transport.checkSession({ studentId: '40125', sessionToken: loginRes.sessionToken });
  assert.equal(check1.ok, true);
  assert.equal(check1.active, true);

  // Roster status shows student is online
  const roster1 = await transport.getRosterStatus('9999');
  assert.equal(roster1.ok, true);
  const student = roster1.students.find((s) => s.studentId === '40125');
  assert.equal(student.isOnline, true);

  // Teacher forces logout
  const forceRes = await transport.forceLogoutStudent({ studentId: '40125', teacherPin: '9999' });
  assert.equal(forceRes.ok, true);

  // Next checkSession detects force logout
  const check2 = await transport.checkSession({ studentId: '40125', sessionToken: loginRes.sessionToken });
  assert.equal(check2.ok, false);
  assert.equal(check2.code, 'FORCE_LOGOUT');

  // Student logs in again
  const loginRes2 = await transport.login({
    examId: 'quiz_m4_1',
    studentId: '40125',
    examPin: '1234'
  });
  assert.equal(loginRes2.ok, true);

  // Student logs out voluntarily
  const logoutRes = await transport.studentLogout({ studentId: '40125', sessionToken: loginRes2.sessionToken });
  assert.equal(logoutRes.ok, true);

  // Next checkSession fails
  const check3 = await transport.checkSession({ studentId: '40125', sessionToken: loginRes2.sessionToken });
  assert.equal(check3.ok, false);
  assert.equal(check3.code, 'FORCE_LOGOUT');
});
