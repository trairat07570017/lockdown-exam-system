/**
 * Pure Teacher Portal UX helpers:
 * - Submission search, status filtering, and next/prev/next-pending navigation
 * - Live Proctoring classification, filtering, KPI summary, and clock formatting
 * - Scale-safe Normalized Vector Red Pen model, stylus palm-rejection guard, and shared renderer
 */

import {
  parseClassroomAndNumber,
  sortSubmissionsByStudentNumber,
  sortRosterByStudentNumber,
  isSubmissionEffectivelyGraded,
  isRoomEligibleForExam
} from './teacher_export.mjs';

export function getSubmissionIncidentCount(sub) {
  if (!sub) return 0;
  if (sub.incidentCount !== undefined && sub.incidentCount !== null) {
    return Number(sub.incidentCount) || 0;
  }
  return Array.isArray(sub.incidentLogs) ? sub.incidentLogs.length : 0;
}

export function matchesStudentQuery(query, { name = '', studentId = '', classroom = '' } = {}) {
  const cleanQ = String(query || '').trim().toLowerCase();
  if (!cleanQ) return true;
  const { studentNumber } = parseClassroomAndNumber(classroom);
  const fields = [
    String(name || ''),
    String(studentId || ''),
    String(classroom || ''),
    studentNumber !== null ? String(studentNumber) : ''
  ];
  return fields.some((f) => f.toLowerCase().includes(cleanQ));
}

export function filterSubmissions(
  submissions = [],
  { classroom = 'ALL', query = '', statusFilter = 'ALL', examSets = {} } = {}
) {
  const targetRoom = String(classroom || 'ALL').trim() || 'ALL';
  const targetStatus = String(statusFilter || 'ALL').trim() || 'ALL';

  const filtered = submissions.filter((sub) => {
    const stu = sub?.student || {};
    if (targetRoom !== 'ALL') {
      const { roomName } = parseClassroomAndNumber(stu.classroom);
      if (roomName !== targetRoom) return false;
    }

    if (!matchesStudentQuery(query, { name: stu.name, studentId: stu.id, classroom: stu.classroom })) {
      return false;
    }

    if (targetStatus === 'ALL') return true;
    const examSet = examSets[sub?.examId] || null;
    const graded = isSubmissionEffectivelyGraded(sub, examSet);
    if (targetStatus === 'PENDING') return !graded;
    if (targetStatus === 'GRADED') return graded;
    if (targetStatus === 'INCIDENT') return getSubmissionIncidentCount(sub) > 0;
    return true;
  });

  return sortSubmissionsByStudentNumber(filtered);
}

export function getSubmissionNavigation(visibleSubmissions = [], currentSubmissionId = null, examSets = {}) {
  const total = visibleSubmissions.length;
  const currentIndex = currentSubmissionId
    ? visibleSubmissions.findIndex((s) => s.submissionId === currentSubmissionId)
    : -1;

  const prevSub = currentIndex > 0 ? visibleSubmissions[currentIndex - 1] : null;
  const nextSub = currentIndex >= 0 && currentIndex < total - 1 ? visibleSubmissions[currentIndex + 1] : null;

  let nextPendingSub = null;
  if (total > 0) {
    const startIdx = currentIndex >= 0 ? currentIndex + 1 : 0;
    for (let offset = 0; offset < total; offset++) {
      const idx = (startIdx + offset) % total;
      const candidate = visibleSubmissions[idx];
      if (!candidate || candidate.submissionId === currentSubmissionId) continue;
      const examSet = examSets[candidate.examId] || null;
      if (!isSubmissionEffectivelyGraded(candidate, examSet)) {
        nextPendingSub = candidate;
        break;
      }
    }
  }

  return { currentIndex, total, prevSub, nextSub, nextPendingSub };
}

export function classifyRosterStudentState(student, examFilter = 'ALL') {
  if (!student) return 'NOT_STARTED';
  if (student.isOnline) {
    if (student.live && student.live.phase === 'LOCKED') {
      return 'LOCKED';
    }
    return 'ONLINE';
  }
  const submittedExams = Array.isArray(student.submittedExams) ? student.submittedExams : [];
  const hasSubmitted = examFilter === 'ALL'
    ? submittedExams.length > 0
    : submittedExams.includes(examFilter);
  if (hasSubmitted || String(student.status || '').startsWith('ส่ง')) {
    return 'SUBMITTED';
  }
  return 'NOT_STARTED';
}

