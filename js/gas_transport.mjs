/**
 * Google Apps Script (GAS) Transport Adapter & Local Demo Store
 * Note: GAS Web Apps do not handle CORS preflight OPTIONS for application/json.
 * Always POST JSON stringified payload with Content-Type: text/plain;charset=utf-8.
 */

import { gradeExamSubmission } from './exam_scoring.mjs';
import {
  sanitizeAndShuffleExamForStudent,
  normalizeSubmissionToCanonical,
  formatIncidentQuestionLabel
} from './exam_shuffle.mjs';

const DEMO_SUBMISSIONS_KEY = 'lockdown_exam_demo_submissions_v1';
const DEMO_TOKENS_KEY = 'lockdown_exam_demo_tokens_v1';
const DEMO_SUBMITTED_EXAMS_KEY = 'lockdown_exam_demo_submitted_exams_v1';
const DEMO_LIVE_TELEMETRY_KEY = 'lockdown_exam_demo_live_telemetry_v1';
const DEMO_REMOTE_UNLOCK_KEY = 'lockdown_exam_demo_remote_unlock_v1';
const GAS_URL_CONFIG_KEY = 'lockdown_exam_gas_url';
const DEVICE_ID_STORAGE_KEY = 'lockdown_exam_device_id';

export function getOrCreateDeviceId(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (storage) {
    const existing = String(storage.getItem(DEVICE_ID_STORAGE_KEY) || '').trim();
    if (existing) return existing;
  }
  const generated = 'd_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  if (storage) {
    try {
      storage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    } catch {
      // Ignore storage quota issues
    }
  }
  return generated;
}

// เมื่อ Deploy Google Apps Script แล้ว นำ Web App URL มาวางตรงนี้เพื่อให้นักเรียนทุกคนเชื่อมต่ออัตโนมัติ
export const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbxQHYfDJKWx7xSohZwchdhOT8nnPVKcalmVDDVE-EhDsbJIjeOzqMJOmYXEXKZAOABB1Q/exec';

export const TEACHER_WORKSPACES = Object.freeze({
  default: Object.freeze({
    alias: 'default',
    label: 'ครูไตรรัตน์ จันทร์มาศ',
    gasUrl: DEFAULT_GAS_URL,
    projectId: '10d10ykckx6KQFt7cnsfo27vHfBWg2wnFbOAg0hCi4ct1sqVCDhKVr8zW'
  }),
  rru: Object.freeze({
    alias: 'rru',
    label: 'RRU Student Affairs',
    gasUrl: 'https://script.google.com/macros/s/AKfycbz1BS7eiRW4EUPdHwNsfnu54EgF3M6K9DBctoZ2a3eo5x4QlR2bEnFcygP3xTsesvfc/exec',
    projectId: '1GYbIMWv2iKv-12xTfps07r-p5_r-0aOhFZCaeiJSH03fiQ9YxJJidbP4'
  })
});

function readSearchString(explicitSearch) {
  if (typeof explicitSearch === 'string') return explicitSearch;
  if (typeof window !== 'undefined' && window.location && typeof window.location.search === 'string') {
    return window.location.search;
  }
  return '';
}

/**
 * Resolve the active teacher workspace from URL query (?t=<alias> or ?gas=<url>),
 * falling back to saved custom storage URL or the default teacher workspace.
 * Fail-closed when an unknown ?t=<alias> is supplied so students cannot silently hit another teacher's GAS.
 */
export function resolveTeacherWorkspace({
  search = undefined,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
} = {}) {
  const params = new URLSearchParams(readSearchString(search));
  const rawAlias = (params.get('t') || '').trim().toLowerCase();
  const fromGas = (params.get('gas') || '').trim();

  if (fromGas) {
    const matched = Object.values(TEACHER_WORKSPACES).find((ws) => ws.gasUrl === fromGas);
    return {
      alias: rawAlias || (matched ? matched.alias : 'custom'),
      label: matched ? matched.label : 'ระบบภายนอก (Custom GAS)',
      gasUrl: fromGas,
      isCustom: true,
      unknownAlias: false
    };
  }

  if (rawAlias) {
    const ws = Object.prototype.hasOwnProperty.call(TEACHER_WORKSPACES, rawAlias)
      ? TEACHER_WORKSPACES[rawAlias]
      : null;
    if (!ws) {
      return {
        alias: rawAlias,
        label: '',
        gasUrl: '',
        isCustom: false,
        unknownAlias: true
      };
    }
    return {
      alias: ws.alias,
      label: ws.label,
      gasUrl: ws.gasUrl,
      isCustom: false,
      unknownAlias: false
    };
  }

  if (storage) {
    const fromStorage = (storage.getItem(GAS_URL_CONFIG_KEY) || '').trim();
    if (fromStorage) {
      const matched = Object.values(TEACHER_WORKSPACES).find((ws) => ws.gasUrl === fromStorage);
      return {
        alias: matched ? matched.alias : 'default',
        label: matched ? matched.label : 'ระบบภายนอก (Custom GAS)',
        gasUrl: fromStorage,
        isCustom: !matched,
        unknownAlias: false
      };
    }
  }

  const def = TEACHER_WORKSPACES.default;
  return {
    alias: def.alias,
    label: def.label,
    gasUrl: def.gasUrl,
    isCustom: false,
    unknownAlias: false
  };
}

