import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterSubmissions,
  getSubmissionNavigation,
  classifyRosterStudentState,
  summarizeProctoringRoster,
  filterProctoringRoster,
  getRosterIncidentInfo,
  formatRemainingClock,
  isPointerAllowedForRedPen,
  createRedPenStrokeModel,
  filterCatalogExamsForRoom,
  resolveExamSelectionForRoom,
  buildRubricQuickValues,
  normalizeRubricInputScore
} from '../js/teacher_ux.mjs';

test('filterSubmissions filters by classroom, search query (name/id/number), and status chips while sorting by room+number', () => {
  const examSets = {
    midterm_m5: {
      id: 'midterm_m5',
      questions: [
        { id: 1, type: 'mcq', points: 1 },
        { id: 2, type: 'constructed', points: 4 }
      ]
    }
  };

  const subs = [
    {
      submissionId: 's_10',
      examId: 'midterm_m5',
      gradingStatus: 'GRADED',
      incidentCount: 0,
      student: { id: '5010', name: 'มานะ ใจดี', classroom: 'ม.5/1 เลขที่ 10' }
    },
    {
      submissionId: 's_2',
      examId: 'midterm_m5',
      gradingStatus: 'PENDING_RUBRIC',
      incidentCount: 2,
      student: { id: '5002', name: 'สมหญิง เก่งมาก', classroom: 'ม.5/1 เลขที่ 2' }
    },
    {
      submissionId: 's_other',
      examId: 'midterm_m5',
      gradingStatus: 'PENDING_RUBRIC',
      incidentCount: 0,
      student: { id: '5099', name: 'ปิติ อีกห้อง', classroom: 'ม.5/2 เลขที่ 1' }
    }
  ];

  // Classroom + natural sort
  const m51 = filterSubmissions(subs, { classroom: 'ม.5/1', examSets });
  assert.deepEqual(m51.map((s) => s.submissionId), ['s_2', 's_10']);

  // Query by Thai name, ID, or student number
  assert.deepEqual(filterSubmissions(subs, { query: 'สมหญิง', examSets }).map((s) => s.submissionId), ['s_2']);
  assert.deepEqual(filterSubmissions(subs, { query: '5010', examSets }).map((s) => s.submissionId), ['s_10']);

  // Status filters
  assert.deepEqual(filterSubmissions(subs, { statusFilter: 'PENDING', examSets }).map((s) => s.submissionId), ['s_2', 's_other']);
  assert.deepEqual(filterSubmissions(subs, { statusFilter: 'GRADED', examSets }).map((s) => s.submissionId), ['s_10']);
  assert.deepEqual(filterSubmissions(subs, { statusFilter: 'INCIDENT', examSets }).map((s) => s.submissionId), ['s_2']);
});

test('getSubmissionNavigation computes prev/next and wraps around to next pending student', () => {
  const examSets = {
    e1: { id: 'e1', questions: [{ id: 1, type: 'constructed', points: 5 }] }
  };
  const visible = [
    { submissionId: 'a', examId: 'e1', gradingStatus: 'PENDING_RUBRIC' },
    { submissionId: 'b', examId: 'e1', gradingStatus: 'GRADED' },
    { submissionId: 'c', examId: 'e1', gradingStatus: 'PENDING_RUBRIC' }
  ];

  const navAtB = getSubmissionNavigation(visible, 'b', examSets);
  assert.equal(navAtB.currentIndex, 1);
  assert.equal(navAtB.prevSub.submissionId, 'a');
  assert.equal(navAtB.nextSub.submissionId, 'c');
  assert.equal(navAtB.nextPendingSub.submissionId, 'c');

  // At C, wraps around to A (which is pending), skipping B (graded) and C (current)
  const navAtC = getSubmissionNavigation(visible, 'c', examSets);
  assert.equal(navAtC.nextSub, null);
  assert.equal(navAtC.nextPendingSub.submissionId, 'a');
});

