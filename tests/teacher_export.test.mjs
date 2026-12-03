import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseClassroomAndNumber,
  sortSubmissionsByStudentNumber,
  sortRosterByStudentNumber,
  extractDistinctRooms,
  filterAndSortSubmissions,
  isSubmissionEffectivelyGraded,
  buildScoreExportRows,
  buildScoreCsvContent,
  buildExportFilename,
  buildTextScoreReport,
  CSV_HEADERS
} from '../js/teacher_export.mjs';

test('parseClassroomAndNumber extracts roomName and numeric studentNumber safely', () => {
  assert.deepEqual(parseClassroomAndNumber('ม.5/1 เลขที่ 12'), { roomName: 'ม.5/1', studentNumber: 12 });
  assert.deepEqual(parseClassroomAndNumber('ม.4/10 เลขที่ 2'), { roomName: 'ม.4/10', studentNumber: 2 });
  assert.deepEqual(parseClassroomAndNumber('ม.5/2'), { roomName: 'ม.5/2', studentNumber: null });
  assert.deepEqual(parseClassroomAndNumber(''), { roomName: '', studentNumber: null });
});

test('sortSubmissionsByStudentNumber sorts naturally by room, numeric student number, studentId, then submittedAt', () => {
  const input = [
    { submissionId: 's1', submittedAt: '2026-12-02T09:10:00Z', student: { id: '5010', name: 'D', classroom: 'ม.4/10 เลขที่ 2' } },
    { submissionId: 's2', submittedAt: '2026-12-02T09:05:00Z', student: { id: '5001', name: 'A', classroom: 'ม.4/2 เลขที่ 10' } },
    { submissionId: 's3', submittedAt: '2026-12-02T09:00:00Z', student: { id: '5002', name: 'B', classroom: 'ม.4/2 เลขที่ 2' } },
    { submissionId: 's4', submittedAt: '2026-12-02T09:20:00Z', student: { id: '5003', name: 'C-late', classroom: 'ม.4/2' } },
    { submissionId: 's5', submittedAt: '2026-12-02T09:15:00Z', student: { id: '5002', name: 'B-retake', classroom: 'ม.4/2 เลขที่ 2' } }
  ];

  const sorted = sortSubmissionsByStudentNumber(input);
  assert.deepEqual(sorted.map((s) => s.submissionId), ['s3', 's5', 's2', 's4', 's1']);
  // Original array must remain untouched
  assert.deepEqual(input.map((s) => s.submissionId), ['s1', 's2', 's3', 's4', 's5']);
});

test('sortRosterByStudentNumber and extractDistinctRooms sort rooms and numbers naturally', () => {
  const roster = [
    { studentId: '402', name: 'N2', classroom: 'ม.4/10 เลขที่ 1', roomName: 'ม.4/10' },
    { studentId: '401', name: 'N1', classroom: 'ม.4/2 เลขที่ 10', roomName: 'ม.4/2' },
    { studentId: '400', name: 'N0', classroom: 'ม.4/2 เลขที่ 2', roomName: 'ม.4/2' }
  ];

  const sortedRoster = sortRosterByStudentNumber(roster);
  assert.deepEqual(sortedRoster.map((r) => r.studentId), ['400', '401', '402']);

  const rooms = extractDistinctRooms([], sortedRoster, ['ม.4/1']);
  assert.deepEqual(rooms, ['ม.4/1', 'ม.4/2', 'ม.4/10']);
});

test('filterAndSortSubmissions filters by room while preserving student number order', () => {
  const subs = [
    { submissionId: 'a', submittedAt: '2026-12-02T08:00:00Z', student: { id: '1', name: 'A', classroom: 'ม.5/2 เลขที่ 5' } },
    { submissionId: 'b', submittedAt: '2026-12-02T08:01:00Z', student: { id: '2', name: 'B', classroom: 'ม.5/1 เลขที่ 12' } },
    { submissionId: 'c', submittedAt: '2026-12-02T08:02:00Z', student: { id: '3', name: 'C', classroom: 'ม.5/1 เลขที่ 3' } }
  ];

  const m51 = filterAndSortSubmissions(subs, { classroom: 'ม.5/1' });
  assert.deepEqual(m51.map((s) => s.submissionId), ['c', 'b']);

  const all = filterAndSortSubmissions(subs, { classroom: 'ALL' });
  assert.deepEqual(all.map((s) => s.submissionId), ['c', 'b', 'a']);
});

