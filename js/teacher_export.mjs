/**
 * Pure utilities for teacher portal sorting, roster merging, and UTF-8 BOM CSV export.
 */

/**
 * Parse classroom string formatted like "ม.5/1 เลขที่ 12" into roomName and numeric studentNumber.
 */
export function parseClassroomAndNumber(rawClassroom) {
  const raw = String(rawClassroom || '').trim();
  if (!raw) {
    return { roomName: '', studentNumber: null };
  }
  const roomName = raw.replace(/\s*เลขที่.*$/i, '').trim();
  const numMatch = raw.match(/เลขที่\s*[:.]?\s*(\d+)/i);
  const studentNumber = numMatch ? Number.parseInt(numMatch[1], 10) : null;
  return {
    roomName,
    studentNumber: Number.isFinite(studentNumber) ? studentNumber : null
  };
}

/**
 * Natural Thai/numeric string comparator where empty values sort last.
 */
export function compareNaturalText(a, b) {
  const sa = String(a || '').trim();
  const sb = String(b || '').trim();
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  return sa.localeCompare(sb, 'th', { numeric: true, sensitivity: 'base' });
}

function toTimestampMs(value) {
  if (!value) return Number.POSITIVE_INFINITY;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
}

/**
 * Compare two student-like entries by roomName (natural), studentNumber (numeric), studentId, then submittedAt.
 */
export function compareByRoomAndNumber(aMeta, bMeta) {
  const parsedA = parseClassroomAndNumber(aMeta.classroom);
  const parsedB = parseClassroomAndNumber(bMeta.classroom);
  const roomA = String(aMeta.roomName || parsedA.roomName || '').trim();
  const roomB = String(bMeta.roomName || parsedB.roomName || '').trim();

  const roomCmp = compareNaturalText(roomA, roomB);
  if (roomCmp !== 0) return roomCmp;

  const numA = aMeta.studentNumber !== undefined ? aMeta.studentNumber : parsedA.studentNumber;
  const numB = bMeta.studentNumber !== undefined ? bMeta.studentNumber : parsedB.studentNumber;
  if (numA !== null && numB !== null && numA !== numB) {
    return numA - numB;
  }
  if (numA === null && numB !== null) return 1;
  if (numA !== null && numB === null) return -1;

  const idCmp = compareNaturalText(aMeta.studentId, bMeta.studentId);
  if (idCmp !== 0) return idCmp;

  const timeA = toTimestampMs(aMeta.submittedAt);
  const timeB = toTimestampMs(bMeta.submittedAt);
  if (timeA !== timeB) return timeA - timeB;
  return 0;
}

export function sortSubmissionsByStudentNumber(submissions = []) {
  return [...submissions].sort((a, b) => compareByRoomAndNumber(
    {
      classroom: a?.student?.classroom,
      studentId: a?.student?.id,
      submittedAt: a?.submittedAt
    },
    {
      classroom: b?.student?.classroom,
      studentId: b?.student?.id,
      submittedAt: b?.submittedAt
    }
  ));
}

export function sortRosterByStudentNumber(students = []) {
  return [...students].sort((a, b) => compareByRoomAndNumber(
    {
      classroom: a?.classroom,
      roomName: a?.roomName,
      studentId: a?.studentId
    },
    {
      classroom: b?.classroom,
      roomName: b?.roomName,
      studentId: b?.studentId
    }
  ));
}

export function extractDistinctRooms(submissions = [], rosterStudents = [], extraRooms = []) {
  const roomSet = new Set();
  submissions.forEach((sub) => {
    const { roomName } = parseClassroomAndNumber(sub?.student?.classroom);
    if (roomName) roomSet.add(roomName);
  });
  rosterStudents.forEach((st) => {
    const room = String(st?.roomName || parseClassroomAndNumber(st?.classroom).roomName || '').trim();
    if (room) roomSet.add(room);
  });
  extraRooms.forEach((rm) => {
    const clean = String(rm || '').trim();
    if (clean && clean !== 'ALL') roomSet.add(clean);
  });
  return Array.from(roomSet).sort(compareNaturalText);
}

export function filterAndSortSubmissions(submissions = [], { classroom = 'ALL' } = {}) {
  const targetRoom = String(classroom || 'ALL').trim();
  const filtered = !targetRoom || targetRoom === 'ALL'
    ? submissions
    : submissions.filter((sub) => parseClassroomAndNumber(sub?.student?.classroom).roomName === targetRoom);
  return sortSubmissionsByStudentNumber(filtered);
}