/**
 * Build an internal navigation or redirect URL while preserving active workspace query params (?t= or ?gas=).
 */
export function buildWorkspaceHref(basePath, currentSearch = undefined, extraParams = {}) {
  const srcParams = new URLSearchParams(readSearchString(currentSearch));
  const outParams = new URLSearchParams();
  const tVal = (srcParams.get('t') || '').trim();
  const gasVal = (srcParams.get('gas') || '').trim();
  if (tVal) outParams.set('t', tVal);
  if (gasVal) outParams.set('gas', gasVal);

  for (const [k, v] of Object.entries(extraParams || {})) {
    if (v === null || v === undefined || v === '') {
      outParams.delete(k);
    } else {
      outParams.set(k, String(v));
    }
  }
  const qs = outParams.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function getSavedGasUrl(storage = typeof localStorage !== 'undefined' ? localStorage : null, search = undefined) {
  return resolveTeacherWorkspace({ search, storage }).gasUrl;
}

export function saveGasUrl(url, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  storage.setItem(GAS_URL_CONFIG_KEY, (url || '').trim());
}

export function createGasTransport({
  gasUrl = '',
  examSets = {},
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  defaultExamPin = '1234',
  fetcher = typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null,
  beaconSender = (url, data) => (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function' ? navigator.sendBeacon(url, data) : false),
  timeoutMs = 25000
} = {}) {

  async function postToGas(bodyObj, { keepalive = false } = {}) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
    try {
      const fetchOpts = {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(bodyObj)
      };
      if (keepalive) fetchOpts.keepalive = true;
      if (controller) fetchOpts.signal = controller.signal;
      const res = await fetcher(gasUrl, fetchOpts);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from GAS`);
      }
      return await res.json();
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('การเชื่อมต่อเซิร์ฟเวอร์หมดเวลา (กรุณากดลองใหม่อีกครั้ง)');
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function loadDemoSubmissions() {
    if (!storage) return [];
    try {
      return JSON.parse(storage.getItem(DEMO_SUBMISSIONS_KEY) || '[]');
    } catch {
      return [];
    }
  }

  function saveDemoSubmissions(list) {
    if (!storage) return;
    storage.setItem(DEMO_SUBMISSIONS_KEY, JSON.stringify(list));
  }

  function loadDemoTokens() {
    if (!storage) return {};
    try {
      return JSON.parse(storage.getItem(DEMO_TOKENS_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveDemoTokens(tokens) {
    if (!storage) return;
    storage.setItem(DEMO_TOKENS_KEY, JSON.stringify(tokens));
  }

  function loadDemoLiveTelemetry() {
    if (!storage) return {};
    try {
      return JSON.parse(storage.getItem(DEMO_LIVE_TELEMETRY_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveDemoLiveTelemetry(map) {
    if (!storage) return;
    storage.setItem(DEMO_LIVE_TELEMETRY_KEY, JSON.stringify(map));
  }

  function loadDemoRemoteUnlocks() {
    if (!storage) return {};
    try {
      return JSON.parse(storage.getItem(DEMO_REMOTE_UNLOCK_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveDemoRemoteUnlocks(map) {
    if (!storage) return;
    storage.setItem(DEMO_REMOTE_UNLOCK_KEY, JSON.stringify(map));
  }

  function loadDemoSubmittedExams() {
    if (!storage) return {};
    try {
      return JSON.parse(storage.getItem(DEMO_SUBMITTED_EXAMS_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveDemoSubmittedExams(map) {
    if (!storage) return;
    storage.setItem(DEMO_SUBMITTED_EXAMS_KEY, JSON.stringify(map));
  }

  function parseDemoToken(rawTok) {
    const tok = String(rawTok || '').trim();
    if (!tok || tok === 'SUBMITTED' || tok === 'LOGGED_OUT') {
      return { isOnline: false, examId: '', deviceId: '', raw: '' };
    }
    const tokSep = tok.indexOf('|dev_');
    if (tokSep !== -1) {
      const rest = tok.slice(tokSep + 5);
      const nextSep = rest.indexOf('|');
      return {
        isOnline: true,
        examId: tok.slice(0, tokSep),
        deviceId: nextSep !== -1 ? rest.slice(0, nextSep) : rest,
        raw: tok
      };
    }
    const sep = tok.indexOf('|');
    if (sep !== -1) return { isOnline: true, examId: tok.slice(0, sep), deviceId: '', raw: tok };
    return { isOnline: true, examId: '', deviceId: '', raw: tok };
  }

  function parseAllowedRoomsList(roomsInput) {
    if (!roomsInput) return ['ALL'];
    const arr = Array.isArray(roomsInput)
      ? roomsInput.map((r) => String(r || '').trim()).filter(Boolean)
      : String(roomsInput).split(',').map((r) => r.trim()).filter(Boolean);
    if (arr.length === 0 || arr.some((r) => r.toUpperCase() === 'ALL' || r === 'ทุกห้อง')) return ['ALL'];
    return [...new Set(arr)];
  }

  function isDemoRoomAllowed(allowedRooms, studentRoom) {
    const list = parseAllowedRoomsList(allowedRooms);
    if (list.includes('ALL')) return true;
    return list.includes(String(studentRoom || '').trim());
  }

  const demoStudentRooms = { '40125': 'ม.4/1', '40126': 'ม.4/2' };

  return {
    isDemoMode() {
      return !gasUrl;
    },

    async lookupStudentExams(studentId) {
      const cleanId = String(studentId || '').trim();
      if (!cleanId) {
        return { ok: false, error: 'กรุณากรอกรหัสประจำตัวนักเรียน' };
      }
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'lookupStudentExams', studentId: cleanId });
      }
      const roomName = demoStudentRooms[cleanId] || 'ม.4/1';
      const submittedMap = loadDemoSubmittedExams();
      const submittedList = submittedMap[cleanId] || [];
      const exams = Object.values(examSets)
        .filter((ex) => ex.isOpen !== false && isDemoRoomAllowed(ex.allowedRooms, roomName))
        .map((ex) => ({
          id: ex.id,
          title: ex.title || ex.id,
          subject: ex.subject || '',
          durationSeconds: ex.durationSeconds || 3000,
          alreadySubmitted: submittedList.includes(ex.id)
        }));
      return {
        ok: true,
        studentId: cleanId,
        roomName,
        exams
      };
    },

    async login({ examId, studentId, password, examPin, studentName, classroom, deviceId = '' }) {
      const cleanDeviceId = String(deviceId || '').trim() || getOrCreateDeviceId(storage);
      if (gasUrl && fetcher) {
        return await postToGas({
          action: 'login',
          examId,
          studentId,
          password,
          examPin,
          studentName,
          classroom,
          deviceId: cleanDeviceId
        });
      }

      // Demo Mode Login
      if (examPin !== defaultExamPin) {
        return { ok: false, error: `รหัสเข้าสอบ (Exam PIN) ไม่ถูกต้อง (โหมดทดสอบใช้ ${defaultExamPin})` };
      }

      const resolvedRoom = (classroom || demoStudentRooms[studentId] || 'ม.4/1').replace(/\s*เลขที่.*$/i, '').trim();
      const targetExamObj = examSets[examId] || null;
      if (targetExamObj && !isDemoRoomAllowed(targetExamObj.allowedRooms, resolvedRoom)) {
        return {
          ok: false,
          error: `ชุดข้อสอบ ${examId} ไม่ได้เปิดให้ห้อง ${resolvedRoom} เข้าสอบ`
        };
      }

      const submittedMap = loadDemoSubmittedExams();
      const submittedList = submittedMap[studentId] || [];
      if (submittedList.includes(examId)) {
        return {
          ok: false,
          error: `นักเรียนรหัสนี้ได้ส่งข้อสอบชุด ${examId} เรียบร้อยแล้ว ไม่อนุญาตให้เข้าสอบซ้ำ`
        };
      }

      const tokens = loadDemoTokens();
      const activeInfo = parseDemoToken(tokens[studentId]);
      const sameExam = !activeInfo.examId || activeInfo.examId === examId;
      const sameDevice = Boolean(cleanDeviceId && activeInfo.deviceId && activeInfo.deviceId === cleanDeviceId && sameExam);
      if (activeInfo.isOnline && !sameDevice) {
        return {
          ok: false,
          code: 'SESSION_ACTIVE_ON_ANOTHER_DEVICE',
          error: 'รหัสประจำตัวนี้กำลังเข้าสอบอยู่ในอุปกรณ์อื่นแล้ว ไม่อนุญาตให้ล็อกอินซ้อน'
        };
      }

      const token = `${examId}|dev_${cleanDeviceId}|demo_${studentId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      tokens[studentId] = token;
      saveDemoTokens(tokens);

      const examObj = examSets[examId] || Object.values(examSets)[0] || null;
      const sanitizedExam = examObj ? sanitizeAndShuffleExamForStudent(examObj, studentId) : null;

      return {
        ok: true,
        sessionToken: token,
        student: {
          id: studentId,
          name: studentName || `นักเรียน ${studentId}`,
          classroom: classroom || 'ม.4/1'
        },
        examSet: sanitizedExam
      };
    },

    async getExamCatalog({ teacherPin = '', includeExamSets = false } = {}) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'getExamCatalog', teacherPin, includeExamSets });
      }
      const exams = Object.values(examSets).map((ex) => ({
        id: ex.id,
        title: ex.title || ex.id,
        subject: ex.subject || '',
        durationSeconds: ex.durationSeconds || 3000,
        durationMinutes: Math.round((ex.durationSeconds || 3000) / 60),
        isOpen: ex.isOpen !== false,
        allowedRooms: parseAllowedRoomsList(ex.allowedRooms),
        shuffleQuestions: Boolean(ex.shuffleQuestions),
        shuffleChoices: Boolean(ex.shuffleChoices),
        examPin: teacherPin ? defaultExamPin : undefined,
        proctorPin: teacherPin ? '' : undefined,
        hasDriveFile: true
      }));
      const out = { ok: true, exams };
      if (teacherPin) {
        out.availableRooms = ['ม.4/1', 'ม.4/2'];
        if (includeExamSets) out.examSets = { ...examSets };
      }
      return out;
    },

    async saveExamSet({
      teacherPin = '',
      examId,
      examPin = '',
      proctorPin = '',
      isOpen = true,
      allowedRooms = ['ALL'],
      title = '',
      subject = '',
      durationMinutes = 50,
      examJson = null
    }) {
      if (gasUrl && fetcher) {
        return await postToGas({
          action: 'saveExamSet',
          teacherPin,
          examId,
          examPin,
          proctorPin,
          isOpen,
          allowedRooms,
          title,
          subject,
          durationMinutes,
          examJson
        });
      }
      const normalizedRooms = parseAllowedRoomsList(allowedRooms);
      if (examJson) {
        const parsed = typeof examJson === 'string' ? JSON.parse(examJson) : structuredClone(examJson);
        parsed.id = examId;
        if (title) parsed.title = title;
        if (subject) parsed.subject = subject;
        if (durationMinutes > 0) parsed.durationSeconds = durationMinutes * 60;
        parsed.isOpen = isOpen;
        parsed.allowedRooms = normalizedRooms;
        examSets[examId] = parsed;
      } else if (examSets[examId]) {
        examSets[examId].isOpen = isOpen;
        examSets[examId].allowedRooms = normalizedRooms;
        if (title) examSets[examId].title = title;
        if (subject) examSets[examId].subject = subject;
        if (durationMinutes > 0) examSets[examId].durationSeconds = durationMinutes * 60;
      }
      return { ok: true, examId, message: `บันทึกชุดข้อสอบ ${examId} ในโหมดทดสอบเรียบร้อยแล้ว` };
    },

    async submitExam(payload) {
      if (gasUrl && fetcher) {
        // Server grades MCQ from Drive JSON; client does NOT send mcqScore and receives NO scores back
        return await postToGas({
          action: 'submitExam',
          ...payload
        });
      }

      const examSet = examSets[payload.examId];
      const normalized = examSet
        ? normalizeSubmissionToCanonical(examSet, payload.student && payload.student.id, payload)
        : {
            answers: payload.answers || {},
            canvasImages: payload.canvasImages || {},
            incidentLogs: payload.incidentLogs || []
          };
      const grading = examSet ? gradeExamSubmission(examSet, normalized.answers, {}) : {
        mcqScore: 0, mcqMax: 0, constructedScore: 0, constructedMax: 0, totalScore: 0, totalMax: 0, gradingStatus: 'PENDING_RUBRIC'
      };

      // Demo Mode Single Active Session enforcement
      const tokens = loadDemoTokens();
      if (tokens[payload.student.id] && tokens[payload.student.id] !== payload.sessionToken) {
        return {
          ok: false,
          code: 'SESSION_INVALIDATED',
          error: 'ตรวจพบการล็อกอินซ้ำจากอุปกรณ์อื่น เซสชันนี้ถูกยกเลิกแล้ว'
        };
      }

      const list = loadDemoSubmissions();
      const existingSub = list.find((s) => s.student && s.student.id === payload.student.id && s.examId === payload.examId);
      if (existingSub) {
        return {
          ok: true,
          demoMode: true,
          duplicatePrevented: true,
          submissionId: existingSub.submissionId,
          message: 'ระบบได้รับข้อสอบชุดนี้เรียบร้อยแล้ว (ป้องกันการส่งซ้ำ)'
        };
      }
      const record = {
        submissionId: `sub_${Date.now()}`,
        submittedAt: new Date().toISOString(),
        examId: payload.examId,
        student: payload.student,
        answers: normalized.answers,
        incidentLogs: normalized.incidentLogs,
        canvasImages: normalized.canvasImages,
        annotatedImages: {},
        redPenStrokes: {},
        rubricScores: {},
        teacherComment: '',
        mcqScore: grading.mcqScore,
        mcqMax: grading.mcqMax,
        constructedScore: 0,
        constructedMax: grading.constructedMax,
        totalScore: grading.totalScore,
        totalMax: grading.totalMax,
        gradingStatus: grading.gradingStatus
      };
      list.unshift(record);
      saveDemoSubmissions(list);
      delete tokens[payload.student.id];
      saveDemoTokens(tokens);
      const submittedMap = loadDemoSubmittedExams();
      const prevSubmitted = submittedMap[payload.student.id] || [];
      if (payload.examId && !prevSubmitted.includes(payload.examId)) {
        submittedMap[payload.student.id] = [...prevSubmitted, payload.examId];
      }
      saveDemoSubmittedExams(submittedMap);

      return {
        ok: true,
        demoMode: true,
        submissionId: record.submissionId,
        message: 'ส่งข้อสอบเรียบร้อยแล้ว (โหมดทดสอบ Local)'
      };
    },

    async verifyTeacherPin(pin) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'verifyTeacherPin', pin });
      }
      return { ok: true, message: 'Demo mode verified' };
    },

    async studentLogout({ studentId, sessionToken }) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'studentLogout', studentId, sessionToken });
      }
      return {
        ok: false,
        code: 'STUDENT_LOGOUT_FORBIDDEN',
        error: 'ไม่อนุญาตให้นักเรียนออกจากระบบด้วยตนเอง กรุณาติดต่อครูผู้คุมสอบ'
      };
    },

    async checkSession({
      studentId,
      sessionToken,
      phase = '',
      examId = '',
      answeredCount = 0,
      totalQuestions = 0,
      remainingSeconds = null,
      incidentCount = 0,
      lastViolationReason = '',
      lastViolationTime = '',
      lastViolationQuestion = null,
      clientSeq = 0,
      urgent = false
    }) {
      if (gasUrl && fetcher) {
        const payload = {
          action: 'checkSession',
          studentId,
          sessionToken,
          phase,
          examId,
          answeredCount,
          totalQuestions,
          remainingSeconds,
          incidentCount,
          lastViolationReason,
          lastViolationTime,
          lastViolationQuestion: lastViolationQuestion ? Number(lastViolationQuestion) : null,
          clientSeq: Number(clientSeq || 0)
        };
        if (urgent && typeof beaconSender === 'function') {
          try {
            beaconSender(gasUrl, JSON.stringify(payload));
          } catch {
            // Ignore sendBeacon failure and fall through to keepalive fetch
          }
        }
        return await postToGas(payload, { keepalive: Boolean(urgent) });
      }
      const tokens = loadDemoTokens();
      if (phase === 'SUBMITTED') {
        const submittedMap = loadDemoSubmittedExams();
        const submittedList = submittedMap[studentId] || [];
        if (examId && !submittedList.includes(examId) && !tokens[studentId]) {
          return { ok: false, code: 'FORCE_LOGOUT', error: 'ครูผู้คุมสอบได้ล้างเซสชันเพื่อให้เข้าสอบใหม่แล้ว' };
        }
        return { ok: true, active: false, submitted: true };
      }
      if (!tokens[studentId] || tokens[studentId] !== sessionToken) {
        return { ok: false, code: 'FORCE_LOGOUT', error: 'เซสชันสิ้นสุดลงแล้ว' };
      }
      const unlocks = loadDemoRemoteUnlocks();
      let remoteUnlock = false;
      let effectivePhase = phase || 'ACTIVE';
      let nextIncidents = Number(incidentCount || 0);
      let nextReason = String(lastViolationReason || '');
      let nextTime = String(lastViolationTime || '');
      let nextQLabel = '';
      if (nextReason && lastViolationQuestion) {
        const targetExam = examSets[examId] || null;
        nextQLabel = targetExam
          ? formatIncidentQuestionLabel(targetExam, studentId, lastViolationQuestion)
          : `ข้อ ${Number(lastViolationQuestion)}`;
      }
      let nextSeq = Number(clientSeq || 0);
      if (unlocks[studentId] && (!unlocks[studentId].sessionToken || unlocks[studentId].sessionToken === sessionToken)) {
        delete unlocks[studentId];
        saveDemoRemoteUnlocks(unlocks);
        remoteUnlock = true;
        if (effectivePhase === 'LOCKED') effectivePhase = 'ACTIVE';
      }
      const telemetryMap = loadDemoLiveTelemetry();
      const prevTel = telemetryMap[studentId] && (!telemetryMap[studentId].sessionToken || telemetryMap[studentId].sessionToken === sessionToken)
        ? telemetryMap[studentId]
        : null;
      const prevSeq = prevTel ? Number(prevTel.clientSeq || 0) : 0;
      const prevInc = prevTel ? Number(prevTel.incidentCount || 0) : 0;
      const isOlderSeq = Boolean(!remoteUnlock && prevTel && nextSeq > 0 && prevSeq > 0 && nextSeq < prevSeq);
      const isStaleActiveDowngrade = Boolean(
        !remoteUnlock && prevTel && prevTel.phase === 'LOCKED' && effectivePhase === 'ACTIVE' &&
        (nextIncidents < prevInc || (nextSeq === 0 && prevSeq > 0))
      );
      if (isOlderSeq || isStaleActiveDowngrade) {
        effectivePhase = prevTel.phase || effectivePhase;
        nextIncidents = Math.max(nextIncidents, prevInc);
        if (!nextReason && prevTel.lastViolationReason) nextReason = prevTel.lastViolationReason;
        if (!nextTime && prevTel.lastViolationTime) nextTime = prevTel.lastViolationTime;
        if (!nextQLabel && prevTel.lastViolationQuestionLabel) nextQLabel = prevTel.lastViolationQuestionLabel;
        nextSeq = Math.max(nextSeq, prevSeq);
      } else if (prevTel && nextIncidents < prevInc) {
        nextIncidents = prevInc;
        if (!nextQLabel && prevTel.lastViolationQuestionLabel) nextQLabel = prevTel.lastViolationQuestionLabel;
      }
      telemetryMap[studentId] = {
        sessionToken,
        examId,
        phase: effectivePhase,
        answeredCount: Number(answeredCount || 0),
        totalQuestions: Number(totalQuestions || 0),
        remainingSeconds: remainingSeconds !== null && remainingSeconds !== undefined ? Number(remainingSeconds) : null,
        incidentCount: nextIncidents,
        lastViolationReason: nextReason,
        lastViolationTime: nextTime,
        lastViolationQuestionLabel: nextQLabel,
        clientSeq: nextSeq,
        updatedAt: Date.now()
      };
      saveDemoLiveTelemetry(telemetryMap);
      return { ok: true, active: true, remoteUnlock };
    },

    async remoteUnlockStudent({ studentId, teacherPin = '' }) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'remoteUnlockStudent', studentId, teacherPin });
      }
      const tokens = loadDemoTokens();
      if (!tokens[studentId]) {
        return { ok: false, error: `นักเรียนรหัส ${studentId} ไม่ได้อยู่ในสถานะกำลังสอบ` };
      }
      const unlocks = loadDemoRemoteUnlocks();
      unlocks[studentId] = { sessionToken: tokens[studentId], unlockedAt: Date.now() };
      saveDemoRemoteUnlocks(unlocks);
      const telemetryMap = loadDemoLiveTelemetry();
      if (telemetryMap[studentId]) {
        telemetryMap[studentId].phase = 'ACTIVE';
        telemetryMap[studentId].unlockPending = true;
        telemetryMap[studentId].updatedAt = Date.now();
        saveDemoLiveTelemetry(telemetryMap);
      }
      return { ok: true, message: `ส่งคำสั่งปลดล็อกหน้าจอสอบทางไกลให้นักเรียนรหัส ${studentId} แล้ว` };
    },

    async forceLogoutStudent({ studentId, teacherPin = '' }) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'forceLogoutStudent', studentId, teacherPin });
      }
      const tokens = loadDemoTokens();
      delete tokens[studentId];
      saveDemoTokens(tokens);
      return { ok: true, message: `สั่งให้ออกจากระบบนักเรียนรหัส ${studentId} สำเร็จ` };
    },

    async forceLogoutAll({ teacherPin = '', classroomFilter = 'ALL', examId = 'ALL' } = {}) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'forceLogoutAll', teacherPin, classroomFilter, examId });
      }
      const tokens = loadDemoTokens();
      const demoRooms = { '40125': 'ม.4/1', '40126': 'ม.4/2' };
      let affected = 0;
      for (const id of Object.keys(tokens)) {
        if (classroomFilter && classroomFilter !== 'ALL' && demoRooms[id] && demoRooms[id] !== classroomFilter) continue;
        const activeInfo = parseDemoToken(tokens[id]);
        if (activeInfo.isOnline && (examId === 'ALL' || !activeInfo.examId || activeInfo.examId === examId)) {
          delete tokens[id];
          affected++;
        }
      }
      saveDemoTokens(tokens);
      return { ok: true, affectedCount: affected, message: `สั่งล็อกเอาต์นักเรียนที่กำลังสอบเรียบร้อยแล้ว (${affected} คน)` };
    },

    async resetAllSessions({ teacherPin = '', classroomFilter = 'ALL', examId = 'ALL' } = {}) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'resetAllSessions', teacherPin, classroomFilter, examId });
      }
      const tokens = loadDemoTokens();
      const submittedMap = loadDemoSubmittedExams();
      const demoRooms = { '40125': 'ม.4/1', '40126': 'ม.4/2' };
      const allIds = new Set([...Object.keys(tokens), ...Object.keys(submittedMap)]);
      let affected = 0;
      for (const id of allIds) {
        if (classroomFilter && classroomFilter !== 'ALL' && demoRooms[id] && demoRooms[id] !== classroomFilter) continue;
        let changed = false;
        const activeInfo = parseDemoToken(tokens[id]);
        if (examId === 'ALL') {
          if (tokens[id] || (submittedMap[id] && submittedMap[id].length > 0)) {
            delete tokens[id];
            delete submittedMap[id];
            changed = true;
          }
        } else {
          if (activeInfo.isOnline && (!activeInfo.examId || activeInfo.examId === examId)) {
            delete tokens[id];
            changed = true;
          }
          if (submittedMap[id] && submittedMap[id].includes(examId)) {
            submittedMap[id] = submittedMap[id].filter((x) => x !== examId);
            if (submittedMap[id].length === 0) delete submittedMap[id];
            changed = true;
          }
        }
        if (changed) affected++;
      }
      saveDemoTokens(tokens);
      saveDemoSubmittedExams(submittedMap);
      return { ok: true, affectedCount: affected, message: `ล้างเซสชันทั้งหมดเรียบร้อยแล้ว (${affected} คน)` };
    },

    async getRosterStatus(teacherPin = '', examId = 'ALL', { scopeByExamRooms = true } = {}) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'getRosterStatus', teacherPin, examId, scopeByExamRooms });
      }
      const tokens = loadDemoTokens();
      const submittedMap = loadDemoSubmittedExams();
      const telemetryMap = loadDemoLiveTelemetry();
      const demoSubmissions = loadDemoSubmissions();
      const mapDemo = (id, name, classroom, roomName) => {
        const activeInfo = parseDemoToken(tokens[id]);
        const submittedExams = submittedMap[id] || [];
        const live = activeInfo.isOnline ? (telemetryMap[id] || null) : null;
        let submittedIncident = null;
        if (!activeInfo.isOnline && submittedExams.length > 0) {
          const checkExams = examId !== 'ALL'
            ? (submittedExams.includes(examId) ? [examId] : [])
            : submittedExams;
          demoSubmissions.forEach((sub) => {
            if (!sub?.student || sub.student.id !== id) return;
            if (!checkExams.includes(sub.examId)) return;
            const incCount = Array.isArray(sub.incidentLogs) ? sub.incidentLogs.length : 0;
            if (incCount > 0 && (!submittedIncident || incCount > submittedIncident.incidentCount)) {
              const lastLog = sub.incidentLogs[incCount - 1] || {};
              const qPrefix = lastLog.questionLabel || (lastLog.question ? `ข้อ ${lastLog.question}` : '');
              submittedIncident = {
                examId: sub.examId,
                incidentCount: incCount,
                incidentText: lastLog.reason
                  ? `[${lastLog.time || '-'}] ${qPrefix ? `${qPrefix}: ` : ''}${lastLog.reason}`
                  : ''
              };
            }
          });
        }
        let status = 'ยังไม่เข้าสอบ';
        let isOnline = false;
        if (examId === 'ALL') {
          if (activeInfo.isOnline) {
            status = (live && live.phase === 'LOCKED')
              ? `ถูกล็อกหน้าจอ (${live.examId || activeInfo.examId || 'สอบ'})`
              : (activeInfo.examId ? `กำลังสอบ (${activeInfo.examId})` : 'กำลังสอบอยู่');
            isOnline = true;
          } else if (submittedExams.length > 0) {
            status = `ส่งแล้ว (${submittedExams.join(', ')})`;
          }
        } else {
          if (activeInfo.isOnline && (!activeInfo.examId || activeInfo.examId === examId)) {
            status = (live && live.phase === 'LOCKED') ? 'ถูกล็อกหน้าจอ' : 'กำลังสอบอยู่';
            isOnline = true;
          } else if (activeInfo.isOnline && activeInfo.examId !== examId) {
            status = `กำลังสอบชุดอื่น (${activeInfo.examId})`;
            isOnline = true;
          } else if (submittedExams.includes(examId)) {
            status = 'ส่งข้อสอบแล้ว';
          }
        }
        return { studentId: id, name, classroom, roomName, activeExamId: activeInfo.examId, submittedExams, status, isOnline, live, submittedIncident };
      };
      return {
        ok: true,
        students: [
          mapDemo('40125', 'สมชาย รักเรียน', 'ม.4/1 เลขที่ 1', 'ม.4/1'),
          mapDemo('40126', 'มานี มีนา', 'ม.4/2 เลขที่ 2', 'ม.4/2')
        ]
      };
    },

    async resetStudentSession(studentId, teacherPin = '', examId = 'ALL') {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'resetStudentSession', studentId, teacherPin, examId });
      }
      const tokens = loadDemoTokens();
      const submittedMap = loadDemoSubmittedExams();
      if (examId === 'ALL') {
        delete tokens[studentId];
        delete submittedMap[studentId];
      } else {
        const activeInfo = parseDemoToken(tokens[studentId]);
        if (activeInfo.isOnline && (!activeInfo.examId || activeInfo.examId === examId)) {
          delete tokens[studentId];
        }
        if (submittedMap[studentId]) {
          submittedMap[studentId] = submittedMap[studentId].filter((x) => x !== examId);
          if (submittedMap[studentId].length === 0) delete submittedMap[studentId];
        }
      }
      saveDemoTokens(tokens);
      saveDemoSubmittedExams(submittedMap);
      return { ok: true, message: 'รีเซ็ตเซสชันในโหมดทดสอบเรียบร้อยแล้ว' };
    },

    async getSubmissions(examId = null, teacherPin = '') {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'getSubmissions', examId, teacherPin });
      }
      const all = loadDemoSubmissions();
      return {
        ok: true,
        demoMode: true,
        submissions: examId ? all.filter((s) => s.examId === examId) : all
      };
    },

    async getSubmissionImages({ submissionId, questionIndices = null, teacherPin = '' } = {}) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'getSubmissionImages', submissionId, questionIndices, teacherPin });
      }
      const all = loadDemoSubmissions();
      const sub = all.find((s) => s.submissionId === submissionId);
      if (!sub) {
        return { ok: false, error: 'ไม่พบรายการส่งข้อสอบ' };
      }
      const allImgs = sub.canvasImages || {};
      const filtered = {};
      const filterSet = Array.isArray(questionIndices) ? new Set(questionIndices.map(String)) : null;
      for (const k of Object.keys(allImgs)) {
        if (!filterSet || filterSet.has(String(k))) {
          filtered[k] = allImgs[k];
        }
      }
      return { ok: true, demoMode: true, submissionId, canvasImages: filtered };
    },

    async saveGrade({ submissionId, rubricScores, teacherComment, annotatedImages, redPenStrokes, examId, teacherPin = '' }) {
      if (gasUrl && fetcher) {
        return await postToGas({
          action: 'saveGrade',
          submissionId,
          examId,
          rubricScores,
          teacherComment,
          annotatedImages,
          redPenStrokes,
          teacherPin
        });
      }

      const list = loadDemoSubmissions();
      const idx = list.findIndex((s) => s.submissionId === submissionId);
      if (idx === -1) {
        return { ok: false, error: 'ไม่พบข้อมูลการส่งข้อสอบ' };
      }

      const sub = list[idx];
      const examSet = examSets[sub.examId];
      const updatedGrade = examSet
        ? gradeExamSubmission(examSet, sub.answers, rubricScores)
        : { mcqScore: sub.mcqScore, constructedScore: 0, totalScore: sub.mcqScore, gradingStatus: 'GRADED' };

      sub.rubricScores = rubricScores;
      sub.teacherComment = teacherComment || '';
      if (annotatedImages && typeof annotatedImages === 'object') {
        const nextAnnotated = { ...(sub.annotatedImages || {}) };
        for (const k of Object.keys(annotatedImages)) {
          if (annotatedImages[k] === null) delete nextAnnotated[k];
          else nextAnnotated[k] = annotatedImages[k];
        }
        sub.annotatedImages = nextAnnotated;
      }
      if (redPenStrokes !== undefined) {
        sub.redPenStrokes = redPenStrokes;
      }
      sub.constructedScore = updatedGrade.constructedScore;
      sub.totalScore = updatedGrade.totalScore;
      sub.gradingStatus = 'GRADED';
      sub.gradedAt = new Date().toISOString();

      list[idx] = sub;
      saveDemoSubmissions(list);

      return { ok: true, demoMode: true, submission: sub };
    }
  };
}