test('buildScoreExportRows merges eligible roster, handles PENDING_RUBRIC vs GRADED vs MCQ-only, and keeps retakes', () => {
  const mixedExam = {
    id: 'midterm_m5',
    questions: [
      { id: 1, type: 'mcq', points: 2 },
      { id: 2, type: 'constructed', points: 3 }
    ]
  };

  const rosterStudents = [
    { studentId: '5001', name: 'คนที่ 1', classroom: 'ม.5/1 เลขที่ 1', roomName: 'ม.5/1' },
    { studentId: '5002', name: 'คนที่ 2', classroom: 'ม.5/1 เลขที่ 2', roomName: 'ม.5/1' },
    { studentId: '5010', name: 'คนที่ 10', classroom: 'ม.5/1 เลขที่ 10', roomName: 'ม.5/1' },
    { studentId: '5099', name: 'ต่างห้องไม่ได้สอบ', classroom: 'ม.5/2 เลขที่ 1', roomName: 'ม.5/2' }
  ];

  const submissions = [
    {
      submissionId: 'sub_10',
      examId: 'midterm_m5',
      submittedAt: '2026-12-02T03:00:00Z',
      student: { id: '5010', name: 'คนที่ 10', classroom: 'ม.5/1 เลขที่ 10' },
      mcqScore: 2,
      constructedScore: 2.5,
      totalScore: 4.5,
      gradingStatus: 'GRADED',
      incidentCount: 1,
      teacherComment: 'ดีมาก, ชัดเจน "ครบ"'
    },
    {
      submissionId: 'sub_1_a',
      examId: 'midterm_m5',
      submittedAt: '2026-12-02T02:00:00Z',
      student: { id: '5001', name: 'คนที่ 1', classroom: 'ม.5/1 เลขที่ 1' },
      mcqScore: 1,
      constructedScore: 0,
      totalScore: 1,
      gradingStatus: 'PENDING_RUBRIC',
      incidentCount: 0,
      teacherComment: ''
    },
    {
      submissionId: 'sub_1_b',
      examId: 'midterm_m5',
      submittedAt: '2026-12-02T02:30:00Z',
      student: { id: '5001', name: 'คนที่ 1', classroom: 'ม.5/1 เลขที่ 1' },
      mcqScore: 2,
      constructedScore: 3,
      totalScore: 5,
      gradingStatus: 'GRADED',
      incidentCount: 0,
      teacherComment: 'สอบซ่อม'
    }
  ];

  const rows = buildScoreExportRows({
    examId: 'midterm_m5',
    examSet: mixedExam,
    allowedRooms: ['ม.5/1'],
    submissions,
    rosterStudents,
    classroomFilter: 'ALL'
  });

  // Should contain 4 rows: 5001 (attempt 1), 5001 (attempt 2), 5002 (unsubmitted), 5010 (graded); excludes 5099 from ม.5/2
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((r) => [r[1], r[2], r[9]]), [
    [1, '5001', 'รอตรวจ'],
    [1, '5001', 'ตรวจแล้ว'],
    [2, '5002', 'ยังไม่ส่ง'],
    [10, '5010', 'ตรวจแล้ว']
  ]);

  // PENDING_RUBRIC leaves constructedScore and totalScore blank, keeps mcqScore
  assert.equal(rows[0][5], 1);
  assert.equal(rows[0][6], '');
  assert.equal(rows[0][7], '');
  assert.equal(rows[0][8], 5);

  // Unsubmitted leaves all earned score fields blank, keeps totalMax
  assert.equal(rows[2][5], '');
  assert.equal(rows[2][6], '');
  assert.equal(rows[2][7], '');
  assert.equal(rows[2][8], 5);

  // GRADED shows full breakdown
  assert.equal(rows[3][5], 2);
  assert.equal(rows[3][6], 2.5);
  assert.equal(rows[3][7], 4.5);
  assert.equal(rows[3][10], 1);

  // MCQ-only exam auto-marks PENDING_RUBRIC as ตรวจแล้ว
  const mcqOnlyExam = {
    id: 'quiz_mcq',
    questions: [{ id: 1, type: 'mcq', points: 5 }]
  };
  const mcqSub = {
    submissionId: 'sub_mcq',
    examId: 'quiz_mcq',
    submittedAt: '2026-12-02T03:00:00Z',
    student: { id: '5001', name: 'คนที่ 1', classroom: 'ม.5/1 เลขที่ 1' },
    mcqScore: 4,
    constructedScore: 0,
    totalScore: 4,
    gradingStatus: 'PENDING_RUBRIC',
    incidentCount: 0
  };
  assert.equal(isSubmissionEffectivelyGraded(mcqSub, mcqOnlyExam), true);
  const mcqRows = buildScoreExportRows({
    examId: 'quiz_mcq',
    examSet: mcqOnlyExam,
    allowedRooms: ['ม.5/1'],
    submissions: [mcqSub],
    rosterStudents: [rosterStudents[0]],
    classroomFilter: 'ม.5/1'
  });
  assert.equal(mcqRows.length, 1);
  assert.equal(mcqRows[0][6], 0);
  assert.equal(mcqRows[0][7], 4);
  assert.equal(mcqRows[0][9], 'ตรวจแล้ว');
});