test('Live Proctoring classification, summary KPIs, filtering, and clock formatting', () => {
  const roster = [
    {
      studentId: '4001',
      name: 'กิตติ',
      classroom: 'ม.4/1 เลขที่ 1',
      roomName: 'ม.4/1',
      isOnline: true,
      submittedExams: [],
      live: { phase: 'LOCKED', answeredCount: 3, totalQuestions: 10, remainingSeconds: 1205, incidentCount: 2 }
    },
    {
      studentId: '4002',
      name: 'ขนิษฐา',
      classroom: 'ม.4/1 เลขที่ 2',
      roomName: 'ม.4/1',
      isOnline: true,
      submittedExams: [],
      live: { phase: 'ACTIVE', answeredCount: 5, totalQuestions: 10, remainingSeconds: 1500, incidentCount: 1 }
    },
    {
      studentId: '4003',
      name: 'คงเดช',
      classroom: 'ม.4/1 เลขที่ 3',
      roomName: 'ม.4/1',
      isOnline: false,
      submittedExams: ['midterm_m4'],
      status: 'ส่งข้อสอบแล้ว'
    },
    {
      studentId: '4010',
      name: 'งอบ',
      classroom: 'ม.4/1 เลขที่ 10',
      roomName: 'ม.4/1',
      isOnline: false,
      submittedExams: [],
      status: 'ยังไม่เข้าสอบ'
    }
  ];

  assert.equal(classifyRosterStudentState(roster[0], 'midterm_m4'), 'LOCKED');
  assert.equal(classifyRosterStudentState(roster[1], 'midterm_m4'), 'ONLINE');
  assert.equal(classifyRosterStudentState(roster[2], 'midterm_m4'), 'SUBMITTED');
  assert.equal(classifyRosterStudentState(roster[3], 'midterm_m4'), 'NOT_STARTED');

  const summary = summarizeProctoringRoster(roster, 'midterm_m4');
  assert.deepEqual(summary, {
    total: 4,
    activeOnline: 2,
    locked: 1,
    submitted: 1,
    notStarted: 1,
    incidentAlertCount: 2
  });

  assert.deepEqual(
    filterProctoringRoster(roster, { statusFilter: 'LOCKED', examFilter: 'midterm_m4' }).map((s) => s.studentId),
    ['4001', '4002']
  );
  assert.deepEqual(
    filterProctoringRoster(roster, { query: 'คงเดช', examFilter: 'midterm_m4' }).map((s) => s.studentId),
    ['4003']
  );
  assert.equal(formatRemainingClock(1205), '20:05');
  assert.equal(formatRemainingClock(null), '--:--');
});

test('Live Proctoring separates LOCKED_ONLY vs INCIDENT across locked/active/submitted states and pins LOCKED rows first', () => {
  const roster = [
    {
      studentId: '5001',
      name: 'กนก',
      classroom: 'ม.5/1 เลขที่ 1',
      roomName: 'ม.5/1',
      isOnline: true,
      submittedExams: [],
      live: { phase: 'ACTIVE', answeredCount: 4, totalQuestions: 10, remainingSeconds: 900, incidentCount: 1, lastViolationReason: 'สลับแท็บ' }
    },
    {
      studentId: '5002',
      name: 'ขจี',
      classroom: 'ม.5/1 เลขที่ 2',
      roomName: 'ม.5/1',
      isOnline: false,
      submittedExams: ['midterm_m5'],
      status: 'ส่งข้อสอบแล้ว',
      submittedIncident: { examId: 'midterm_m5', incidentCount: 2, incidentText: '[10:05] สลับแอป' }
    },
    {
      studentId: '5003',
      name: 'คงคา',
      classroom: 'ม.5/1 เลขที่ 3',
      roomName: 'ม.5/1',
      isOnline: false,
      submittedExams: ['midterm_m5'],
      status: 'ส่งข้อสอบแล้ว',
      submittedIncident: null
    },
    {
      studentId: '5010',
      name: 'งอบ',
      classroom: 'ม.5/1 เลขที่ 10',
      roomName: 'ม.5/1',
      isOnline: true,
      submittedExams: [],
      live: { phase: 'LOCKED', answeredCount: 2, totalQuestions: 10, remainingSeconds: 1100, incidentCount: 1, lastViolationReason: 'ย่อหน้าต่าง' }
    }
  ];

  // Submitted student incident metadata is included in summary and incident helper
  assert.equal(getRosterIncidentInfo(roster[1]).count, 2);
  assert.equal(getRosterIncidentInfo(roster[2]).count, 0);
  const summary = summarizeProctoringRoster(roster, 'midterm_m5');
  assert.equal(summary.locked, 1);
  assert.equal(summary.incidentAlertCount, 3);

  // LOCKED_ONLY matches only actively locked student (5010)
  assert.deepEqual(
    filterProctoringRoster(roster, { statusFilter: 'LOCKED_ONLY', examFilter: 'midterm_m5' }).map((s) => s.studentId),
    ['5010']
  );

  // INCIDENT matches all 3 groups (LOCKED + ONLINE with incident + SUBMITTED with incident), with LOCKED pinned first
  assert.deepEqual(
    filterProctoringRoster(roster, { statusFilter: 'INCIDENT', examFilter: 'midterm_m5' }).map((s) => s.studentId),
    ['5010', '5001', '5002']
  );

  // ALL pins LOCKED student (เลขที่ 10) first, then sorts remaining students by student number (1, 2, 3)
  assert.deepEqual(
    filterProctoringRoster(roster, { statusFilter: 'ALL', examFilter: 'midterm_m5' }).map((s) => s.studentId),
    ['5010', '5001', '5002', '5003']
  );
});