export function getRosterIncidentInfo(student) {
  if (!student) return { count: 0, reason: '', time: '', source: 'none' };
  if (student.isOnline && student.live) {
    const count = Number(student.live.incidentCount || 0);
    const rawReason = String(student.live.lastViolationReason || '');
    const qLabel = String(student.live.lastViolationQuestionLabel || '').trim();
    const formattedReason = (rawReason && qLabel && !rawReason.startsWith(qLabel))
      ? `${qLabel}: ${rawReason}`
      : rawReason;
    return {
      count,
      reason: formattedReason,
      time: String(student.live.lastViolationTime || ''),
      questionLabel: qLabel,
      source: count > 0 ? 'live' : 'none'
    };
  }
  if (student.submittedIncident) {
    const count = Number(student.submittedIncident.incidentCount || 0);
    return {
      count,
      reason: String(student.submittedIncident.incidentText || ''),
      time: '',
      source: count > 0 ? 'submitted' : 'none'
    };
  }
  return { count: 0, reason: '', time: '', source: 'none' };
}

export function summarizeProctoringRoster(students = [], examFilter = 'ALL') {
  const summary = {
    total: students.length,
    activeOnline: 0,
    locked: 0,
    submitted: 0,
    notStarted: 0,
    incidentAlertCount: 0
  };
  students.forEach((st) => {
    const kind = classifyRosterStudentState(st, examFilter);
    const inc = getRosterIncidentInfo(st);
    if (kind === 'LOCKED') {
      summary.activeOnline += 1;
      summary.locked += 1;
      summary.incidentAlertCount += 1;
    } else if (kind === 'ONLINE') {
      summary.activeOnline += 1;
      if (inc.count > 0) {
        summary.incidentAlertCount += 1;
      }
    } else if (kind === 'SUBMITTED') {
      summary.submitted += 1;
      if (inc.count > 0) {
        summary.incidentAlertCount += 1;
      }
    } else {
      summary.notStarted += 1;
    }
  });
  return summary;
}

export function filterProctoringRoster(
  students = [],
  { classroom = 'ALL', query = '', statusFilter = 'ALL', examFilter = 'ALL', pinLockedFirst = true } = {}
) {
  const targetRoom = String(classroom || 'ALL').trim() || 'ALL';
  const targetStatus = String(statusFilter || 'ALL').trim() || 'ALL';

  const filtered = students.filter((st) => {
    const roomName = String(st?.roomName || parseClassroomAndNumber(st?.classroom).roomName || '').trim();
    if (targetRoom !== 'ALL' && roomName !== targetRoom) return false;
    if (!matchesStudentQuery(query, { name: st?.name, studentId: st?.studentId, classroom: st?.classroom })) {
      return false;
    }
    if (targetStatus === 'ALL') return true;
    const kind = classifyRosterStudentState(st, examFilter);
    const inc = getRosterIncidentInfo(st);
    if (targetStatus === 'ONLINE') return kind === 'ONLINE' || kind === 'LOCKED';
    if (targetStatus === 'LOCKED_ONLY') return kind === 'LOCKED';
    if (targetStatus === 'INCIDENT' || targetStatus === 'LOCKED') {
      return kind === 'LOCKED' || inc.count > 0;
    }
    if (targetStatus === 'SUBMITTED') return kind === 'SUBMITTED';
    if (targetStatus === 'NOT_STARTED') return kind === 'NOT_STARTED';
    return true;
  });

  const sorted = sortRosterByStudentNumber(filtered);
  if (!pinLockedFirst) return sorted;

  const lockedRows = [];
  const otherRows = [];
  sorted.forEach((st) => {
    if (classifyRosterStudentState(st, examFilter) === 'LOCKED') {
      lockedRows.push(st);
    } else {
      otherRows.push(st);
    }
  });
  return [...lockedRows, ...otherRows];
}

