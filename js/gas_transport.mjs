/**
 * Google Apps Script (GAS) Transport Adapter & Local Demo Store
 * Note: GAS Web Apps do not handle CORS preflight OPTIONS for application/json.
 * Always POST JSON stringified payload with Content-Type: text/plain;charset=utf-8.
 */

import { gradeExamSubmission } from './exam_scoring.mjs';

const DEMO_SUBMISSIONS_KEY = 'lockdown_exam_demo_submissions_v1';
const DEMO_TOKENS_KEY = 'lockdown_exam_demo_tokens_v1';
const GAS_URL_CONFIG_KEY = 'lockdown_exam_gas_url';

// เมื่อ Deploy Google Apps Script แล้ว นำ Web App URL มาวางตรงนี้เพื่อให้นักเรียนทุกคนเชื่อมต่ออัตโนมัติ
export const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbxQHYfDJKWx7xSohZwchdhOT8nnPVKcalmVDDVE-EhDsbJIjeOzqMJOmYXEXKZAOABB1Q/exec';

export function getSavedGasUrl(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (typeof window !== 'undefined' && window.location && window.location.search) {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = (params.get('gas') || '').trim();
    if (fromQuery) return fromQuery;
  }
  if (storage) {
    const fromStorage = (storage.getItem(GAS_URL_CONFIG_KEY) || '').trim();
    if (fromStorage) return fromStorage;
  }
  return DEFAULT_GAS_URL;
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
  fetcher = typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null
} = {}) {

  async function postToGas(bodyObj) {
    const res = await fetcher(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(bodyObj)
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from GAS`);
    }
    return await res.json();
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

  return {
    isDemoMode() {
      return !gasUrl;
    },

    async login({ examId, studentId, password, examPin, studentName, classroom }) {
      if (gasUrl && fetcher) {
        return await postToGas({
          action: 'login',
          examId,
          studentId,
          password,
          examPin,
          studentName,
          classroom
        });
      }

      // Demo Mode Login
      if (examPin !== defaultExamPin) {
        return { ok: false, error: `รหัสเข้าสอบ (Exam PIN) ไม่ถูกต้อง (โหมดทดสอบใช้ ${defaultExamPin})` };
      }

      const token = `demo_${studentId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const tokens = loadDemoTokens();
      tokens[studentId] = token;
      saveDemoTokens(tokens);

      return {
        ok: true,
        sessionToken: token,
        student: {
          id: studentId,
          name: studentName || `นักเรียน ${studentId}`,
          classroom: classroom || 'ม.4/1'
        }
      };
    },

    async submitExam(payload) {
      const examSet = examSets[payload.examId];
      const grading = examSet ? gradeExamSubmission(examSet, payload.answers, {}) : {
        mcqScore: 0, mcqMax: 0, constructedScore: 0, constructedMax: 0, totalScore: 0, totalMax: 0, gradingStatus: 'PENDING_RUBRIC'
      };

      if (gasUrl && fetcher) {
        return await postToGas({
          action: 'submitExam',
          ...payload,
          mcqScore: grading.mcqScore,
          mcqMax: grading.mcqMax
        });
      }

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
      const record = {
        submissionId: `sub_${Date.now()}`,
        submittedAt: new Date().toISOString(),
        examId: payload.examId,
        student: payload.student,
        answers: payload.answers,
        incidentLogs: payload.incidentLogs || [],
        canvasImages: payload.canvasImages || {},
        annotatedImages: {},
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
      tokens[payload.student.id] = 'SUBMITTED';
      saveDemoTokens(tokens);

      return {
        ok: true,
        demoMode: true,
        submissionId: record.submissionId,
        grading,
        message: 'บันทึกข้อมูลในโหมดทดสอบ (Local) เรียบร้อยแล้ว สามารถเปิดหน้า teacher.html เพื่อตรวจด้วยปากกาแดงได้ทันที'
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

    async checkSession({ studentId, sessionToken }) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'checkSession', studentId, sessionToken });
      }
      const tokens = loadDemoTokens();
      if (!tokens[studentId] || tokens[studentId] !== sessionToken) {
        return { ok: false, code: 'FORCE_LOGOUT', error: 'เซสชันสิ้นสุดลงแล้ว' };
      }
      return { ok: true, active: true };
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

    async forceLogoutAll({ teacherPin = '', classroomFilter = 'ALL' } = {}) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'forceLogoutAll', teacherPin, classroomFilter });
      }
      const tokens = loadDemoTokens();
      const demoRooms = { '40125': 'ม.4/1', '40126': 'ม.4/2' };
      let affected = 0;
      for (const id of Object.keys(tokens)) {
        if (classroomFilter && classroomFilter !== 'ALL' && demoRooms[id] && demoRooms[id] !== classroomFilter) continue;
        if (tokens[id] && tokens[id] !== 'SUBMITTED') {
          delete tokens[id];
          affected++;
        }
      }
      saveDemoTokens(tokens);
      return { ok: true, affectedCount: affected, message: `สั่งล็อกเอาต์นักเรียนที่กำลังสอบเรียบร้อยแล้ว (${affected} คน)` };
    },

    async resetAllSessions({ teacherPin = '', classroomFilter = 'ALL' } = {}) {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'resetAllSessions', teacherPin, classroomFilter });
      }
      const tokens = loadDemoTokens();
      const demoRooms = { '40125': 'ม.4/1', '40126': 'ม.4/2' };
      let affected = 0;
      for (const id of Object.keys(tokens)) {
        if (classroomFilter && classroomFilter !== 'ALL' && demoRooms[id] && demoRooms[id] !== classroomFilter) continue;
        delete tokens[id];
        affected++;
      }
      saveDemoTokens(tokens);
      return { ok: true, affectedCount: affected, message: `ล้างเซสชันทั้งหมดเรียบร้อยแล้ว (${affected} คน)` };
    },

    async getRosterStatus(teacherPin = '') {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'getRosterStatus', teacherPin });
      }
      const tokens = loadDemoTokens();
      const mapDemo = (id, name, classroom, roomName) => {
        const tok = tokens[id];
        let status = 'ยังไม่เข้าสอบ';
        let isOnline = false;
        if (tok === 'SUBMITTED') {
          status = 'ส่งข้อสอบแล้ว';
        } else if (tok) {
          status = 'กำลังสอบอยู่';
          isOnline = true;
        }
        return { studentId: id, name, classroom, roomName, status, isOnline };
      };
      return {
        ok: true,
        students: [
          mapDemo('40125', 'สมชาย รักเรียน', 'ม.4/1 เลขที่ 1', 'ม.4/1'),
          mapDemo('40126', 'มานี มีนา', 'ม.4/2 เลขที่ 2', 'ม.4/2')
        ]
      };
    },

    async resetStudentSession(studentId, teacherPin = '') {
      if (gasUrl && fetcher) {
        return await postToGas({ action: 'resetStudentSession', studentId, teacherPin });
      }
      const tokens = loadDemoTokens();
      delete tokens[studentId];
      saveDemoTokens(tokens);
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

    async saveGrade({ submissionId, rubricScores, teacherComment, annotatedImages, examId, teacherPin = '' }) {
      if (gasUrl && fetcher) {
        return await postToGas({
          action: 'saveGrade',
          submissionId,
          examId,
          rubricScores,
          teacherComment,
          annotatedImages,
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
      sub.annotatedImages = { ...(sub.annotatedImages || {}), ...(annotatedImages || {}) };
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