test('Red Pen vector model supports Stylus-Only guard, eraser, stamps, undo/redo, clear, and dirty tracking', () => {
  assert.equal(isPointerAllowedForRedPen('pen', false), true);
  assert.equal(isPointerAllowedForRedPen('mouse', false), true);
  assert.equal(isPointerAllowedForRedPen('touch', false), false);
  assert.equal(isPointerAllowedForRedPen('touch', true), true);

  const model = createRedPenStrokeModel();
  const baseline = model.serialize();
  assert.equal(model.hasInk(), false);
  assert.equal(model.isDirtyComparedTo(baseline), false);

  model.pushItem({ tool: 'pen', color: '#ef4444', width: 3, points: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }] });
  model.pushItem({ tool: 'stamp', stamp: '✓', color: '#16a34a', size: 24, x: 0.8, y: 0.2 });
  assert.equal(model.getItems().length, 2);
  assert.equal(model.isDirtyComparedTo(baseline), true);

  // Erase the stamp near (0.8, 0.2)
  const erased = model.eraseNear(0.81, 0.21, 0.04);
  assert.equal(erased.stamp, '✓');
  assert.equal(model.getItems().length, 1);

  // Undo restores erased stamp; Redo removes it again
  assert.equal(model.undo(), true);
  assert.equal(model.getItems().length, 2);
  assert.equal(model.redo(), true);
  assert.equal(model.getItems().length, 1);

  // Clear + Undo restores items cleanly
  assert.equal(model.clear(), true);
  assert.equal(model.hasInk(), false);
  assert.equal(model.undo(), true);
  assert.equal(model.getItems().length, 1);
});

test('filterCatalogExamsForRoom and resolveExamSelectionForRoom filter exams for selected room and auto-pick single match', () => {
  const catalog = [
    { id: 'quiz_m4_1', title: 'M4 Quiz', allowedRooms: ['ม.4/1', 'ม.4/2'] },
    { id: 'quiz_m5_only', title: 'M5 Only', allowedRooms: ['ม.5/1'] },
    { id: 'shared_all', title: 'All Rooms', allowedRooms: ['ALL'] }
  ];

  // ALL rooms -> all 3 exams
  assert.deepEqual(filterCatalogExamsForRoom(catalog, 'ALL').map((e) => e.id), ['quiz_m4_1', 'quiz_m5_only', 'shared_all']);

  // Specific room ม.5/1 -> M5 Only + All Rooms (hides M4 Quiz)
  assert.deepEqual(filterCatalogExamsForRoom(catalog, 'ม.5/1').map((e) => e.id), ['quiz_m5_only', 'shared_all']);

  // Preserve current exam if still eligible for new room
  assert.equal(resolveExamSelectionForRoom(catalog, 'ม.5/1', 'shared_all', { autoPickSingle: true }), 'shared_all');

  // When current exam is NOT eligible for new room and multiple exams match -> reset to ''
  assert.equal(resolveExamSelectionForRoom(catalog, 'ม.5/1', 'quiz_m4_1', { autoPickSingle: true }), '');

  // When only 1 exam matches the newly selected room -> auto-select it
  const singleRoomCatalog = [
    { id: 'quiz_m4_1', allowedRooms: ['ม.4/1'] },
    { id: 'quiz_m5_only', allowedRooms: ['ม.5/1'] }
  ];
  assert.equal(resolveExamSelectionForRoom(singleRoomCatalog, 'ม.5/1', 'quiz_m4_1', { autoPickSingle: true }), 'quiz_m5_only');
  assert.equal(resolveExamSelectionForRoom(singleRoomCatalog, 'ม.5/1', '', { autoPickSingle: true }), 'quiz_m5_only');
  // Without autoPickSingle, explicit '' stays ''
  assert.equal(resolveExamSelectionForRoom(singleRoomCatalog, 'ม.5/1', '', { autoPickSingle: false }), '');
});

test('buildRubricQuickValues and normalizeRubricInputScore support 0.75, 0.25, 1.25 and arbitrary decimals', () => {
  assert.deepEqual(buildRubricQuickValues(0.75), [0, 0.5, 0.75]);
  assert.deepEqual(buildRubricQuickValues(0.25), [0, 0.25]);
  assert.deepEqual(buildRubricQuickValues(1.25), [0, 0.5, 1, 1.25]);
  assert.deepEqual(buildRubricQuickValues(2), [0, 0.5, 1, 1.5, 2]);
  assert.deepEqual(buildRubricQuickValues(0), [0]);

  assert.equal(normalizeRubricInputScore('0.75', 0.75), 0.75);
  assert.equal(normalizeRubricInputScore('0.375', 0.75), 0.38);
  assert.equal(normalizeRubricInputScore('2.5', 0.75), 0.75);
  assert.equal(normalizeRubricInputScore('-0.5', 0.75), 0);
  assert.equal(normalizeRubricInputScore('', 0.75), null);
  assert.equal(normalizeRubricInputScore('abc', 0.75), null);
});
