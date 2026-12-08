import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildStudentExamPlan,
  sanitizeAndShuffleExamForStudent,
  formatIncidentQuestionLabel,
  normalizeSubmissionToCanonical
} from '../js/exam_shuffle.mjs';
import { gradeExamSubmission } from '../js/exam_scoring.mjs';
import { createGasTransport } from '../js/gas_transport.mjs';
import { getRosterIncidentInfo } from '../js/teacher_ux.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CODE_GS_PATH = path.resolve(__dirname, '../Code.gs');

function makeSampleExam({ shuffleQuestions = true, shuffleChoices = true } = {}) {
  return {
    id: 'midterm_m5_shuffle_test',
    title: 'ข้อสอบกลางภาค ม.5',
    subject: 'ค32202 จำนวนเชิงซ้อน',
    durationSeconds: 3000,
    shuffleQuestions,
    shuffleChoices,
    questions: [
      {
        id: 1,
        type: 'mcq',
        points: 1,
        promptHtml: 'Q1: ค่าของ $i^2$',
        choices: [
          { id: 'ก', label: '$-1$' },
          { id: 'ข', label: '$1$' },
          { id: 'ค', label: '$i$' },
          { id: 'ง', label: '$-i$' }
        ],
        correctChoice: 'ก'
      },
      {
        id: 2,
        type: 'mcq',
        points: 1,
        lockOrder: true,
        promptHtml: 'Q2 (Pinned Order): โจทย์ PISA ต่อเนื่องส่วนที่ 1',
        choices: [
          { id: 'ก', label: '$2$' },
          { id: 'ข', label: '$3$' },
          { id: 'ค', label: '$4$' },
          { id: 'ง', label: '$5$' }
        ],
        correctChoice: 'ข'
      },
      {
        id: 3,
        type: 'mcq',
        points: 1,
        lockChoices: true,
        promptHtml: 'Q3 (Locked Choices): ข้อใดถูก',
        choices: [
          { id: 'ก', label: 'ข้อความ A' },
          { id: 'ข', label: 'ข้อความ B' },
          { id: 'ค', label: 'ถูกทั้งข้อ ก และ ข' },
          { id: 'ง', label: 'ไม่มีข้อใดถูก' }
        ],
        correctChoice: 'ค'
      },
      {
        id: 4,
        type: 'mcq',
        points: 1,
        promptHtml: 'Q4: $|3 + 4i|$',
        choices: [
          { id: 'ก', label: '$3$' },
          { id: 'ข', label: '$4$' },
          { id: 'ค', label: '$5$' },
          { id: 'ง', label: '$7$' }
        ],
        correctChoice: 'ค'
      },
      {
        id: 5,
        type: 'constructed',
        points: 3,
        promptHtml: 'Q5 (อัตนัย): จงแสดงวิธีทำ',
        answerHint: 'z = a + bi',
        requiresCanvas: true
      },
      {
        id: 6,
        type: 'mcq',
        points: 1,
        promptHtml: 'Q6: สังยุคของ $2 - 3i$',
        choices: [
          { id: 'ก', label: '$2 + 3i$' },
          { id: 'ข', label: '$-2 + 3i$' },
          { id: 'ค', label: '$-2 - 3i$' },
          { id: 'ง', label: '$3 - 2i$' }
        ],
        correctChoice: 'ก'
      },
      {
        id: 7,
        type: 'mcq',
        points: 1,
        promptHtml: 'Q7: $\\operatorname{Re}(5 - 2i)$',
        choices: [
          { id: 'ก', label: '$-2$' },
          { id: 'ข', label: '$2$' },
          { id: 'ค', label: '$5$' },
          { id: 'ง', label: '$-5$' }
        ],
        correctChoice: 'ค'
      },
      {
        id: 8,
        type: 'constructed',
        points: 4,
        promptHtml: 'Q8 (อัตนัย): แก้สมการพหุนาม',
        requiresCanvas: true
      }
    ]
  };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear()
  };
}

function loadCodeGsSandbox() {
  const src = fs.readFileSync(CODE_GS_PATH, 'utf8');
  const sandbox = { Math, Object, Array, String, Number, Boolean, JSON, Date, parseInt, isNaN };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return sandbox;
}