export function getExamMaxScores(examSet) {
  const questions = Array.isArray(examSet?.questions) ? examSet.questions : [];
  if (questions.length === 0) {
    const fallbackTotal = Number(examSet?.totalPoints);
    return {
      hasQuestionSchema: false,
      mcqMax: null,
      constructedMax: null,
      totalMax: Number.isFinite(fallbackTotal) && fallbackTotal > 0 ? Math.round(fallbackTotal * 100) / 100 : ''
    };
  }
  let mcqMax = 0;
  let constructedMax = 0;
  questions.forEach((q) => {
    const pts = Number(q?.points || 0);
    if (q?.type === 'mcq') mcqMax += pts;
    else constructedMax += pts;
  });
  mcqMax = Math.round(mcqMax * 100) / 100;
  constructedMax = Math.round(constructedMax * 100) / 100;
  return {
    hasQuestionSchema: true,
    mcqMax,
    constructedMax,
    totalMax: Math.round((mcqMax + constructedMax) * 100) / 100
  };
}

/**
 * Determine whether a submission should display as GRADED (including MCQ-only exams).
 */
export function isSubmissionEffectivelyGraded(sub, examSet) {
  if (!sub) return false;
  if (sub.gradingStatus === 'GRADED') return true;
  const maxInfo = getExamMaxScores(examSet);
  return maxInfo.hasQuestionSchema && maxInfo.constructedMax === 0;
}

export function isRoomEligibleForExam(roomName, allowedRooms) {
  if (!Array.isArray(allowedRooms) || allowedRooms.length === 0 || allowedRooms.includes('ALL')) {
    return true;
  }
  return allowedRooms.includes(String(roomName || '').trim());
}