export function formatRemainingClock(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(Number(seconds))) {
    return '--:--';
  }
  const safe = Math.max(0, Math.floor(Number(seconds)));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function isPointerAllowedForRedPen(pointerType, allowFingerDraw = false) {
  if (pointerType === 'touch') {
    return Boolean(allowFingerDraw);
  }
  return true;
}

function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const rx = px - projX;
  const ry = py - projY;
  return rx * rx + ry * ry;
}

function isItemHit(item, nx, ny, radiusSq) {
  if (!item) return false;
  if (item.tool === 'stamp') {
    const dx = nx - Number(item.x || 0);
    const dy = ny - Number(item.y || 0);
    return (dx * dx + dy * dy) <= Math.max(radiusSq, 0.0012);
  }
  const pts = Array.isArray(item.points) ? item.points : [];
  if (pts.length === 0) return false;
  if (pts.length === 1) {
    const dx = nx - pts[0].x;
    const dy = ny - pts[0].y;
    return (dx * dx + dy * dy) <= radiusSq;
  }
  for (let i = 1; i < pts.length; i++) {
    if (pointToSegmentDistSq(nx, ny, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= radiusSq) {
      return true;
    }
  }
  return false;
}

export function createRedPenStrokeModel(initialItems = []) {
  let items = Array.isArray(initialItems) ? structuredClone(initialItems) : [];
  const undoStack = [];
  const redoStack = [];

  function pushItem(item) {
    const copy = structuredClone(item);
    items.push(copy);
    undoStack.push({ type: 'add', item: copy });
    redoStack.length = 0;
  }

  function eraseNear(nx, ny, radius = 0.03) {
    const radiusSq = radius * radius;
    for (let i = items.length - 1; i >= 0; i--) {
      if (isItemHit(items[i], nx, ny, radiusSq)) {
        const [removed] = items.splice(i, 1);
        undoStack.push({ type: 'remove', index: i, item: removed });
        redoStack.length = 0;
        return removed;
      }
    }
    return null;
  }

  function clear() {
    if (items.length === 0) return false;
    const snapshot = structuredClone(items);
    items = [];
    undoStack.push({ type: 'clear', prevItems: snapshot });
    redoStack.length = 0;
    return true;
  }

  function undo() {
    const op = undoStack.pop();
    if (!op) return false;
    if (op.type === 'add') {
      items.pop();
    } else if (op.type === 'remove') {
      items.splice(Math.min(op.index, items.length), 0, structuredClone(op.item));
    } else if (op.type === 'clear') {
      items = structuredClone(op.prevItems);
    }
    redoStack.push(op);
    return true;
  }

  function redo() {
    const op = redoStack.pop();
    if (!op) return false;
    if (op.type === 'add') {
      items.push(structuredClone(op.item));
    } else if (op.type === 'remove') {
      items.splice(op.index, 1);
    } else if (op.type === 'clear') {
      items = [];
    }
    undoStack.push(op);
    return true;
  }

  return {
    pushItem,
    eraseNear,
    clear,
    undo,
    redo,
    getItems: () => structuredClone(items),
    setItems: (nextItems) => {
      items = Array.isArray(nextItems) ? structuredClone(nextItems) : [];
      undoStack.length = 0;
      redoStack.length = 0;
    },
    hasInk: () => items.length > 0,
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    serialize: () => JSON.stringify(items),
    isDirtyComparedTo: (baselineSerialized = '[]') => JSON.stringify(items) !== baselineSerialized
  };
}

/**
 * Render normalized red-pen vector items onto any 2D canvas context of size (width x height).
 */
export function renderRedPenItems(ctx, items = [], width, height) {
  if (!ctx || width <= 0 || height <= 0) return;
  const scaleRef = Math.min(width, height) / 480;

  items.forEach((item) => {
    if (!item) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (item.tool === 'stamp') {
      const cx = Number(item.x || 0) * width;
      const cy = Number(item.y || 0) * height;
      const r = Math.max(10, Number(item.size || 24) * scaleRef);
      ctx.strokeStyle = item.color || '#ef4444';
      ctx.lineWidth = Math.max(2.5, 3.5 * scaleRef);

      if (item.stamp === '✓') {
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.55, cy + r * 0.05);
        ctx.lineTo(cx - r * 0.12, cy + r * 0.5);
        ctx.lineTo(cx + r * 0.65, cy - r * 0.45);
        ctx.stroke();
      } else if (item.stamp === '✗') {
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.45, cy - r * 0.45);
        ctx.lineTo(cx + r * 0.45, cy + r * 0.45);
        ctx.moveTo(cx + r * 0.45, cy - r * 0.45);
        ctx.lineTo(cx - r * 0.45, cy + r * 0.45);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    const pts = Array.isArray(item.points) ? item.points : [];
    if (pts.length === 0) {
      ctx.restore();
      return;
    }
    const isHighlighter = item.tool === 'highlighter';
    const baseW = Number(item.width || 3);
    ctx.strokeStyle = item.color || '#ef4444';
    ctx.globalAlpha = isHighlighter ? 0.32 : 1;
    ctx.lineWidth = Math.max(1.5, (isHighlighter ? baseW * 4 : baseW) * Math.max(0.75, scaleRef));

    ctx.beginPath();
    ctx.moveTo(pts[0].x * width, pts[0].y * height);
    if (pts.length === 1) {
      ctx.lineTo(pts[0].x * width + 0.01, pts[0].y * height + 0.01);
    } else {
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x * width, pts[i].y * height);
      }
    }
    ctx.stroke();
    ctx.restore();
  });
}