test('Backward compatibility: exams without shuffle flags stay completely unshuffled', () => {
  const exam = makeSampleExam({ shuffleQuestions: false, shuffleChoices: false });
  delete exam.shuffleQuestions;
  delete exam.shuffleChoices;

  const plan = buildStudentExamPlan(exam, '40125');
  assert.deepEqual(plan.displayToCanonical, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(plan.canonicalToDisplay, [0, 1, 2, 3, 4, 5, 6, 7]);

  const studentExam = sanitizeAndShuffleExamForStudent(exam, '40125');
  assert.equal(studentExam.shuffleQuestions, false);
  assert.equal(studentExam.shuffleChoices, false);
  assert.equal(studentExam.questions[0].promptHtml, exam.questions[0].promptHtml);
  assert.equal(studentExam.questions[0].correctChoice, undefined);
  assert.deepEqual(
    studentExam.questions[0].choices.map((c) => c.label),
    exam.questions[0].choices.map((c) => c.label)
  );
});

test('Deterministic slot-preserving MCQ shuffle honors lockOrder, lockChoices, and keeps constructed fixed', () => {
  const exam = makeSampleExam({ shuffleQuestions: true, shuffleChoices: true });

  const planA1 = buildStudentExamPlan(exam, '40125');
  const planA2 = buildStudentExamPlan(exam, '40125');
  assert.deepEqual(planA1, planA2, 'Same student + same exam must be 100% deterministic');

  // Constructed questions (idx 4, 7) and lockOrder MCQ (idx 1) must stay pinned in their canonical slots
  assert.equal(planA1.displayToCanonical[1], 1);
  assert.equal(planA1.displayToCanonical[4], 4);
  assert.equal(planA1.displayToCanonical[7], 7);

  // Across multiple students, at least two students must see different question orders and choice orders
  const orders = new Set();
  const choiceOrders = new Set();
  for (let sid = 40001; sid <= 40020; sid++) {
    const p = buildStudentExamPlan(exam, String(sid));
    orders.add(p.displayToCanonical.join(','));
    choiceOrders.add(JSON.stringify(p.choicePlansByCanonical[0].displayToCanonicalChoice));
    // Verify lockChoices on Q3 (canonIdx 2) never shuffles choices
    assert.deepEqual(p.choicePlansByCanonical[2].displayToCanonicalChoice, {
      ก: 'ก',
      ข: 'ข',
      ค: 'ค',
      ง: 'ง'
    });
  }
  assert.ok(orders.size > 1, 'Different students should receive different question orders');
  assert.ok(choiceOrders.size > 1, 'Different students should receive different choice orders');
});

test('Relabeled choices ก–ง on screen map back to canonical choices, scratchpads, and incidents for blind grading', () => {
  const exam = makeSampleExam({ shuffleQuestions: true, shuffleChoices: true });
  const studentId = '40125';
  const plan = buildStudentExamPlan(exam, studentId);
  const studentExam = sanitizeAndShuffleExamForStudent(exam, studentId);

  // Every MCQ sent to student has choices relabeled ก, ข, ค, ง top-to-bottom and no correctChoice
  studentExam.questions.forEach((sq) => {
    assert.equal(sq.correctChoice, undefined);
    if (sq.type === 'mcq') {
      assert.deepEqual(sq.choices.map((c) => c.id), ['ก', 'ข', 'ค', 'ง']);
    }
  });

  // Simulate student picking the TRUE correct answer on every MCQ using the relabeled display choices
  const displayAnswers = {};
  const displayCanvas = {};
  for (let dIdx = 0; dIdx < studentExam.questions.length; dIdx++) {
    const canonIdx = plan.displayToCanonical[dIdx];
    const canonQ = exam.questions[canonIdx];
    if (canonQ.type === 'mcq') {
      const displayCorrectId = plan.choicePlansByCanonical[canonIdx].canonicalToDisplayChoice[canonQ.correctChoice];
      displayAnswers[dIdx] = { choiceId: displayCorrectId };
      displayCanvas[dIdx] = `data:image/png;base64,SCRATCH_FOR_CANON_${canonIdx}`;
    } else {
      displayAnswers[dIdx] = { textValue: 'x = 42' };
      displayCanvas[dIdx] = `data:image/png;base64,WORK_FOR_CANON_${canonIdx}`;
    }
  }

  // Pick a display index that actually moved to test incident dual-numbering
  let movedDisplayIdx = plan.displayToCanonical.findIndex((canonIdx, dIdx) => canonIdx !== dIdx);
  if (movedDisplayIdx === -1) movedDisplayIdx = 0;
  const movedCanonIdx = plan.displayToCanonical[movedDisplayIdx];

  const normalized = normalizeSubmissionToCanonical(exam, studentId, {
    answers: displayAnswers,
    canvasImages: displayCanvas,
    incidentLogs: [
      { time: '10:05:00', reason: 'สลับแท็บ', question: movedDisplayIdx + 1 },
      { time: '10:08:00', reason: 'ย่อหน้าจอ', question: 5 } // constructed (pinned at 5)
    ]
  });

  // Grade canonicalized submission — must earn full 6/6 MCQ marks!
  const grade = gradeExamSubmission(exam, normalized.answers, {});
  assert.equal(grade.mcqScore, 6);
  assert.equal(grade.mcqMax, 6);

  // Verify every canonical answer carries display metadata and every scratchpad maps to canonical index
  for (let cIdx = 0; cIdx < exam.questions.length; cIdx++) {
    assert.equal(
      normalized.canvasImages[cIdx],
      exam.questions[cIdx].type === 'mcq'
        ? `data:image/png;base64,SCRATCH_FOR_CANON_${cIdx}`
        : `data:image/png;base64,WORK_FOR_CANON_${cIdx}`
    );
    if (exam.questions[cIdx].type === 'mcq') {
      assert.equal(normalized.answers[cIdx].choiceId, exam.questions[cIdx].correctChoice);
      assert.equal(normalized.answers[cIdx].displayQuestionNumber, plan.canonicalToDisplay[cIdx] + 1);
      assert.equal(
        normalized.answers[cIdx].displayChoiceId,
        plan.choicePlansByCanonical[cIdx].canonicalToDisplayChoice[exam.questions[cIdx].correctChoice]
      );
    }
  }

  // Verify incident formatting: moved question shows both canonical and student screen numbers; pinned does not duplicate
  assert.equal(normalized.incidentLogs[0].question, movedCanonIdx + 1);
  if (movedCanonIdx !== movedDisplayIdx) {
    assert.equal(
      normalized.incidentLogs[0].questionLabel,
      `ข้อ ${movedCanonIdx + 1} (จอนร. ข้อ ${movedDisplayIdx + 1})`
    );
  }
  assert.equal(normalized.incidentLogs[1].question, 5);
  assert.equal(normalized.incidentLogs[1].questionLabel, 'ข้อ 5');
});

test('Code.gs produces bit-for-bit identical shuffle plan, sanitization, normalization, and grading as exam_shuffle.mjs', () => {
  const gs = loadCodeGsSandbox();
  const exam = makeSampleExam({ shuffleQuestions: true, shuffleChoices: true });

  for (const sid of ['40125', '40126', '55001', '61234']) {
    const jsPlan = buildStudentExamPlan(exam, sid);
    const gsPlan = JSON.parse(JSON.stringify(gs.buildStudentExamPlan(exam, sid)));
    assert.deepEqual(gsPlan, jsPlan, `Plan mismatch for student ${sid}`);

    const jsSanitized = sanitizeAndShuffleExamForStudent(exam, sid);
    const gsSanitized = JSON.parse(JSON.stringify(gs.sanitizeExamForStudent(exam, sid)));
    assert.deepEqual(gsSanitized, jsSanitized, `Sanitized exam mismatch for student ${sid}`);

    for (let qNum = 1; qNum <= exam.questions.length; qNum++) {
      assert.equal(
        gs.formatIncidentQuestionLabel(exam, sid, qNum),
        formatIncidentQuestionLabel(exam, sid, qNum)
      );
    }

    // Submit correct answers via display labels and confirm Code.gs gradeMcqOnServer gives full marks
    const displayAnswers = {};
    for (let dIdx = 0; dIdx < exam.questions.length; dIdx++) {
      const cIdx = jsPlan.displayToCanonical[dIdx];
      const q = exam.questions[cIdx];
      if (q.type === 'mcq') {
        displayAnswers[dIdx] = {
          choiceId: jsPlan.choicePlansByCanonical[cIdx].canonicalToDisplayChoice[q.correctChoice]
        };
      }
    }
    const jsNorm = normalizeSubmissionToCanonical(exam, sid, {
      answers: displayAnswers,
      canvasImages: { 0: 'data:image/png;base64,AAA' },
      incidentLogs: [{ time: '09:00:00', reason: 'สลับแท็บ', question: 1 }]
    });
    const gsNorm = JSON.parse(JSON.stringify(gs.normalizeSubmissionToCanonical(exam, sid, {
      answers: displayAnswers,
      canvasImages: { 0: 'data:image/png;base64,AAA' },
      incidentLogs: [{ time: '09:00:00', reason: 'สลับแท็บ', question: 1 }]
    })));
    assert.deepEqual(gsNorm, jsNorm, `Normalized submission mismatch for student ${sid}`);
    assert.equal(gs.gradeMcqOnServer(exam, gsNorm.answers), 6);
  }
});

test('Demo gas_transport end-to-end: login serves shuffled exam, checkSession formats live incident label, submit grades canonically', async () => {
  const exam = makeSampleExam({ shuffleQuestions: true, shuffleChoices: true });
  const storage = createMemoryStorage();
  const transport = createGasTransport({
    gasUrl: '',
    examSets: { [exam.id]: exam },
    storage
  });

  const loginRes = await transport.login({
    examId: exam.id,
    studentId: '40125',
    examPin: '1234',
    studentName: 'สมชาย รักเรียน',
    classroom: 'ม.4/1 เลขที่ 1'
  });
  assert.equal(loginRes.ok, true);
  assert.equal(loginRes.examSet.shuffleQuestions, true);
  assert.equal(loginRes.examSet.shuffleChoices, true);

  const plan = buildStudentExamPlan(exam, '40125');
  const movedDIdx = plan.displayToCanonical.findIndex((cIdx, dIdx) => cIdx !== dIdx);
  const movedCIdx = plan.displayToCanonical[movedDIdx];

  await transport.checkSession({
    studentId: '40125',
    sessionToken: loginRes.sessionToken,
    phase: 'LOCKED',
    examId: exam.id,
    answeredCount: 2,
    totalQuestions: exam.questions.length,
    remainingSeconds: 1800,
    incidentCount: 1,
    lastViolationReason: 'สลับแท็บ',
    lastViolationTime: '10:15:00',
    lastViolationQuestion: movedDIdx + 1,
    clientSeq: 100
  });

  const rosterRes = await transport.getRosterStatus('teacher-demo', exam.id);
  const stuRow = rosterRes.students.find((s) => s.studentId === '40125');
  const incInfo = getRosterIncidentInfo(stuRow);
  assert.equal(incInfo.count, 1);
  assert.equal(incInfo.reason, `ข้อ ${movedCIdx + 1} (จอนร. ข้อ ${movedDIdx + 1}): สลับแท็บ`);

  // Submit all correct MCQ choices using the displayed choice letters
  const displayAnswers = {};
  for (let dIdx = 0; dIdx < exam.questions.length; dIdx++) {
    const cIdx = plan.displayToCanonical[dIdx];
    const q = exam.questions[cIdx];
    if (q.type === 'mcq') {
      displayAnswers[dIdx] = {
        choiceId: plan.choicePlansByCanonical[cIdx].canonicalToDisplayChoice[q.correctChoice]
      };
    }
  }
  const subRes = await transport.submitExam({
    examId: exam.id,
    sessionToken: loginRes.sessionToken,
    student: loginRes.student,
    answers: displayAnswers,
    incidentLogs: [{ time: '10:15:00', reason: 'สลับแท็บ', question: movedDIdx + 1 }],
    canvasImages: {}
  });
  assert.equal(subRes.ok, true);

  const subsRes = await transport.getSubmissions(exam.id, 'teacher-demo');
  assert.equal(subsRes.submissions.length, 1);
  assert.equal(subsRes.submissions[0].mcqScore, 6);
  assert.equal(subsRes.submissions[0].answers[0].choiceId, exam.questions[0].correctChoice);
  assert.equal(
    subsRes.submissions[0].incidentLogs[0].questionLabel,
    `ข้อ ${movedCIdx + 1} (จอนร. ข้อ ${movedDIdx + 1})`
  );
});