test('buildScoreCsvContent prepends UTF-8 BOM and escapes commas and quotes properly', () => {
  const csv = buildScoreCsvContent({
    examId: 'midterm_m5',
    examSet: { id: 'midterm_m5', questions: [{ id: 1, type: 'mcq', points: 1 }] },
    allowedRooms: ['ALL'],
    submissions: [
      {
        submissionId: 'sub_1',
        examId: 'midterm_m5',
        submittedAt: '2026-12-02T03:00:00Z',
        student: { id: '5001', name: 'สมชาย, รักเรียน', classroom: 'ม.5/1 เลขที่ 1' },
        mcqScore: 1,
        totalScore: 1,
        gradingStatus: 'PENDING_RUBRIC',
        incidentCount: 0,
        teacherComment: 'หมายเหตุ "ทดสอบ"\nบรรทัดสอง'
      }
    ],
    rosterStudents: [],
    classroomFilter: 'ALL'
  });

  assert.ok(csv.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM for Thai Excel compatibility');
  const withoutBom = csv.slice(1);
  assert.ok(withoutBom.startsWith(CSV_HEADERS.join(',')));
  assert.ok(withoutBom.includes('"สมชาย, รักเรียน"'));
  assert.ok(withoutBom.includes('"หมายเหตุ ""ทดสอบ""\nบรรทัดสอง"'));
});

test('buildExportFilename sanitizes slashes and formats date', () => {
  const dt = new Date(2026, 11, 2); // 2026-12-02
  assert.equal(buildExportFilename('midterm_m5_add', 'ม.5/1', dt), 'scores_midterm_m5_add_ม.5-1_2026-12-02.csv');
  assert.equal(buildExportFilename('midterm_m5_add', 'ALL', dt), 'scores_midterm_m5_add_all_2026-12-02.csv');
});

test('buildTextScoreReport treats ungraded constructed items as 0, uses latest retake, sorts naturally, and respects toggles', () => {
  const examSet = {
    id: 'midterm_m5',
    title: 'กลางภาค คณิตเพิ่มเติม ม.5',
    questions: [
      { id: 1, type: 'mcq', points: 10 },
      { id: 2, type: 'constructed', points: 5 }
    ]
  };

  const rosterStudents = [
    { studentId: '5001', name: 'สมชาย รักเรียน', classroom: 'ม.5/1 เลขที่ 1', roomName: 'ม.5/1' },
    { studentId: '5002', name: 'มานี มีนา', classroom: 'ม.5/1 เลขที่ 2', roomName: 'ม.5/1' },
    { studentId: '5010', name: 'ปิติ ใจดี', classroom: 'ม.5/1 เลขที่ 10', roomName: 'ม.5/1' },
    { studentId: '5020', name: 'ชูใจ อีกห้อง', classroom: 'ม.5/2 เลขที่ 1', roomName: 'ม.5/2' }
  ];

  const submissions = [
    // Student 5001 submitted twice -> latest (02:30Z) should win over old (02:00Z)
    {
      submissionId: 's1_old',
      examId: 'midterm_m5',
      submittedAt: '2026-12-02T02:00:00Z',
      student: { id: '5001', name: 'สมชาย รักเรียน', classroom: 'ม.5/1 เลขที่ 1' },
      mcqScore: 4,
      constructedScore: 1,
      totalScore: 5,
      gradingStatus: 'GRADED'
    },
    {
      submissionId: 's1_new',
      examId: 'midterm_m5',
      submittedAt: '2026-12-02T02:30:00Z',
      student: { id: '5001', name: 'สมชาย รักเรียน', classroom: 'ม.5/1 เลขที่ 1' },
      mcqScore: 8,
      constructedScore: 4.5,
      totalScore: 12.5,
      gradingStatus: 'GRADED'
    },
    // Student 5002 is PENDING_RUBRIC -> ungraded constructed counts as 0 -> total = mcqScore (7)
    {
      submissionId: 's2',
      examId: 'midterm_m5',
      submittedAt: '2026-12-02T02:45:00Z',
      student: { id: '5002', name: 'มานี มีนา', classroom: 'ม.5/1 เลขที่ 2' },
      mcqScore: 7,
      constructedScore: 0,
      totalScore: 7,
      gradingStatus: 'PENDING_RUBRIC'
    }
  ];

  // Single room with unsubmitted included, compact format
  const report = buildTextScoreReport({
    examId: 'midterm_m5',
    examSet,
    allowedRooms: ['ม.5/1', 'ม.5/2'],
    submissions,
    rosterStudents,
    classroomFilter: 'ม.5/1',
    includeUnsubmitted: true,
    includeBreakdown: false
  });

  const expectedSingleRoom = [
    '📊 ผลคะแนน: กลางภาค คณิตเพิ่มเติม ม.5',
    '🏫 ห้อง: ม.5/1 (เต็ม 15 คะแนน)',
    '--------------------------------',
    'เลขที่ 1 สมชาย รักเรียน : 12.5/15 คะแนน',
    'เลขที่ 2 มานี มีนา : 7/15 คะแนน',
    'เลขที่ 10 ปิติ ใจดี : ยังไม่ส่ง',
    '--------------------------------',
    'สรุป: ส่งแล้ว 2/3 คน'
  ].join('\n');
  assert.equal(report, expectedSingleRoom);

  // Exclude unsubmitted + include breakdown across ALL rooms
  const reportAllBreakdown = buildTextScoreReport({
    examId: 'midterm_m5',
    examSet,
    allowedRooms: ['ม.5/1', 'ม.5/2'],
    submissions,
    rosterStudents,
    classroomFilter: 'ALL',
    includeUnsubmitted: false,
    includeBreakdown: true
  });
  assert.ok(reportAllBreakdown.includes('[ห้อง ม.5/1]'));
  assert.ok(reportAllBreakdown.includes('เลขที่ 1 สมชาย รักเรียน : 12.5/15 คะแนน (ปรนัย 8 + อัตนัย 4.5)'));
  assert.ok(reportAllBreakdown.includes('เลขที่ 2 มานี มีนา : 7/15 คะแนน (ปรนัย 7 + อัตนัย 0 [ยังไม่ตรวจข้อเขียน])'));
  assert.ok(!reportAllBreakdown.includes('ปิติ ใจดี'));
  assert.ok(reportAllBreakdown.includes('สรุป: ส่งแล้วทั้งหมด 2 คน'));
});