export function filterCatalogExamsForRoom(catalog = [], classroom = 'ALL') {
  const targetRoom = String(classroom || 'ALL').trim() || 'ALL';
  if (targetRoom === 'ALL') {
    return [...catalog];
  }
  return catalog.filter((ex) => {
    const allowed = Array.isArray(ex?.allowedRooms) && ex.allowedRooms.length > 0 ? ex.allowedRooms : ['ALL'];
    return isRoomEligibleForExam(targetRoom, allowed);
  });
}

export function resolveExamSelectionForRoom(
  catalog = [],
  classroom = 'ALL',
  currentExamId = '',
  { autoPickSingle = false } = {}
) {
  const eligible = filterCatalogExamsForRoom(catalog, classroom);
  const cleanCurrent = String(currentExamId || '').trim();

  if (cleanCurrent && eligible.some((ex) => ex.id === cleanCurrent)) {
    return cleanCurrent;
  }
  if (String(classroom || 'ALL').trim() !== 'ALL' && eligible.length === 1 && (autoPickSingle || cleanCurrent !== '')) {
    return eligible[0].id;
  }
  return '';
}

/**
 * Build quick-pick rubric score buttons for a constructed question.
 * Uses `step` increments (default 0.5) and ALWAYS includes the exact `maxPoints`
 * as the final button when `maxPoints` is not a multiple of `step` (e.g. 0.75 -> [0, 0.5, 0.75]).
 */
export function buildRubricQuickValues(maxPoints, step = 0.5) {
  const safeMax = Math.max(0, Math.round((Number(maxPoints || 0) + 1e-9) * 100) / 100);
  const safeStep = Number(step) > 0 ? Number(step) : 0.5;
  const values = [];
  for (let k = 0; ; k++) {
    const val = Math.round((k * safeStep + 1e-9) * 100) / 100;
    if (val > safeMax + 1e-9) break;
    values.push(val);
    if (k > 200) break;
  }
  if (values.length === 0 || Math.abs(values[values.length - 1] - safeMax) > 1e-9) {
    values.push(safeMax);
  }
  return values;
}

/**
 * Parse, clamp to [0, maxPoints], and round a free-typed rubric score to at most 2 decimals.
 * Returns null if blank or not a finite number.
 */
export function normalizeRubricInputScore(rawValue, maxPoints) {
  if (rawValue === null || rawValue === undefined) return null;
  const str = String(rawValue).trim();
  if (str === '') return null;
  const parsed = Number(str);
  if (!Number.isFinite(parsed)) return null;
  const safeMax = Math.max(0, Math.round((Number(maxPoints || 0) + 1e-9) * 100) / 100);
  const clamped = Math.max(0, Math.min(safeMax, parsed));
  return Math.round((clamped + 1e-9) * 100) / 100;
}