export function formatExportTimestamp(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const CSV_HEADERS = [
  'ห้อง',
  'เลขที่',
  'รหัสประจำตัว',
  'ชื่อ-นามสกุล',
  'รหัสชุดข้อสอบ',
  'คะแนนปรนัย',
  'คะแนนอัตนัย',
  'คะแนนรวม',
  'คะแนนเต็ม',
  'สถานะการตรวจ',
  'จำนวนครั้งหลุดจอ',
  'เวลาที่ส่ง',
  'ความเห็นครู'
];

/**
 * Build merged, sorted export rows for a single examId combining submitted records and eligible unsubmitted roster students.
 */
export function buildScoreExportRows({
  examId,
  examSet = null,
  allowedRooms = ['ALL'],
  submissions = [],
  rosterStudents = [],
  classroomFilter = 'ALL'
}) {
  const targetExamId = String(examId || '').trim();
  const targetRoom = String(classroomFilter || 'ALL').trim() || 'ALL';
  const maxInfo = getExamMaxScores(examSet);
  const totalMaxCell = maxInfo.totalMax !== '' && maxInfo.totalMax !== null ? maxInfo.totalMax : '';
  const isMcqOnly = maxInfo.hasQuestionSchema && maxInfo.constructedMax === 0;

  const matchingSubs = submissions.filter((sub) => {
    if (targetExamId && String(sub?.examId || '').trim() !== targetExamId) return false;
    if (targetRoom !== 'ALL') {
      const { roomName } = parseClassroomAndNumber(sub?.student?.classroom);
      if (roomName !== targetRoom) return false;
    }
    return true;
  });

  const submittedStudentIds = new Set();
  const records = [];

  matchingSubs.forEach((sub) => {
    const sid = String(sub?.student?.id || '').trim();
    if (sid) submittedStudentIds.add(sid);
    const { roomName, studentNumber } = parseClassroomAndNumber(sub?.student?.classroom);
    const graded = isSubmissionEffectivelyGraded(sub, examSet);
    const mcqScore = Number(sub?.mcqScore || 0);

    let constructedScore = '';
    let totalScore = '';
    let gradingStatusText = 'รอตรวจ';

    if (graded) {
      gradingStatusText = 'ตรวจแล้ว';
      constructedScore = isMcqOnly ? 0 : Number(sub?.constructedScore || 0);
      totalScore = isMcqOnly
        ? (sub?.totalScore !== undefined && sub?.totalScore !== null ? Number(sub.totalScore) : mcqScore)
        : Number(sub?.totalScore || 0);
    }

    const incCount = sub?.incidentCount !== undefined && sub?.incidentCount !== null
      ? Number(sub.incidentCount)
      : (Array.isArray(sub?.incidentLogs) ? sub.incidentLogs.length : 0);

    records.push({
      sortMeta: {
        classroom: sub?.student?.classroom,
        roomName,
        studentNumber,
        studentId: sid,
        submittedAt: sub?.submittedAt
      },
      cells: [
        roomName,
        studentNumber !== null ? studentNumber : '',
        sid,
        String(sub?.student?.name || ''),
        String(sub?.examId || targetExamId),
        mcqScore,
        constructedScore,
        totalScore,
        totalMaxCell,
        gradingStatusText,
        incCount,
        formatExportTimestamp(sub?.submittedAt),
        String(sub?.teacherComment || '')
      ]
    });
  });

  rosterStudents.forEach((st) => {
    const sid = String(st?.studentId || '').trim();
    if (!sid || submittedStudentIds.has(sid)) return;
    const parsed = parseClassroomAndNumber(st?.classroom);
    const roomName = String(st?.roomName || parsed.roomName || '').trim();
    if (targetRoom !== 'ALL' && roomName !== targetRoom) return;
    if (!isRoomEligibleForExam(roomName, allowedRooms)) return;

    records.push({
      sortMeta: {
        classroom: st?.classroom,
        roomName,
        studentNumber: parsed.studentNumber,
        studentId: sid,
        submittedAt: null
      },
      cells: [
        roomName,
        parsed.studentNumber !== null ? parsed.studentNumber : '',
        sid,
        String(st?.name || ''),
        targetExamId,
        '',
        '',
        '',
        totalMaxCell,
        'ยังไม่ส่ง',
        '',
        '',
        ''
      ]
    });
  });

  records.sort((a, b) => compareByRoomAndNumber(a.sortMeta, b.sortMeta));
  return records.map((r) => r.cells);
}

export function escapeCsvCell(value) {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildScoreCsvContent(exportOptions) {
  const rows = buildScoreExportRows(exportOptions);
  const allRows = [CSV_HEADERS, ...rows];
  const body = allRows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  return '\uFEFF' + body;
}

export function buildExportFilename(examId, classroomFilter = 'ALL', date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const datePart = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const sanitizePart = (val, fallback) => {
    const clean = String(val || '').trim().replace(/[\\/]/g, '-').replace(/[:*?"<>|\s]+/g, '_');
    return clean || fallback;
  };
  const safeExam = sanitizePart(examId, 'exam');
  const safeRoom = classroomFilter && classroomFilter !== 'ALL' ? sanitizePart(classroomFilter, 'all') : 'all';
  return `scores_${safeExam}_${safeRoom}_${datePart}.csv`;
}

function toSubmittedTimeMs(value) {
  if (!value) return -1;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : -1;
}

function formatScoreNum(val) {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/**
 * Build a LINE-ready plain text score report sorted by room and student number.
 * Ungraded constructed items (PENDING_RUBRIC) count as 0 in the provisional total.
 * If a student has multiple submissions for the same exam, the latest submission is used.
 */
export function buildTextScoreReport({
  examId,
  examSet = null,
  allowedRooms = ['ALL'],
  submissions = [],
  rosterStudents = [],
  classroomFilter = 'ALL',
  includeUnsubmitted = true,
  includeBreakdown = false
}) {
  const targetExamId = String(examId || '').trim();
  const targetRoom = String(classroomFilter || 'ALL').trim() || 'ALL';
  const maxInfo = getExamMaxScores(examSet);
  const totalMax = maxInfo.totalMax !== '' && maxInfo.totalMax !== null ? maxInfo.totalMax : '';
  const isMcqOnly = maxInfo.hasQuestionSchema && maxInfo.constructedMax === 0;
  const examTitle = String(examSet?.title || targetExamId || 'แบบทดสอบ').trim();

  // Keep latest submission per studentId
  const latestByStudentId = new Map();
  const anonymousSubs = [];
  submissions.forEach((sub) => {
    if (targetExamId && String(sub?.examId || '').trim() !== targetExamId) return;
    const { roomName } = parseClassroomAndNumber(sub?.student?.classroom);
    if (targetRoom !== 'ALL' && roomName !== targetRoom) return;

    const sid = String(sub?.student?.id || '').trim();
    if (!sid) {
      anonymousSubs.push(sub);
      return;
    }
    const prev = latestByStudentId.get(sid);
    if (!prev || toSubmittedTimeMs(sub?.submittedAt) >= toSubmittedTimeMs(prev?.submittedAt)) {
      latestByStudentId.set(sid, sub);
    }
  });

  const submittedSubs = [...latestByStudentId.values(), ...anonymousSubs];
  const submittedIds = new Set(latestByStudentId.keys());
  const entries = [];

  submittedSubs.forEach((sub) => {
    const sid = String(sub?.student?.id || '').trim();
    const { roomName, studentNumber } = parseClassroomAndNumber(sub?.student?.classroom);
    const graded = isSubmissionEffectivelyGraded(sub, examSet);
    const mcqScore = Number(sub?.mcqScore || 0);
    const constructedScore = graded
      ? (isMcqOnly ? 0 : Number(sub?.constructedScore || 0))
      : 0;
    const totalScore = graded
      ? (isMcqOnly
        ? (sub?.totalScore !== undefined && sub?.totalScore !== null ? Number(sub.totalScore) : mcqScore)
        : Number(sub?.totalScore !== undefined && sub?.totalScore !== null ? sub.totalScore : mcqScore + constructedScore))
      : mcqScore;

    entries.push({
      submitted: true,
      graded,
      roomName: roomName || 'ไม่ระบุห้อง',
      studentNumber,
      name: String(sub?.student?.name || sid || 'ไม่ระบุชื่อ').trim(),
      mcqScore,
      constructedScore,
      totalScore,
      sortMeta: {
        classroom: sub?.student?.classroom,
        roomName,
        studentNumber,
        studentId: sid,
        submittedAt: sub?.submittedAt
      }
    });
  });

  if (includeUnsubmitted) {
    rosterStudents.forEach((st) => {
      const sid = String(st?.studentId || '').trim();
      if (!sid || submittedIds.has(sid)) return;
      const parsed = parseClassroomAndNumber(st?.classroom);
      const roomName = String(st?.roomName || parsed.roomName || '').trim();
      if (targetRoom !== 'ALL' && roomName !== targetRoom) return;
      if (!isRoomEligibleForExam(roomName, allowedRooms)) return;

      entries.push({
        submitted: false,
        graded: false,
        roomName: roomName || 'ไม่ระบุห้อง',
        studentNumber: parsed.studentNumber,
        name: String(st?.name || sid).trim(),
        mcqScore: 0,
        constructedScore: 0,
        totalScore: 0,
        sortMeta: {
          classroom: st?.classroom,
          roomName,
          studentNumber: parsed.studentNumber,
          studentId: sid,
          submittedAt: null
        }
      });
    });
  }

  entries.sort((a, b) => compareByRoomAndNumber(a.sortMeta, b.sortMeta));

  const headerLines = [
    `📊 ผลคะแนน: ${examTitle}`,
    `🏫 ห้อง: ${targetRoom === 'ALL' ? 'ทุกห้องเรียน' : targetRoom}${totalMax !== '' ? ` (เต็ม ${formatScoreNum(totalMax)} คะแนน)` : ''}`
  ];

  if (entries.length === 0) {
    return [...headerLines, '--------------------------------', 'ยังไม่มีรายชื่อหรือผลคะแนนในเงื่อนไขที่เลือก'].join('\n');
  }

  const lines = [...headerLines, '--------------------------------'];
  let currentRoomHeader = null;
  let submittedCount = 0;

  entries.forEach((item) => {
    if (item.submitted) submittedCount += 1;
    if (targetRoom === 'ALL' && item.roomName !== currentRoomHeader) {
      if (currentRoomHeader !== null) lines.push('');
      currentRoomHeader = item.roomName;
      lines.push(`[ห้อง ${currentRoomHeader}]`);
    }

    const numPrefix = item.studentNumber !== null ? `เลขที่ ${item.studentNumber} ` : '';
    if (!item.submitted) {
      lines.push(`${numPrefix}${item.name} : ยังไม่ส่ง`);
      return;
    }

    const totalText = totalMax !== ''
      ? `${formatScoreNum(item.totalScore)}/${formatScoreNum(totalMax)} คะแนน`
      : `${formatScoreNum(item.totalScore)} คะแนน`;

    let breakdownText = '';
    if (includeBreakdown && !isMcqOnly) {
      const pendingTag = item.graded ? '' : ' [ยังไม่ตรวจข้อเขียน]';
      breakdownText = ` (ปรนัย ${formatScoreNum(item.mcqScore)} + อัตนัย ${formatScoreNum(item.constructedScore)}${pendingTag})`;
    }
    lines.push(`${numPrefix}${item.name} : ${totalText}${breakdownText}`);
  });

  lines.push('--------------------------------');
  const summaryText = includeUnsubmitted
    ? `สรุป: ส่งแล้ว ${submittedCount}/${entries.length} คน`
    : `สรุป: ส่งแล้วทั้งหมด ${submittedCount} คน`;
  lines.push(summaryText);

  return lines.join('\n');
}
