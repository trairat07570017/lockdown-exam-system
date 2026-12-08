/**
 * Core Exam Engine Module (Deep Module)
 * Manages authentication, single active session, lockdown state machine,
 * offline localStorage persistence, timer, answers, canvas strokes, and submission.
 */

const STORAGE_PREFIX = 'lockdown_exam_state_';

/**
 * Return the localStorage key prefix scoped to a teacher workspace alias.
 * Preserves the legacy prefix for 'default' to remain backward compatible.
 */
export function getExamStoragePrefix(tenantKey = 'default') {
  const clean = String(tenantKey || '').trim().toLowerCase();
  if (!clean || clean === 'default') {
    return STORAGE_PREFIX;
  }
  return `lockdown_exam_tenant_${clean}_state_`;
}

/**
 * Return the prefix for active-student pointer keys within the given teacher workspace.
 */
export function getActiveStudentKeyPrefix(tenantKey = 'default') {
  return `${getExamStoragePrefix(tenantKey)}active_student_`;
}

/**
 * Remove all saved exam session entries belonging only to the given teacher workspace.
 */
export function clearWorkspaceStorage(storage, tenantKey = 'default') {
  if (!storage || typeof storage.length !== 'number' || typeof storage.key !== 'function') return;
  const prefix = getExamStoragePrefix(tenantKey);
  const toDelete = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k.startsWith(prefix)) {
      toDelete.push(k);
    }
  }
  toDelete.forEach((k) => storage.removeItem(k));
}

export function createExamEngine({
  examId = 'default_exam',
  tenantKey = 'default',
  durationSeconds = 3000,
  masterPin = null,
  masterPinHash = null,
  storage,
  transport,
  nowProvider = () => new Date()
}) {
  if (!storage || !transport) {
    throw new Error('ExamEngine requires storage and transport adapters');
  }

  const scopedPrefix = getExamStoragePrefix(tenantKey);
  let state = createInitialState(examId, durationSeconds);

  function createInitialState(id, duration) {
    return {
      examId: id,
      sessionToken: null,
      phase: 'LOGIN', // LOGIN | AGREEMENT | ACTIVE | LOCKED | SUBMITTING | SUBMITTED
      student: { id: '', name: '', classroom: '' },
      examSet: null,
      remainingSeconds: duration,
      currentQIndex: 0,
      answers: {},
      strokeHistory: {},
      paperSections: {},
      incidentLogs: [],
      lastViolationReason: null,
      lastViolationTime: null,
      lastViolationQuestion: null,
      submissionReceipt: null,
      pendingRetry: false,
      lastSavedAt: null
    };
  }

  function storageKey(studentId) {
    return `${scopedPrefix}${examId}_${studentId}`;
  }

  function activeStudentKey() {
    return `${scopedPrefix}active_student_${examId}`;
  }

  function persist() {
    if (!state.student.id) return;
    state.lastSavedAt = nowProvider().getTime();
    storage.setItem(storageKey(state.student.id), JSON.stringify(state));
    storage.setItem(activeStudentKey(), state.student.id);
  }

  function restoreSession(studentIdOverride = null) {
    const targetId = studentIdOverride || storage.getItem(activeStudentKey());
    if (!targetId) return false;
    const raw = storage.getItem(storageKey(targetId));
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.examId === examId && parsed.phase !== 'LOGIN') {
        state = { ...createInitialState(examId, durationSeconds), ...parsed };
        if (parsed.masterPinHash) {
          masterPinHash = parsed.masterPinHash;
        }
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  async function login({ studentId, password, examPin, studentName, classroom }) {
    const cleanId = (studentId || '').trim();
    if (!cleanId) {
      return { ok: false, error: 'กรุณากรอกรหัสประจำตัวนักเรียน' };
    }
    const res = await transport.login({
      examId,
      studentId: cleanId,
      password: (password || '').trim(),
      examPin: (examPin || '').trim(),
      studentName: (studentName || '').trim(),
      classroom: (classroom || '').trim()
    });

    if (!res.ok) {
      return res;
    }

    if (res.masterPinHash) {
      masterPinHash = res.masterPinHash;
    }

    // Check if there is an existing saved local session for this student
    const existingRaw = storage.getItem(storageKey(cleanId));
    if (existingRaw) {
      try {
        const prev = JSON.parse(existingRaw);
        if (prev && prev.examId === examId && prev.phase !== 'SUBMITTED') {
          state = {
            ...createInitialState(examId, durationSeconds),
            ...prev,
            sessionToken: res.sessionToken,
            student: res.student,
            examSet: res.examSet || prev.examSet || null,
            masterPinHash: res.masterPinHash || prev.masterPinHash || null
          };
          if (state.phase === 'LOGIN') state.phase = 'AGREEMENT';
          persist();
          return { ok: true, restored: true, state: getState() };
        }
      } catch {
        // Ignore corrupted JSON and initialize fresh
      }
    }

    const initialDuration = (res.examSet && res.examSet.durationSeconds) ? Number(res.examSet.durationSeconds) : durationSeconds;
    state = createInitialState(examId, initialDuration);
    state.sessionToken = res.sessionToken;
    state.student = res.student;
    if (res.examSet) state.examSet = res.examSet;
    if (res.masterPinHash) state.masterPinHash = res.masterPinHash;
    state.phase = 'AGREEMENT';
    persist();
    return { ok: true, restored: false, state: getState() };
  }

  function startExam() {
    if (state.phase === 'AGREEMENT') {
      state.phase = 'ACTIVE';
      persist();
    }
  }

  function handleViolation(reason) {
    if (state.phase !== 'ACTIVE') return false;
    const timeStr = nowProvider().toLocaleTimeString('th-TH');
    state.phase = 'LOCKED';
    state.lastViolationReason = reason;
    state.lastViolationTime = timeStr;
    state.lastViolationQuestion = state.currentQIndex + 1;
    state.incidentLogs.push({
      time: timeStr,
      reason,
      question: state.currentQIndex + 1
    });
    persist();
    return true;
  }

  async function verifyPin(inputPin) {
    const clean = (inputPin || '').trim();
    if (!clean) return false;
    if (masterPinHash) {
      const hash = await sha256Hex(clean);
      return hash === masterPinHash;
    }
    if (masterPin) {
      return clean === masterPin;
    }
    return false;
  }

  async function unlockWithPin(inputPin) {
    if (state.phase !== 'LOCKED') return { ok: true };
    const valid = await verifyPin(inputPin);
    if (!valid) {
      return { ok: false, error: 'รหัสปลดล็อกหน้าจอ (Proctor PIN) ไม่ถูกต้อง' };
    }
    state.phase = 'ACTIVE';
    persist();
    return { ok: true };
  }

  function remoteUnlock() {
    if (state.phase !== 'LOCKED') return { ok: true, alreadyActive: true };
    state.phase = 'ACTIVE';
    persist();
    return { ok: true, remoteUnlocked: true };
  }

  function setCurrentQuestion(index) {
    if (index < 0) return;
    state.currentQIndex = index;
    persist();
  }

  function recordAnswer(qIndex, answerObj) {
    if (state.phase !== 'ACTIVE' && state.phase !== 'LOCKED') return;
    state.answers[qIndex] = answerObj;
    persist();
  }

  function recordStrokes(qIndex, strokes) {
    if (state.phase !== 'ACTIVE' && state.phase !== 'LOCKED') return;
    state.strokeHistory[qIndex] = strokes;
    persist();
  }

  function recordPaperSections(qIndex, sections) {
    if (state.phase !== 'ACTIVE' && state.phase !== 'LOCKED') return;
    const count = Math.max(1, Math.min(4, Math.floor(Number(sections) || 1)));
    state.paperSections[qIndex] = count;
    persist();
  }

  function tickTimer() {
    if (state.phase !== 'ACTIVE' && state.phase !== 'LOCKED') return false;
    if (state.remainingSeconds > 0) {
      state.remainingSeconds -= 1;
      // Persist every 5 seconds to reduce storage churn while keeping accuracy
      if (state.remainingSeconds % 5 === 0 || state.remainingSeconds === 0) {
        persist();
      }
    }
    return state.remainingSeconds <= 0;
  }

  async function submitExam(canvasImages = {}) {
    if (state.phase === 'SUBMITTED') {
      return { ok: true, receipt: state.submissionReceipt };
    }
    if (state.phase === 'SUBMITTING') {
      return { ok: false, inProgress: true, error: 'กำลังส่งข้อมูลข้อสอบ กรุณารอสักครู่' };
    }
    const prevPhase = state.phase;
    state.phase = 'SUBMITTING';

    const payload = {
      examId: state.examId,
      sessionToken: state.sessionToken,
      student: state.student,
      answers: state.answers,
      incidentLogs: state.incidentLogs,
      canvasImages
    };

    try {
      const res = await transport.submitExam(payload);
      if (res && res.ok) {
        state.phase = 'SUBMITTED';
        state.pendingRetry = false;
        state.submissionReceipt = res;
        persist();
        return res;
      }
      state.phase = prevPhase;
      persist();
      return res;
    } catch (err) {
      state.phase = prevPhase;
      state.pendingRetry = true;
      persist();
      return { ok: false, networkError: true, error: err.message };
    }
  }

  async function logout() {
    // ครูเป็นคนเดียวที่สามารถสั่งล็อกเอาต์ได้ ฝั่งนักเรียนไม่อนุญาตให้ออกจากระบบเอง
    return {
      ok: false,
      code: 'STUDENT_LOGOUT_FORBIDDEN',
      error: 'ไม่อนุญาตให้นักเรียนออกจากระบบด้วยตนเอง กรุณาติดต่อครูผู้คุมสอบ'
    };
  }

  function clearSavedSession() {
    if (state.student.id) {
      storage.removeItem(storageKey(state.student.id));
    }
    storage.removeItem(activeStudentKey());
    state = createInitialState(examId, durationSeconds);
  }

  function getState() {
    return structuredClone(state);
  }

  return {
    login,
    logout,
    restoreSession,
    startExam,
    handleViolation,
    unlockWithPin,
    remoteUnlock,
    setCurrentQuestion,
    recordAnswer,
    recordStrokes,
    recordPaperSections,
    tickTimer,
    submitExam,
    clearSavedSession,
    getState
  };
}

export async function sha256Hex(message) {
  const msgUint8 = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}
