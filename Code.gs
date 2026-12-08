/**
 * Google Apps Script (GAS) Backend v2.0 สำหรับระบบสอบออนไลน์แบบล็อกดาวน์
 * รองรับ:
 * 1. Login + Single Active Session (ป้องกันล็อกอินซ้อน 2 เครื่อง)
 * 2. บันทึกคำตอบ + ตรวจปรนัย + อัปโหลดภาพลายมือวิธีทำลง Google Drive
 * 3. ดึงข้อมูลและภาพลายมือแบบ Base64 ให้หน้า Teacher Grading (แก้ปัญหา CORS Canvas Tainting)
 * 4. บันทึกคะแนนรูบริกและภาพตรวจปากกาแดงของครูกลับเข้า Sheet & Drive
 */

const FOLDER_NAME = "ระบบสอบออนไลน์_ลายมือวิธีทำ";
const EXAM_BANK_FOLDER_NAME = "คลังข้อสอบออนไลน์_JSON";
const SHEET_CONFIG = "ตั้งค่าข้อสอบ";
const SHEET_ROSTER = "รายชื่อนักเรียน";
const SHEET_TEACHERS = "รหัสครู";
const SHEET_RESULTS = "ผลการสอบ";

/**
 * รันฟังก์ชันนี้ 1 ครั้งเพื่อสร้างตารางและตัวอย่างข้อมูลใน Google Sheets
 */
function initialSetup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. ตั้งค่าข้อสอบ (ไม่มีค่าเริ่มต้น 9999 — ครูต้องมากรอกรหัสปลดล็อกในคอลัมน์ D เอง)
  let cfgSheet = ss.getSheetByName(SHEET_CONFIG);
  if (!cfgSheet) {
    cfgSheet = ss.insertSheet(SHEET_CONFIG);
    cfgSheet.appendRow([
      "รหัสชุดข้อสอบ (examId)",
      "รหัสเข้าสอบ (Exam PIN)",
      "เปิดรับคำตอบ (TRUE/FALSE)",
      "รหัสปลดล็อกหน้าจอ (Proctor PIN)",
      "Drive File ID (JSON ข้อสอบ)",
      "ชื่อชุดข้อสอบ (Title)",
      "รายวิชา (Subject)",
      "เวลา (นาที)",
      "ห้องที่สอบ (Allowed Rooms)"
    ]);
    cfgSheet.getRange(1, 1, 1, 9).setFontWeight("bold").setBackground("#dbeafe");
  } else {
    ensureConfigColumns(cfgSheet);
  }

  // 2. ชีตรหัสครู (แยกเฉพาะสำหรับการเข้าพอร์ทัลครูและคุมสอบ)
  let teacherSheet = ss.getSheetByName(SHEET_TEACHERS);
  if (!teacherSheet) {
    teacherSheet = ss.insertSheet(SHEET_TEACHERS);
    teacherSheet.appendRow(["รหัสเข้าหน้าครู (Teacher PIN)", "ชื่อครู / หมายเหตุ"]);
    teacherSheet.getRange(1, 1, 1, 2).setFontWeight("bold").setBackground("#ede9fe");
  }

  // 3. รายชื่อนักเรียน & Single Active Session + ประวัติส่งข้อสอบรายชุด (examIds)
  let rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  if (!rosterSheet) {
    rosterSheet = ss.insertSheet(SHEET_ROSTER);
    rosterSheet.appendRow([
      "รหัสประจำตัว",
      "ชื่อ-นามสกุล",
      "ห้อง/เลขที่",
      "รหัสผ่าน (ว่างได้ถ้าใช้เฉพาะ Exam PIN)",
      "Active Session Token",
      "ชุดข้อสอบที่ส่งแล้ว (examIds)"
    ]);
    rosterSheet.appendRow(["40125", "สมชาย รักเรียน", "ม.4/1 เลขที่ 1", "", "", ""]);
    rosterSheet.appendRow(["40126", "มานี มีนา", "ม.4/1 เลขที่ 2", "", "", ""]);
    rosterSheet.getRange(1, 1, 1, 6).setFontWeight("bold").setBackground("#dcfce7");
  } else {
    ensureRosterSubmittedColumn(rosterSheet);
  }

  // 3. ผลการสอบ
  let resSheet = ss.getSheetByName(SHEET_RESULTS);
  if (!resSheet) {
    resSheet = ss.insertSheet(SHEET_RESULTS);
    const headers = [
      "Submission ID",
      "เวลาที่ส่ง",
      "รหัสชุดข้อสอบ",
      "รหัสประจำตัว",
      "ชื่อ-นามสกุล",
      "ห้อง/เลขที่",
      "คะแนนปรนัย",
      "คะแนนอัตนัย (ครูตรวจ)",
      "คะแนนรวม",
      "สถานะการตรวจ",
      "จำนวนครั้งหลุดจอ",
      "ประวัติหลุดจอ (Logs)",
      "โฟลเดอร์ Drive",
      "คำตอบ JSON",
      "ภาพลายมือ JSON (File IDs)",
      "Rubric คะแนน JSON",
      "ความเห็นครู",
      "เส้นปากกาแดง JSON"
    ];
    resSheet.appendRow(headers);
    resSheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#f1f5f9");
    resSheet.setFrozenRows(1);
  } else {
    ensureResultsRedPenColumn(resSheet);
  }
}

function ensureResultsRedPenColumn(resSheet) {
  if (!resSheet) return;
  const lastCol = Math.max(17, resSheet.getLastColumn());
  const headerVal = String(resSheet.getRange(1, 18).getValue() || "").trim();
  if (!headerVal) {
    resSheet.getRange(1, 18).setValue("เส้นปากกาแดง JSON").setFontWeight("bold").setBackground("#f1f5f9");
  }
  return lastCol;
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  return jsonResponse({
    ok: true,
    status: "online",
    service: "Lockdown Exam System GAS Backend v2.0",
    timestamp: new Date().toISOString()
  });
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    const action = data.action || "submitExam";

    if (action === "login") return handleLogin(data);
    if (action === "lookupStudentExams") return handleLookupStudentExams(data);
    if (action === "getExamCatalog") return handleGetExamCatalog(data);
    if (action === "saveExamSet") return handleSaveExamSet(data);
    if (action === "studentLogout") return handleStudentLogout(data);
    if (action === "checkSession") return handleCheckSession(data);
    if (action === "remoteUnlockStudent") return handleRemoteUnlockStudent(data);
    if (action === "forceLogoutStudent") return handleForceLogoutStudent(data);
    if (action === "forceLogoutAll") return handleBulkSessionOperation(data, "FORCE_LOGOUT_ACTIVE");
    if (action === "resetAllSessions") return handleBulkSessionOperation(data, "RESET_ALL");
    if (action === "getRosterStatus") return handleGetRosterStatus(data);
    if (action === "submitExam") return handleSubmitExam(data);
    if (action === "verifyTeacherPin") return handleVerifyTeacherPin(data);
    if (action === "resetStudentSession") return handleResetStudentSession(data);
    if (action === "getSubmissions") return handleGetSubmissions(data);
    if (action === "getSubmissionImages") return handleGetSubmissionImages(data);
    if (action === "saveGrade") return handleSaveGrade(data);

    return jsonResponse({ ok: false, error: "Unknown action: " + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.toString() });
  }
}

/**
 * ตรวจสอบรหัสเข้าหน้าครูจากชีต "รหัสครู" คอลัมน์ A เท่านั้น (Fail-Closed: ไม่มีค่า 9999 สำรอง)
 */
function verifyTeacherAccess(ss, inputPin) {
  const teacherSheet = ss.getSheetByName(SHEET_TEACHERS);
  if (!teacherSheet) {
    return {
      ok: false,
      error: `ไม่พบชีต "${SHEET_TEACHERS}" ใน Google Sheets กรุณาสร้างชีต "${SHEET_TEACHERS}" และกรอกรหัสครูในคอลัมน์ A ก่อนใช้งาน`
    };
  }
  const rows = teacherSheet.getDataRange().getValues();
  const validPins = [];
  for (let i = 1; i < rows.length; i++) {
    const p = String(rows[i][0] || "").trim();
    if (p) validPins.push(p);
  }
  if (validPins.length === 0) {
    return {
      ok: false,
      error: `ยังไม่ได้ตั้งค่ารหัสผ่านในชีต "${SHEET_TEACHERS}" (คอลัมน์ A ว่างอยู่) กรุณาเพิ่มรหัสครูก่อนใช้งาน`
    };
  }
  const candidate = String(inputPin || "").trim();
  if (!candidate || validPins.indexOf(candidate) === -1) {
    return { ok: false, error: "รหัสเข้าหน้าครูไม่ถูกต้อง" };
  }
  return { ok: true };
}

/**
 * ดึงรหัสปลดล็อกหน้าจอสอบ (Proctor Unlock PIN) จากชีต "ตั้งค่าข้อสอบ" (ไม่มีค่าสำรอง 9999)
 */
function getProctorUnlockPinFromSheet(cfgSheet, examId) {
  if (!cfgSheet) return "";
  const rows = cfgSheet.getDataRange().getValues();
  // 1. ตรวจสอบคอลัมน์ D ของชุดข้อสอบที่ตรงกับ examId ก่อน
  if (examId) {
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || "").trim() === examId) {
        const pin = String(rows[i][3] || "").trim();
        if (pin) return pin;
      }
    }
  }
  // 2. ตรวจสอบแถวที่ระบุคำว่า MASTER_PIN / รหัสปลดล็อก ในคอลัมน์ A
  for (let i = 1; i < rows.length; i++) {
    const key = String(rows[i][0] || "").trim().toUpperCase();
    if (key === "MASTER_PIN" || key === "MASTER PIN" || key === "รหัสปลดล็อก" || key === "PROCTOR_PIN") {
      const pin = String(rows[i][1] || "").trim();
      if (pin) return pin;
    }
  }
  // 3. ตรวจสอบคอลัมน์ D จากแถวอื่นๆ ในตั้งค่าข้อสอบ
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].length > 3) {
      const pin = String(rows[i][3] || "").trim();
      if (pin) return pin;
    }
  }
  return "";
}

function extractRoomName(classroomRaw) {
  return String(classroomRaw || "").trim().replace(/\s*เลขที่.*$/i, "").trim();
}

function ensureRosterSubmittedColumn(rosterSheet) {
  if (!rosterSheet) return;
  const headerCell = rosterSheet.getRange(1, 6);
  if (rosterSheet.getLastColumn() < 6 || String(headerCell.getValue() || "").trim() === "") {
    headerCell.setValue("ชุดข้อสอบที่ส่งแล้ว (examIds)").setFontWeight("bold").setBackground("#dcfce7");
  }
}

function parseSubmittedExamIds(rawCell) {
  const seen = {};
  const out = [];
  String(rawCell || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean)
    .forEach(id => {
      if (!seen[id]) {
        seen[id] = true;
        out.push(id);
      }
    });
  return out;
}

function formatSubmittedExamIds(list) {
  const seen = {};
  const out = [];
  (list || []).forEach(item => {
    const id = String(item || "").trim();
    if (id && !seen[id]) {
      seen[id] = true;
      out.push(id);
    }
  });
  return out.join(", ");
}

function parseActiveSessionToken(rawToken) {
  const tok = String(rawToken || "").trim();
  if (!tok || tok === "SUBMITTED" || tok === "LOGGED_OUT") {
    return { isOnline: false, examId: "", deviceId: "", raw: "" };
  }
  const tokIdx = tok.indexOf("|tok_");
  if (tokIdx !== -1) {
    const prefix = tok.slice(0, tokIdx);
    const devIdx = prefix.indexOf("|dev_");
    if (devIdx !== -1) {
      return {
        isOnline: true,
        examId: prefix.slice(0, devIdx),
        deviceId: prefix.slice(devIdx + 5),
        raw: tok
      };
    }
    return { isOnline: true, examId: prefix, deviceId: "", raw: tok };
  }
  if (tok.indexOf("tok_") === 0) {
    return { isOnline: true, examId: "", deviceId: "", raw: tok };
  }
  return { isOnline: false, examId: "", deviceId: "", raw: "" };
}

function handleVerifyTeacherPin(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.pin !== undefined ? data.pin : data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);
  return jsonResponse({ ok: true, message: "รหัสเข้าหน้าครูถูกต้อง" });
}

function handleResetStudentSession(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);

  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  if (!rosterSheet) return jsonResponse({ ok: false, error: "ไม่พบชีตรายชื่อนักเรียน" });
  ensureRosterSubmittedColumn(rosterSheet);

  const studentId = String(data.studentId || "").trim();
  const targetExamId = String(data.examId || "ALL").trim() || "ALL";
  const rRows = rosterSheet.getDataRange().getValues();
  for (let i = 1; i < rRows.length; i++) {
    if (String(rRows[i][0]).trim() === studentId) {
      const activeInfo = parseActiveSessionToken(rRows[i][4]);
      const submittedExams = parseSubmittedExamIds(rRows[i][5]);

      if (targetExamId === "ALL") {
        rosterSheet.getRange(i + 1, 5, 1, 2).setValues([["", ""]]);
      } else {
        if (!activeInfo.isOnline || !activeInfo.examId || activeInfo.examId === targetExamId) {
          rosterSheet.getRange(i + 1, 5).setValue("");
        }
        const remaining = submittedExams.filter(id => id !== targetExamId);
        rosterSheet.getRange(i + 1, 6).setValue(formatSubmittedExamIds(remaining));
      }

      const scopeMsg = targetExamId === "ALL" ? "ทุกชุดข้อสอบ" : `ชุด ${targetExamId}`;
      clearLiveProctoringCache(studentId);
      return jsonResponse({
        ok: true,
        message: `รีเซ็ตเซสชันของนักเรียนรหัส ${studentId} (${scopeMsg}) สำเร็จ สามารถเข้าสอบใหม่ได้แล้ว`
      });
    }
  }
  return jsonResponse({ ok: false, error: "ไม่พบรหัสประจำตัว " + studentId + " ในรายชื่อนักเรียน" });
}

function handleStudentLogout(data) {
  // นโยบายควบคุมเซสชันโดยครูฝ่ายเดียว: ไม่อนุญาตให้นักเรียนสั่ง Logout เอง
  return jsonResponse({
    ok: false,
    code: "STUDENT_LOGOUT_FORBIDDEN",
    error: "ไม่อนุญาตให้นักเรียนออกจากระบบด้วยตนเอง กรุณาติดต่อครูผู้คุมสอบเพื่อสั่งล็อกเอาต์"
  });
}

function getLiveTelemetryCacheKey(studentId) {
  return "live_telemetry_" + String(studentId || "").trim();
}

function getRemoteUnlockCacheKey(studentId) {
  return "remote_unlock_" + String(studentId || "").trim();
}

function getLockBackupPropKey(studentId) {
  return "lock_backup_" + String(studentId || "").trim();
}

function readLockBackup(studentId) {
  const sid = String(studentId || "").trim();
  if (!sid) return null;
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(getLockBackupPropKey(sid));
    return raw ? safeJsonParse(raw, null) : null;
  } catch (e) {
    return null;
  }
}

function writeLockBackupIfNeeded(studentId, prevTel, nextTel) {
  const sid = String(studentId || "").trim();
  if (!sid || !nextTel) return;
  const hasAlert = nextTel.phase === "LOCKED" || Number(nextTel.incidentCount || 0) > 0;
  if (!hasAlert) return;
  const changed = !prevTel ||
    prevTel.sessionToken !== nextTel.sessionToken ||
    prevTel.phase !== nextTel.phase ||
    Number(prevTel.incidentCount || 0) !== Number(nextTel.incidentCount || 0) ||
    Boolean(prevTel.unlockPending) !== Boolean(nextTel.unlockPending);
  if (!changed) return;
  try {
    PropertiesService.getScriptProperties().setProperty(getLockBackupPropKey(sid), JSON.stringify(nextTel));
  } catch (e) {}
}

function clearLiveProctoringCache(studentId) {
  const sid = String(studentId || "").trim();
  if (!sid) return;
  try {
    const cache = CacheService.getScriptCache();
    cache.removeAll([getLiveTelemetryCacheKey(sid), getRemoteUnlockCacheKey(sid)]);
  } catch (e) {}
  try {
    PropertiesService.getScriptProperties().deleteProperty(getLockBackupPropKey(sid));
  } catch (e) {}
}

function handleCheckSession(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  if (!rosterSheet) return jsonResponse({ ok: true, active: true });

  const studentId = String(data.studentId || "").trim();
  const sessionToken = String(data.sessionToken || "").trim();
  const phase = String(data.phase || "").trim();
  const examId = String(data.examId || "").trim();
  const rRows = rosterSheet.getDataRange().getValues();
  for (let i = 1; i < rRows.length; i++) {
    if (String(rRows[i][0]).trim() === studentId) {
      const activeToken = String(rRows[i][4] || "").trim();
      const submittedExams = parseSubmittedExamIds(rRows[i][5]);

      if (phase === "SUBMITTED") {
        if (examId && submittedExams.indexOf(examId) === -1 && !activeToken) {
          return jsonResponse({
            ok: false,
            code: "FORCE_LOGOUT",
            error: "ครูผู้คุมสอบได้ล้างเซสชันเพื่อให้เข้าสอบใหม่แล้ว"
          });
        }
        return jsonResponse({ ok: true, active: false, submitted: true });
      }

      if (!activeToken || activeToken === "LOGGED_OUT" || activeToken !== sessionToken) {
        return jsonResponse({
          ok: false,
          code: "FORCE_LOGOUT",
          error: "เซสชันของคุณสิ้นสุดลงแล้ว หรือครูผู้คุมสอบได้สั่งให้ออกจากระบบ"
        });
      }

      let remoteUnlock = false;
      let effectivePhase = phase || "ACTIVE";
      let incidentCount = Number(data.incidentCount || 0);
      let lastViolationReason = String(data.lastViolationReason || "");
      let lastViolationTime = String(data.lastViolationTime || "");
      let lastViolationQuestion = Number(data.lastViolationQuestion || 0);
      let lastViolationQuestionLabel = "";
      let incomingSeq = Number(data.clientSeq || 0);
      let prevTel = null;

      if (lastViolationReason && lastViolationQuestion > 0 && examId) {
        try {
          const cfgSheet = ss.getSheetByName(SHEET_CONFIG);
          const loadedTelExam = cfgSheet ? loadExamObject(cfgSheet, examId) : null;
          if (loadedTelExam && loadedTelExam.examObj) {
            lastViolationQuestionLabel = formatIncidentQuestionLabel(loadedTelExam.examObj, studentId, lastViolationQuestion);
          } else {
            lastViolationQuestionLabel = "ข้อ " + lastViolationQuestion;
          }
        } catch (qErr) {
          lastViolationQuestionLabel = "ข้อ " + lastViolationQuestion;
        }
      }

      try {
        const cache = CacheService.getScriptCache();
        const telKey = getLiveTelemetryCacheKey(studentId);
        const cachedTel = safeJsonParse(cache.get(telKey), null);
        const backupTel = readLockBackup(studentId);
        const candidatePrev = cachedTel || backupTel;
        if (candidatePrev && (!candidatePrev.sessionToken || candidatePrev.sessionToken === sessionToken)) {
          prevTel = candidatePrev;
        }

        const unlockKey = getRemoteUnlockCacheKey(studentId);
        const unlockRaw = cache.get(unlockKey);
        if (unlockRaw) {
          const unlockObj = safeJsonParse(unlockRaw, {});
          if (!unlockObj.sessionToken || unlockObj.sessionToken === sessionToken) {
            cache.remove(unlockKey);
            remoteUnlock = true;
            if (effectivePhase === "LOCKED") {
              effectivePhase = "ACTIVE";
            }
          }
        }

        // ป้องกัน heartbeat เก่า (ACTIVE ก่อนเกิดเหตุ) ที่ส่งมาช้ากว่ามาเขียนทับ LOCKED หรือจำนวนครั้งหลุดจอ
        const prevSeq = prevTel ? Number(prevTel.clientSeq || 0) : 0;
        const prevInc = prevTel ? Number(prevTel.incidentCount || 0) : 0;
        const isOlderSeq = Boolean(!remoteUnlock && prevTel && incomingSeq > 0 && prevSeq > 0 && incomingSeq < prevSeq);
        const isStaleActiveDowngrade = Boolean(
          !remoteUnlock &&
          prevTel &&
          prevTel.phase === "LOCKED" &&
          effectivePhase === "ACTIVE" &&
          (incidentCount < prevInc || (incomingSeq === 0 && prevSeq > 0))
        );

        if (isOlderSeq || isStaleActiveDowngrade) {
          effectivePhase = prevTel.phase || effectivePhase;
          incidentCount = Math.max(incidentCount, prevInc);
          if (!lastViolationReason && prevTel.lastViolationReason) {
            lastViolationReason = prevTel.lastViolationReason;
          }
          if (!lastViolationTime && prevTel.lastViolationTime) {
            lastViolationTime = prevTel.lastViolationTime;
          }
          if (!lastViolationQuestionLabel && prevTel.lastViolationQuestionLabel) {
            lastViolationQuestionLabel = prevTel.lastViolationQuestionLabel;
          }
          incomingSeq = Math.max(incomingSeq, prevSeq);
        } else if (prevTel && incidentCount < prevInc) {
          incidentCount = prevInc;
          if (!lastViolationQuestionLabel && prevTel.lastViolationQuestionLabel) {
            lastViolationQuestionLabel = prevTel.lastViolationQuestionLabel;
          }
        }

        const telemetryPayload = {
          sessionToken: sessionToken,
          examId: examId,
          phase: effectivePhase,
          answeredCount: Number(data.answeredCount || 0),
          totalQuestions: Number(data.totalQuestions || 0),
          remainingSeconds: data.remainingSeconds !== undefined && data.remainingSeconds !== null ? Number(data.remainingSeconds) : null,
          incidentCount: incidentCount,
          lastViolationReason: lastViolationReason,
          lastViolationTime: lastViolationTime,
          lastViolationQuestionLabel: lastViolationQuestionLabel,
          clientSeq: incomingSeq,
          unlockPending: false,
          updatedAt: Date.now()
        };
        cache.put(telKey, JSON.stringify(telemetryPayload), 21600);
        writeLockBackupIfNeeded(studentId, prevTel, telemetryPayload);
      } catch (e) {}

      return jsonResponse({ ok: true, active: true, remoteUnlock: remoteUnlock });
    }
  }
  return jsonResponse({ ok: true, active: true });
}

function handleRemoteUnlockStudent(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);

  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  if (!rosterSheet) return jsonResponse({ ok: false, error: "ไม่พบชีตรายชื่อนักเรียน" });

  const studentId = String(data.studentId || "").trim();
  if (!studentId) return jsonResponse({ ok: false, error: "ไม่ระบุรหัสประจำตัวนักเรียน" });

  const rRows = rosterSheet.getDataRange().getValues();
  for (let i = 1; i < rRows.length; i++) {
    if (String(rRows[i][0]).trim() === studentId) {
      const rawToken = String(rRows[i][4] || "").trim();
      const activeInfo = parseActiveSessionToken(rawToken);
      if (!activeInfo.isOnline) {
        return jsonResponse({ ok: false, error: "นักเรียนรหัส " + studentId + " ไม่ได้อยู่ในสถานะกำลังสอบ" });
      }
      const cache = CacheService.getScriptCache();
      cache.put(
        getRemoteUnlockCacheKey(studentId),
        JSON.stringify({ sessionToken: rawToken, unlockedAt: Date.now() }),
        300
      );
      const telKey = getLiveTelemetryCacheKey(studentId);
      const prevTel = safeJsonParse(cache.get(telKey), null) || readLockBackup(studentId);
      if (prevTel && (!prevTel.sessionToken || prevTel.sessionToken === rawToken)) {
        const updatedTel = {
          sessionToken: prevTel.sessionToken || rawToken,
          examId: prevTel.examId || activeInfo.examId || "",
          phase: "ACTIVE",
          answeredCount: Number(prevTel.answeredCount || 0),
          totalQuestions: Number(prevTel.totalQuestions || 0),
          remainingSeconds: prevTel.remainingSeconds !== undefined ? prevTel.remainingSeconds : null,
          incidentCount: Number(prevTel.incidentCount || 0),
          lastViolationReason: String(prevTel.lastViolationReason || ""),
          lastViolationTime: String(prevTel.lastViolationTime || ""),
          clientSeq: Number(prevTel.clientSeq || 0),
          unlockPending: true,
          updatedAt: Date.now()
        };
        cache.put(telKey, JSON.stringify(updatedTel), 21600);
        writeLockBackupIfNeeded(studentId, prevTel, updatedTel);
      }
      return jsonResponse({
        ok: true,
        message: `ส่งคำสั่งปลดล็อกหน้าจอสอบทางไกลให้นักเรียนรหัส ${studentId} แล้ว (จะมีผลใน ~10 วินาที)`
      });
    }
  }
  return jsonResponse({ ok: false, error: "ไม่พบรหัสประจำตัว " + studentId + " ในรายชื่อนักเรียน" });
}

function handleForceLogoutStudent(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);

  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  if (!rosterSheet) return jsonResponse({ ok: false, error: "ไม่พบชีตรายชื่อนักเรียน" });

  const studentId = String(data.studentId || "").trim();
  const rRows = rosterSheet.getDataRange().getValues();
  for (let i = 1; i < rRows.length; i++) {
    if (String(rRows[i][0]).trim() === studentId) {
      rosterSheet.getRange(i + 1, 5).setValue(""); // ล้าง token ให้ว่างเพื่อเตะนักเรียนออกจากระบบ
      clearLiveProctoringCache(studentId);
      return jsonResponse({ ok: true, message: `สั่งให้ออกจากระบบ (Force Logout) นักเรียนรหัส ${studentId} เรียบร้อยแล้ว` });
    }
  }
  return jsonResponse({ ok: false, error: "ไม่พบรหัสประจำตัว " + studentId + " ในรายชื่อนักเรียน" });
}

/**
 * ดำเนินการกับ Token และประวัติการส่งในชีต "รายชื่อนักเรียน" แบบกลุ่ม (กรองตามห้องและชุดข้อสอบได้)
 * @param {string} mode - 'FORCE_LOGOUT_ACTIVE' (เตะเฉพาะผู้ที่กำลังสอบ) หรือ 'RESET_ALL' (ล้างสิทธิ์รวมถึงประวัติส่งตามชุดที่เลือก)
 */
function handleBulkSessionOperation(data, mode) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);

  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  if (!rosterSheet) return jsonResponse({ ok: false, error: "ไม่พบชีตรายชื่อนักเรียน" });
  ensureRosterSubmittedColumn(rosterSheet);

  const roomFilter = String(data.classroomFilter || "").trim();
  const examFilter = String(data.examId || "ALL").trim() || "ALL";
  const rRows = rosterSheet.getDataRange().getValues();
  if (rRows.length <= 1) {
    return jsonResponse({ ok: true, affectedCount: 0, message: "ไม่มีรายชื่อนักเรียนในชีต" });
  }

  let affectedCount = 0;
  const clearedIds = [];
  for (let i = 1; i < rRows.length; i++) {
    const sId = String(rRows[i][0] || "").trim();
    if (!sId) continue;

    if (roomFilter && roomFilter !== "ALL") {
      if (extractRoomName(rRows[i][2]) !== roomFilter) continue;
    }

    const rawTok = String(rRows[i][4] || "").trim();
    const activeInfo = parseActiveSessionToken(rawTok);
    const submittedExams = parseSubmittedExamIds(rRows[i][5]);

    if (mode === "FORCE_LOGOUT_ACTIVE") {
      if (activeInfo.isOnline && (examFilter === "ALL" || !activeInfo.examId || activeInfo.examId === examFilter)) {
        rRows[i][4] = "";
        affectedCount++;
        clearedIds.push(sId);
      }
    } else if (mode === "RESET_ALL") {
      let changed = false;
      if (examFilter === "ALL") {
        if (rawTok !== "" || submittedExams.length > 0) {
          rRows[i][4] = "";
          rRows[i][5] = "";
          changed = true;
        }
      } else {
        if (rawTok === "SUBMITTED" || (activeInfo.isOnline && (!activeInfo.examId || activeInfo.examId === examFilter))) {
          rRows[i][4] = "";
          changed = true;
        }
        const remaining = submittedExams.filter(id => id !== examFilter);
        if (remaining.length !== submittedExams.length) {
          rRows[i][5] = formatSubmittedExamIds(remaining);
          changed = true;
        }
      }
      if (changed) {
        affectedCount++;
        clearedIds.push(sId);
      }
    }
  }

  if (affectedCount > 0) {
    const updatedCols = rRows.slice(1).map(row => [row[4] || "", row[5] || ""]);
    rosterSheet.getRange(2, 5, updatedCols.length, 2).setValues(updatedCols);
    try {
      const cache = CacheService.getScriptCache();
      const props = PropertiesService.getScriptProperties();
      const cacheKeys = [];
      clearedIds.forEach((sid) => {
        cacheKeys.push(getLiveTelemetryCacheKey(sid));
        cacheKeys.push(getRemoteUnlockCacheKey(sid));
        try { props.deleteProperty(getLockBackupPropKey(sid)); } catch (e2) {}
      });
      for (let k = 0; k < cacheKeys.length; k += 100) {
        cache.removeAll(cacheKeys.slice(k, k + 100));
      }
    } catch (e) {}
  }

  const scopeLabel = roomFilter && roomFilter !== "ALL" ? `ห้อง ${roomFilter}` : "ทั้งหมดทั้งชีต";
  const examLabel = examFilter === "ALL" ? "ทุกชุดข้อสอบ" : `ชุด ${examFilter}`;
  const actionLabel = mode === "FORCE_LOGOUT_ACTIVE" ? "สั่งล็อกเอาต์นักเรียนที่กำลังสอบ" : "ล้างเซสชันทั้งหมด";
  return jsonResponse({
    ok: true,
    affectedCount: affectedCount,
    message: `${actionLabel} (${scopeLabel} • ${examLabel}) เรียบร้อยแล้ว จำนวน ${affectedCount} คน`
  });
}

function handleGetRosterStatus(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);

  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  if (!rosterSheet) return jsonResponse({ ok: true, students: [] });

  const examFilter = String(data.examId || "ALL").trim() || "ALL";
  const scopeByExamRooms = data.scopeByExamRooms !== false;
  let allowedRoomsForExam = ["ALL"];
  if (examFilter !== "ALL" && scopeByExamRooms) {
    const cfgSheet = ss.getSheetByName(SHEET_CONFIG);
    if (cfgSheet) {
      const cRows = cfgSheet.getDataRange().getValues();
      for (let c = 1; c < cRows.length; c++) {
        if (String(cRows[c][0] || "").trim() === examFilter) {
          allowedRoomsForExam = parseAllowedRooms(cRows[c][8]);
          break;
        }
      }
    }
  }

  const rRows = rosterSheet.getDataRange().getValues();
  const baseStudents = [];
  const telemetryKeys = [];
  for (let i = 1; i < rRows.length; i++) {
    const sId = String(rRows[i][0] || "").trim();
    if (!sId) continue;
    const rawClassroom = String(rRows[i][2] || "");
    const roomName = extractRoomName(rawClassroom);
    if (examFilter !== "ALL" && scopeByExamRooms && !isRoomAllowed(allowedRoomsForExam, roomName)) {
      continue;
    }
    const activeInfo = parseActiveSessionToken(rRows[i][4]);
    const submittedExams = parseSubmittedExamIds(rRows[i][5]);

    baseStudents.push({
      studentId: sId,
      name: String(rRows[i][1] || ""),
      classroom: rawClassroom,
      roomName: roomName,
      activeInfo: activeInfo,
      submittedExams: submittedExams
    });
    if (activeInfo.isOnline) {
      telemetryKeys.push(getLiveTelemetryCacheKey(sId));
    }
  }

  const liveTelemetryMap = {};
  if (telemetryKeys.length > 0) {
    try {
      const cache = CacheService.getScriptCache();
      for (let idx = 0; idx < telemetryKeys.length; idx += 100) {
        const chunk = telemetryKeys.slice(idx, idx + 100);
        const batch = cache.getAll(chunk);
        for (let k in batch) {
          if (batch[k]) {
            liveTelemetryMap[k] = safeJsonParse(batch[k], null);
          }
        }
      }
    } catch (e) {}
  }

  // ดึงประวัติเหตุหลุดจอจากชีต "ผลการสอบ" เพื่อใช้กับนักเรียนที่ส่งข้อสอบแล้วในรอบปัจจุบัน
  const submittedIncidentMap = {};
  const resSheet = ss.getSheetByName(SHEET_RESULTS);
  if (resSheet) {
    const resRows = resSheet.getDataRange().getValues();
    for (let r = 1; r < resRows.length; r++) {
      const rExamId = String(resRows[r][2] || "").trim();
      const rStudentId = String(resRows[r][3] || "").trim();
      if (!rExamId || !rStudentId) continue;
      const incCount = Number(resRows[r][10] || 0);
      const incText = String(resRows[r][11] || "").trim();
      // เก็บแถวล่าสุดของคู่ (studentId, examId)
      submittedIncidentMap[rStudentId + "|" + rExamId] = {
        examId: rExamId,
        incidentCount: incCount,
        incidentText: incCount > 0 ? incText : ""
      };
    }
  }

  const nowMs = Date.now();
  const list = baseStudents.map((st) => {
    const activeInfo = st.activeInfo;
    const submittedExams = st.submittedExams;
    let rawLive = activeInfo.isOnline ? liveTelemetryMap[getLiveTelemetryCacheKey(st.studentId)] : null;
    if (activeInfo.isOnline && !rawLive) {
      const backup = readLockBackup(st.studentId);
      if (backup && (!backup.sessionToken || backup.sessionToken === activeInfo.raw)) {
        rawLive = backup;
      }
    }
    const isFresh = rawLive && rawLive.updatedAt && (nowMs - Number(rawLive.updatedAt) <= 90000);
    const live = rawLive ? {
      examId: rawLive.examId || activeInfo.examId || "",
      phase: rawLive.phase || "ACTIVE",
      answeredCount: Number(rawLive.answeredCount || 0),
      totalQuestions: Number(rawLive.totalQuestions || 0),
      remainingSeconds: rawLive.remainingSeconds !== undefined && rawLive.remainingSeconds !== null ? Number(rawLive.remainingSeconds) : null,
      incidentCount: Number(rawLive.incidentCount || 0),
      lastViolationReason: String(rawLive.lastViolationReason || ""),
      lastViolationTime: String(rawLive.lastViolationTime || ""),
      lastViolationQuestionLabel: String(rawLive.lastViolationQuestionLabel || ""),
      updatedAt: Number(rawLive.updatedAt || 0),
      unlockPending: Boolean(rawLive.unlockPending),
      stale: !isFresh
    } : null;

    // ตรวจสอบประวัติหลุดจอเฉพาะชุดข้อสอบที่ยังอยู่ใน submittedExams (หากครูล้างเซสชันเพื่อสอบซ่อมจะไม่ปนกับรอบเดิม)
    let submittedIncident = null;
    if (!activeInfo.isOnline && submittedExams.length > 0) {
      const checkExamIds = examFilter !== "ALL"
        ? (submittedExams.indexOf(examFilter) !== -1 ? [examFilter] : [])
        : submittedExams;
      for (let k = 0; k < checkExamIds.length; k++) {
        const rec = submittedIncidentMap[st.studentId + "|" + checkExamIds[k]];
        if (rec && rec.incidentCount > 0) {
          if (!submittedIncident || rec.incidentCount >= submittedIncident.incidentCount) {
            submittedIncident = rec;
          }
        }
      }
    }

    let status = "ยังไม่เข้าสอบ";
    let isOnline = false;
    if (examFilter === "ALL") {
      if (activeInfo.isOnline) {
        status = (live && live.phase === "LOCKED")
          ? `ถูกล็อกหน้าจอ (${live.examId || activeInfo.examId || "สอบ"})`
          : (activeInfo.examId ? `กำลังสอบ (${activeInfo.examId})` : "กำลังสอบอยู่");
        isOnline = true;
      } else if (submittedExams.length > 0) {
        status = `ส่งแล้ว (${submittedExams.join(", ")})`;
      }
    } else {
      if (activeInfo.isOnline && (!activeInfo.examId || activeInfo.examId === examFilter)) {
        status = (live && live.phase === "LOCKED") ? "ถูกล็อกหน้าจอ" : "กำลังสอบอยู่";
        isOnline = true;
      } else if (activeInfo.isOnline && activeInfo.examId !== examFilter) {
        status = `กำลังสอบชุดอื่น (${activeInfo.examId})`;
        isOnline = true;
      } else if (submittedExams.indexOf(examFilter) !== -1) {
        status = "ส่งข้อสอบแล้ว";
      }
    }

    return {
      studentId: st.studentId,
      name: st.name,
      classroom: st.classroom,
      roomName: st.roomName,
      activeExamId: activeInfo.examId,
      submittedExams: submittedExams,
      status: status,
      isOnline: isOnline,
      live: live,
      submittedIncident: submittedIncident
    };
  });

  return jsonResponse({ ok: true, students: list, serverTime: nowMs });
}

function ensureConfigColumns(cfgSheet) {
  if (!cfgSheet) return;
  const headers = [
    "รหัสชุดข้อสอบ (examId)",
    "รหัสเข้าสอบ (Exam PIN)",
    "เปิดรับคำตอบ (TRUE/FALSE)",
    "รหัสปลดล็อกหน้าจอ (Proctor PIN)",
    "Drive File ID (JSON ข้อสอบ)",
    "ชื่อชุดข้อสอบ (Title)",
    "รายวิชา (Subject)",
    "เวลา (นาที)",
    "ห้องที่สอบ (Allowed Rooms)"
  ];
  const lastCol = cfgSheet.getLastColumn();
  if (lastCol < 9) {
    for (let c = Math.max(1, lastCol + 1); c <= 9; c++) {
      cfgSheet.getRange(1, c).setValue(headers[c - 1]).setFontWeight("bold").setBackground("#dbeafe");
    }
  }
}

function parseAllowedRooms(rawCell) {
  const raw = String(rawCell || "").trim();
  if (!raw || raw.toUpperCase() === "ALL" || raw === "ทุกห้อง") {
    return ["ALL"];
  }
  const seen = {};
  const list = [];
  raw.split(",").map(s => s.trim()).filter(Boolean).forEach(r => {
    if (r.toUpperCase() === "ALL" || r === "ทุกห้อง") {
      seen["ALL"] = true;
    } else if (!seen[r]) {
      seen[r] = true;
      list.push(r);
    }
  });
  if (seen["ALL"] || list.length === 0) return ["ALL"];
  return list;
}

function formatAllowedRooms(roomsInput) {
  if (Array.isArray(roomsInput)) {
    return parseAllowedRooms(roomsInput.join(",")).join(", ");
  }
  return parseAllowedRooms(roomsInput).join(", ");
}

function isRoomAllowed(allowedRooms, studentRoom) {
  if (!allowedRooms || allowedRooms.length === 0) return true;
  if (allowedRooms.indexOf("ALL") !== -1) return true;
  const cleanRoom = String(studentRoom || "").trim();
  if (!cleanRoom) return false;
  return allowedRooms.indexOf(cleanRoom) !== -1;
}

function collectRosterRooms(rosterSheet) {
  if (!rosterSheet) return [];
  const rows = rosterSheet.getDataRange().getValues();
  const seen = {};
  const rooms = [];
  for (let i = 1; i < rows.length; i++) {
    const rm = extractRoomName(rows[i][2]);
    if (rm && !seen[rm]) {
      seen[rm] = true;
      rooms.push(rm);
    }
  }
  rooms.sort();
  return rooms;
}

function getOrCreateExamBankFolder() {
  const folders = DriveApp.getFoldersByName(EXAM_BANK_FOLDER_NAME);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(EXAM_BANK_FOLDER_NAME);
}

function findFileInFolderRecursive(folder, fileName) {
  if (!folder) return null;
  const files = folder.getFilesByName(fileName);
  if (files.hasNext()) return files.next();
  const subs = folder.getFolders();
  while (subs.hasNext()) {
    const found = findFileInFolderRecursive(subs.next(), fileName);
    if (found) return found;
  }
  return null;
}

function findExamJsonFile(cfgSheet, examId, rowIndexOpt, fileIdOpt) {
  const cleanId = String(examId || "").trim();
  const explicitId = String(fileIdOpt || "").trim();
  if (explicitId) {
    try {
      return DriveApp.getFileById(explicitId);
    } catch (e) {
      // Fall back to searching folder by filename
    }
  }
  const folder = getOrCreateExamBankFolder();
  const found = findFileInFolderRecursive(folder, cleanId + ".json");
  if (found && cfgSheet && rowIndexOpt > 1) {
    ensureConfigColumns(cfgSheet);
    cfgSheet.getRange(rowIndexOpt, 5).setValue(found.getId());
  }
  return found;
}

function invalidateExamCache(examId) {
  try {
    CacheService.getScriptCache().remove("exam_json_" + String(examId || "").trim());
  } catch (e) {
    // Ignore cache clear failure
  }
}

function loadExamObject(cfgSheet, examId, rowIndexOpt, fileIdOpt) {
  const cleanId = String(examId || "").trim();
  const cacheKey = "exam_json_" + cleanId;
  let cache = null;
  try {
    cache = CacheService.getScriptCache();
    const cachedStr = cache.get(cacheKey);
    if (cachedStr) {
      const cachedParsed = JSON.parse(cachedStr);
      if (cachedParsed && Array.isArray(cachedParsed.questions)) {
        if (!cachedParsed.id) cachedParsed.id = cleanId;
        return { file: null, examObj: cachedParsed };
      }
    }
  } catch (e) {
    // Ignore cache read error
  }

  const file = findExamJsonFile(cfgSheet, cleanId, rowIndexOpt, fileIdOpt);
  if (!file) return null;
  try {
    const rawStr = file.getBlob().getDataAsString("UTF-8");
    const parsed = JSON.parse(rawStr);
    if (!parsed || !Array.isArray(parsed.questions)) return null;
    if (!parsed.id) parsed.id = cleanId;
    if (cache && rawStr.length < 95000) {
      try {
        cache.put(cacheKey, rawStr, 300);
      } catch (e) {
        // Cache entry too large or transient error; skip caching
      }
    }
    return { file: file, examObj: parsed };
  } catch (e) {
    return null;
  }
}

function hashSeed32_(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createMulberry32_(seed) {
  let a = seed >>> 0;
  return function nextRand() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle_(items, seedStr) {
  const arr = Array.isArray(items) ? items.slice() : [];
  if (arr.length <= 1) return arr;
  const rand = createMulberry32_(hashSeed32_(seedStr));
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildStudentExamPlan(examObj, studentId) {
  const questions = Array.isArray(examObj && examObj.questions) ? examObj.questions : [];
  const cleanExamId = String((examObj && examObj.id) || "").trim();
  const cleanStudentId = String(studentId || "").trim();
  const shuffleQuestions = Boolean(examObj && examObj.shuffleQuestions);
  const shuffleChoices = Boolean(examObj && examObj.shuffleChoices);

  const displayToCanonical = questions.map((_, idx) => idx);

  if (shuffleQuestions && cleanStudentId) {
    const eligibleSlots = [];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (q && q.type === "mcq" && !q.lockOrder) {
        eligibleSlots.push(i);
      }
    }
    if (eligibleSlots.length > 1) {
      const shuffledCanon = deterministicShuffle_(
        eligibleSlots,
        cleanExamId + "::" + cleanStudentId + "::questions"
      );
      for (let k = 0; k < eligibleSlots.length; k++) {
        displayToCanonical[eligibleSlots[k]] = shuffledCanon[k];
      }
    }
  }

  const canonicalToDisplay = new Array(questions.length);
  for (let dIdx = 0; dIdx < displayToCanonical.length; dIdx++) {
    canonicalToDisplay[displayToCanonical[dIdx]] = dIdx;
  }

  const choicePlansByCanonical = {};
  for (let canonIdx = 0; canonIdx < questions.length; canonIdx++) {
    const q = questions[canonIdx];
    if (!q || q.type !== "mcq") continue;
    const origChoices = Array.isArray(q.choices) ? q.choices : [];
    const slotLabels = origChoices.map(ch => String((ch && ch.id) || ""));
    let choiceOrder = origChoices.map((_, i) => i);

    if (shuffleChoices && !q.lockChoices && cleanStudentId && origChoices.length > 1) {
      choiceOrder = deterministicShuffle_(
        choiceOrder,
        cleanExamId + "::" + cleanStudentId + "::q::" + canonIdx
      );
    }

    const displayToCanonicalChoice = {};
    const canonicalToDisplayChoice = {};
    const studentChoices = [];

    for (let pos = 0; pos < origChoices.length; pos++) {
      const origCh = origChoices[choiceOrder[pos]] || {};
      const displayId = slotLabels[pos];
      const canonicalId = String(origCh.id || "");
      displayToCanonicalChoice[displayId] = canonicalId;
      canonicalToDisplayChoice[canonicalId] = displayId;
      studentChoices.push({
        id: displayId,
        label: String(origCh.label || "")
      });
    }

    choicePlansByCanonical[canonIdx] = {
      studentChoices: studentChoices,
      displayToCanonicalChoice: displayToCanonicalChoice,
      canonicalToDisplayChoice: canonicalToDisplayChoice
    };
  }

  return {
    examId: cleanExamId,
    studentId: cleanStudentId,
    shuffleQuestions: shuffleQuestions,
    shuffleChoices: shuffleChoices,
    displayToCanonical: displayToCanonical,
    canonicalToDisplay: canonicalToDisplay,
    choicePlansByCanonical: choicePlansByCanonical
  };
}

function formatIncidentQuestionLabel(examObj, studentId, displayQuestionNumber) {
  const dispQ = Number(displayQuestionNumber || 0);
  if (!dispQ || dispQ < 1) return "";
  const plan = buildStudentExamPlan(examObj, studentId);
  const displayIdx = dispQ - 1;
  const canonIdx = (displayIdx >= 0 && displayIdx < plan.displayToCanonical.length)
    ? plan.displayToCanonical[displayIdx]
    : displayIdx;
  const canonQ = canonIdx + 1;
  if (plan.shuffleQuestions && canonQ !== dispQ) {
    return "ข้อ " + canonQ + " (จอนร. ข้อ " + dispQ + ")";
  }
  return "ข้อ " + canonQ;
}

function normalizeSubmissionToCanonical(examObj, studentId, payload) {
  const questions = Array.isArray(examObj && examObj.questions) ? examObj.questions : [];
  const plan = buildStudentExamPlan(examObj, studentId);
  const hasAnyShuffle = plan.shuffleQuestions || plan.shuffleChoices;

  const rawAnswers = (payload && payload.answers) || {};
  const canonicalAnswers = {};
  const ansKeys = Object.keys(rawAnswers);
  for (let k = 0; k < ansKeys.length; k++) {
    const key = ansKeys[k];
    const displayIdx = parseInt(key, 10);
    if (isNaN(displayIdx) || displayIdx < 0 || displayIdx >= questions.length) {
      canonicalAnswers[key] = rawAnswers[key];
      continue;
    }
    const canonIdx = plan.displayToCanonical[displayIdx];
    const q = questions[canonIdx];
    const rawAns = rawAnswers[key] || {};

    if (q && q.type === "mcq") {
      const cPlan = plan.choicePlansByCanonical[canonIdx];
      const displayChoiceId = String(rawAns.choiceId || "").trim();
      const canonicalChoiceId = (displayChoiceId && cPlan && cPlan.displayToCanonicalChoice[displayChoiceId])
        ? cPlan.displayToCanonicalChoice[displayChoiceId]
        : displayChoiceId;

      const normalizedAns = Object.assign({}, rawAns, { choiceId: canonicalChoiceId });
      if (hasAnyShuffle) {
        normalizedAns.displayQuestionNumber = displayIdx + 1;
        if (displayChoiceId) {
          normalizedAns.displayChoiceId = displayChoiceId;
        }
      }
      canonicalAnswers[canonIdx] = normalizedAns;
    } else {
      canonicalAnswers[canonIdx] = Object.assign({}, rawAns);
    }
  }

  const rawCanvas = (payload && payload.canvasImages) || {};
  const canonicalCanvasImages = {};
  const canvasKeys = Object.keys(rawCanvas);
  for (let k = 0; k < canvasKeys.length; k++) {
    const key = canvasKeys[k];
    const displayIdx = parseInt(key, 10);
    if (isNaN(displayIdx) || displayIdx < 0 || displayIdx >= questions.length) {
      canonicalCanvasImages[key] = rawCanvas[key];
      continue;
    }
    const canonIdx = plan.displayToCanonical[displayIdx];
    canonicalCanvasImages[canonIdx] = rawCanvas[key];
  }

  const rawIncidents = Array.isArray(payload && payload.incidentLogs) ? payload.incidentLogs : [];
  const canonicalIncidentLogs = rawIncidents.map(inc => {
    const dispQ = Number((inc && inc.question) || 0);
    const displayIdx = dispQ - 1;
    const canonIdx = (displayIdx >= 0 && displayIdx < plan.displayToCanonical.length)
      ? plan.displayToCanonical[displayIdx]
      : displayIdx;
    const canonQ = dispQ > 0 ? canonIdx + 1 : dispQ;
    const questionLabel = dispQ > 0 ? formatIncidentQuestionLabel(examObj, studentId, dispQ) : "";
    const out = Object.assign({}, inc, { question: canonQ });
    if (questionLabel) out.questionLabel = questionLabel;
    if (plan.shuffleQuestions && dispQ > 0 && canonQ !== dispQ) {
      out.displayQuestion = dispQ;
    }
    return out;
  });

  return {
    plan: plan,
    answers: canonicalAnswers,
    canvasImages: canonicalCanvasImages,
    incidentLogs: canonicalIncidentLogs
  };
}

function sanitizeExamForStudent(examObj, studentId) {
  const rawQuestions = examObj.questions || [];
  const plan = buildStudentExamPlan(examObj, studentId || "");
  const questions = plan.displayToCanonical.map((canonIdx, displayIdx) => {
    const q = rawQuestions[canonIdx] || {};
    const cleanQ = {
      id: displayIdx + 1,
      type: q.type === "mcq" ? "mcq" : "constructed",
      points: Number(q.points || 0),
      isPisa: Boolean(q.isPisa),
      promptHtml: String(q.promptHtml || "")
    };
    if (q.title) cleanQ.title = String(q.title);
    if (cleanQ.type === "mcq") {
      const cPlan = plan.choicePlansByCanonical[canonIdx];
      cleanQ.choices = cPlan
        ? cPlan.studentChoices.map(ch => ({ id: ch.id, label: ch.label }))
        : (q.choices || []).map(ch => ({ id: String(ch.id || ""), label: String(ch.label || "") }));
    } else {
      if (q.answerHint) cleanQ.answerHint = String(q.answerHint);
      cleanQ.requiresCanvas = q.requiresCanvas !== false;
    }
    return cleanQ;
  });
  return {
    id: String(examObj.id || ""),
    title: String(examObj.title || examObj.id || ""),
    subject: String(examObj.subject || ""),
    durationSeconds: Number(examObj.durationSeconds || 3000),
    totalPoints: Math.round(
      Number(
        examObj.totalPoints !== undefined && examObj.totalPoints !== null && examObj.totalPoints !== ""
          ? examObj.totalPoints
          : questions.reduce((s, q) => s + Number(q.points || 0), 0)
      ) * 100
    ) / 100,
    shuffleQuestions: plan.shuffleQuestions,
    shuffleChoices: plan.shuffleChoices,
    questions: questions
  };
}

function gradeMcqOnServer(examObj, answers) {
  if (!examObj || !Array.isArray(examObj.questions)) return 0;
  let score = 0;
  const ansMap = answers || {};
  for (let i = 0; i < examObj.questions.length; i++) {
    const q = examObj.questions[i];
    if (q && q.type === "mcq" && q.correctChoice) {
      const a = ansMap[i] || ansMap[String(i)] || {};
      if (String(a.choiceId || "").trim() === String(q.correctChoice).trim()) {
        score += Number(q.points || 0);
      }
    }
  }
  return Math.round(score * 100) / 100;
}

function handleLookupStudentExams(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  const cfgSheet = ss.getSheetByName(SHEET_CONFIG);

  const studentId = String(data.studentId || "").trim();
  if (!studentId) {
    return jsonResponse({ ok: false, error: "กรุณากรอกรหัสประจำตัวนักเรียน" });
  }
  if (!rosterSheet) {
    return jsonResponse({ ok: false, error: "ไม่พบชีตรายชื่อนักเรียน" });
  }

  const rRows = rosterSheet.getDataRange().getValues();
  let studentRoom = "";
  let submittedExams = [];
  let foundStudent = false;
  for (let i = 1; i < rRows.length; i++) {
    if (String(rRows[i][0] || "").trim() === studentId) {
      foundStudent = true;
      studentRoom = extractRoomName(rRows[i][2]);
      submittedExams = parseSubmittedExamIds(rRows[i][5]);
      break;
    }
  }
  if (!foundStudent) {
    return jsonResponse({
      ok: false,
      error: "ไม่พบรหัสประจำตัว " + studentId + " ในรายชื่อนักเรียน กรุณาตรวจสอบอีกครั้ง"
    });
  }

  const exams = [];
  if (cfgSheet) {
    const cfgRows = cfgSheet.getDataRange().getValues();
    for (let i = 1; i < cfgRows.length; i++) {
      const r = cfgRows[i];
      const id = String(r[0] || "").trim();
      if (!id) continue;
      const upper = id.toUpperCase();
      if (upper === "MASTER_PIN" || upper === "MASTER PIN" || upper === "รหัสปลดล็อก" || upper === "PROCTOR_PIN") continue;

      const isOpen = !(r[2] === false || String(r[2]).toUpperCase() === "FALSE");
      if (!isOpen) continue;

      const allowedRooms = parseAllowedRooms(r[8]);
      if (!isRoomAllowed(allowedRooms, studentRoom)) continue;

      const fileId = String(r[4] || "").trim();
      let title = String(r[5] || "").trim();
      let subject = String(r[6] || "").trim();
      let durationMinutes = Number(r[7] || 0);
      if (!title || !subject || !durationMinutes) {
        const loaded = loadExamObject(cfgSheet, id, i + 1, fileId);
        if (loaded && loaded.examObj) {
          if (!title) title = String(loaded.examObj.title || id);
          if (!subject) subject = String(loaded.examObj.subject || "");
          if (!durationMinutes && loaded.examObj.durationSeconds) {
            durationMinutes = Math.round(Number(loaded.examObj.durationSeconds) / 60);
          }
        }
      }

      exams.push({
        id: id,
        title: title || id,
        subject: subject || "",
        durationSeconds: (durationMinutes > 0 ? durationMinutes : 50) * 60,
        alreadySubmitted: submittedExams.indexOf(id) !== -1
      });
    }
  }

  // คืนเฉพาะห้องเรียนและรายการชุดข้อสอบของห้องนั้น (ยังไม่คืนชื่อ-นามสกุลจนกว่าจะกรอก Exam PIN ผ่าน)
  return jsonResponse({
    ok: true,
    studentId: studentId,
    roomName: studentRoom || "-",
    exams: exams
  });
}

function handleGetExamCatalog(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cfgSheet = ss.getSheetByName(SHEET_CONFIG);
  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  const isTeacher = Boolean(data.teacherPin);
  if (isTeacher) {
    const auth = verifyTeacherAccess(ss, data.teacherPin);
    if (!auth.ok) return jsonResponse(auth);
  }
  const availableRooms = isTeacher ? collectRosterRooms(rosterSheet) : undefined;
  if (!cfgSheet) {
    return jsonResponse({
      ok: true,
      exams: [],
      availableRooms: availableRooms,
      examSets: isTeacher ? {} : undefined
    });
  }

  const rows = cfgSheet.getDataRange().getValues();
  const exams = [];
  const examSets = {};

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const id = String(r[0] || "").trim();
    if (!id) continue;
    // Skip legacy MASTER_PIN helper row if present
    const upper = id.toUpperCase();
    if (upper === "MASTER_PIN" || upper === "MASTER PIN" || upper === "รหัสปลดล็อก" || upper === "PROCTOR_PIN") continue;

    const isOpen = !(r[2] === false || String(r[2]).toUpperCase() === "FALSE");
    if (!isTeacher && !isOpen) continue;

    const fileId = String(r[4] || "").trim();
    let title = String(r[5] || "").trim();
    let subject = String(r[6] || "").trim();
    let durationMinutes = Number(r[7] || 0);
    const allowedRooms = parseAllowedRooms(r[8]);
    let loaded = null;

    if (!title || !subject || !durationMinutes || (isTeacher && data.includeExamSets)) {
      loaded = loadExamObject(cfgSheet, id, i + 1, fileId);
      if (loaded && loaded.examObj) {
        if (!title) title = String(loaded.examObj.title || id);
        if (!subject) subject = String(loaded.examObj.subject || "");
        if (!durationMinutes && loaded.examObj.durationSeconds) {
          durationMinutes = Math.round(Number(loaded.examObj.durationSeconds) / 60);
        }
        if (isTeacher && data.includeExamSets) {
          examSets[id] = loaded.examObj;
        }
      }
    }

    const item = {
      id: id,
      title: title || id,
      subject: subject || "",
      durationSeconds: (durationMinutes > 0 ? durationMinutes : 50) * 60,
      durationMinutes: durationMinutes > 0 ? durationMinutes : 50,
      isOpen: isOpen,
      allowedRooms: allowedRooms
    };

    if (isTeacher) {
      item.examPin = String(r[1] || "").trim();
      item.proctorPin = String(r[3] || "").trim();
      item.driveFileId = (loaded && loaded.file ? loaded.file.getId() : fileId) || "";
      item.hasDriveFile = Boolean(item.driveFileId);
      item.shuffleQuestions = Boolean(loaded && loaded.examObj && loaded.examObj.shuffleQuestions);
      item.shuffleChoices = Boolean(loaded && loaded.examObj && loaded.examObj.shuffleChoices);
    }

    exams.push(item);
  }

  const out = { ok: true, exams: exams };
  if (isTeacher) {
    out.availableRooms = availableRooms;
    if (data.includeExamSets) {
      out.examSets = examSets;
    }
  }
  return jsonResponse(out);
}

function handleSaveExamSet(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);

  let cfgSheet = ss.getSheetByName(SHEET_CONFIG);
  if (!cfgSheet) {
    initialSetup();
    cfgSheet = ss.getSheetByName(SHEET_CONFIG);
  }
  ensureConfigColumns(cfgSheet);

  const examId = String(data.examId || "").trim();
  if (!examId || !/^[a-zA-Z0-9_-]+$/.test(examId)) {
    return jsonResponse({ ok: false, error: "รหัสชุดข้อสอบ (examId) ต้องใช้เฉพาะตัวอักษรภาษาอังกฤษ ตัวเลข _ หรือ - เท่านั้น" });
  }

  const examPin = String(data.examPin || "").trim();
  const proctorPin = String(data.proctorPin || "").trim();
  const isOpen = data.isOpen !== false && String(data.isOpen).toUpperCase() !== "FALSE";
  let title = String(data.title || "").trim();
  let subject = String(data.subject || "").trim();
  let durationMinutes = Number(data.durationMinutes || 0);

  const rows = cfgSheet.getDataRange().getValues();
  let targetRowIdx = -1;
  let existingFileId = "";
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || "").trim() === examId) {
      targetRowIdx = i + 1;
      existingFileId = String(rows[i][4] || "").trim();
      break;
    }
  }

  let savedFileId = existingFileId;
  if (data.examJson) {
    let parsed;
    try {
      parsed = typeof data.examJson === "string" ? JSON.parse(data.examJson) : data.examJson;
    } catch (e) {
      return jsonResponse({ ok: false, error: "รูปแบบไฟล์ JSON ไม่ถูกต้อง: " + e.toString() });
    }
    if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      return jsonResponse({ ok: false, error: "ไฟล์ JSON ต้องมี array ของ questions อย่างน้อย 1 ข้อ" });
    }
    for (let i = 0; i < parsed.questions.length; i++) {
      const q = parsed.questions[i];
      if (!q.promptHtml) {
        return jsonResponse({ ok: false, error: `ข้อที่ ${i + 1} ขาดฟิลด์ promptHtml` });
      }
      if (q.type === "mcq") {
        if (!Array.isArray(q.choices) || q.choices.length < 2 || !q.correctChoice) {
          return jsonResponse({ ok: false, error: `ข้อปรนัยข้อที่ ${i + 1} ต้องมี choices และ correctChoice` });
        }
      }
    }

    parsed.id = examId;
    if (title) parsed.title = title;
    else title = String(parsed.title || examId);

    if (subject) parsed.subject = subject;
    else subject = String(parsed.subject || "");

    if (durationMinutes > 0) parsed.durationSeconds = durationMinutes * 60;
    else if (parsed.durationSeconds) durationMinutes = Math.round(Number(parsed.durationSeconds) / 60);
    else {
      durationMinutes = 50;
      parsed.durationSeconds = 3000;
    }

    parsed.shuffleQuestions = Boolean(parsed.shuffleQuestions);
    parsed.shuffleChoices = Boolean(parsed.shuffleChoices);
    parsed.totalPoints = Math.round(parsed.questions.reduce((s, q) => s + Number(q.points || 0), 0) * 100) / 100;
    const jsonContent = JSON.stringify(parsed, null, 2);

    let file = null;
    if (existingFileId) {
      try {
        file = DriveApp.getFileById(existingFileId);
        file.setName(examId + ".json");
        file.setContent(jsonContent);
      } catch (e) {
        file = null;
      }
    }
    if (!file) {
      const folder = getOrCreateExamBankFolder();
      const existingByName = findFileInFolderRecursive(folder, examId + ".json");
      if (existingByName) {
        file = existingByName;
        file.setContent(jsonContent);
      } else {
        file = folder.createFile(examId + ".json", jsonContent, MimeType.PLAIN_TEXT);
      }
    }
    savedFileId = file.getId();
  }

  if (!savedFileId) {
    const foundExisting = findExamJsonFile(cfgSheet, examId, targetRowIdx, existingFileId);
    if (foundExisting) savedFileId = foundExisting.getId();
  }

  if (!savedFileId) {
    return jsonResponse({ ok: false, error: "กรุณาเลือกอัปโหลดไฟล์ .json ของชุดข้อสอบนี้ด้วยครับ" });
  }

  if (!durationMinutes || durationMinutes <= 0) durationMinutes = 50;
  if (!title) title = examId;

  const allowedRoomsText = formatAllowedRooms(data.allowedRooms);
  const rowValues = [examId, examPin, isOpen, proctorPin, savedFileId, title, subject, durationMinutes, allowedRoomsText];
  if (targetRowIdx > 0) {
    cfgSheet.getRange(targetRowIdx, 1, 1, 9).setValues([rowValues]);
  } else {
    cfgSheet.appendRow(rowValues);
  }
  SpreadsheetApp.flush();
  invalidateExamCache(examId);

  return jsonResponse({
    ok: true,
    examId: examId,
    driveFileId: savedFileId,
    message: `บันทึกชุดข้อสอบ ${examId} และอัปโหลดไฟล์ JSON ลง Google Drive เรียบร้อยแล้ว`
  });
}

function sanitizeDeviceId(rawDeviceId) {
  return String(rawDeviceId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
}

function getOrCreateMainResultFolder() {
  const cache = CacheService.getScriptCache();
  try {
    const cachedId = cache.get("result_root_folder_id");
    if (cachedId) {
      return DriveApp.getFolderById(cachedId);
    }
  } catch (e) {
    // Ignore stale folder ID
  }
  const rootFolders = DriveApp.getFoldersByName(FOLDER_NAME);
  const mainFolder = rootFolders.hasNext() ? rootFolders.next() : DriveApp.createFolder(FOLDER_NAME);
  try {
    cache.put("result_root_folder_id", mainFolder.getId(), 600);
  } catch (e) {
    // Ignore cache write error
  }
  return mainFolder;
}

function findExistingSubmissionId(resSheet, studentId, examId) {
  if (!resSheet || !studentId || !examId) return "";
  const rows = resSheet.getDataRange().getValues();
  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][3] || "").trim() === studentId && String(rows[i][2] || "").trim() === examId) {
      return String(rows[i][0] || "");
    }
  }
  return "";
}

function handleLogin(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cfgSheet = ss.getSheetByName(SHEET_CONFIG);
  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);

  const examId = String(data.examId || "").trim();
  const studentId = String(data.studentId || "").trim();
  const password = String(data.password || "").trim();
  const examPin = String(data.examPin || "").trim();
  const cleanDeviceId = sanitizeDeviceId(data.deviceId);

  if (!examId) {
    return jsonResponse({ ok: false, error: "กรุณาเลือกชุดข้อสอบ" });
  }

  let foundRowIdx = -1;
  let foundFileId = "";
  let allowedRooms = ["ALL"];

  // ตรวจสอบ Exam PIN และสิทธิ์ห้องเรียนที่กำหนด (Read-only outside lock)
  if (cfgSheet) {
    const cfgRows = cfgSheet.getDataRange().getValues();
    let foundExam = null;
    for (let i = 1; i < cfgRows.length; i++) {
      if (String(cfgRows[i][0]).trim() === examId) {
        foundExam = cfgRows[i];
        foundRowIdx = i + 1;
        foundFileId = String(cfgRows[i][4] || "").trim();
        allowedRooms = parseAllowedRooms(cfgRows[i][8]);
        break;
      }
    }
    if (!foundExam) {
      return jsonResponse({ ok: false, error: `ไม่พบรหัสชุดข้อสอบ "${examId}" ในชีต "${SHEET_CONFIG}"` });
    }
    if (foundExam[2] === false || String(foundExam[2]).toUpperCase() === "FALSE") {
      return jsonResponse({ ok: false, error: "ชุดข้อสอบนี้ยังไม่เปิดให้เข้าสอบ" });
    }
    if (String(foundExam[1]).trim() !== examPin) {
      return jsonResponse({ ok: false, error: "รหัสเข้าสอบ (Exam PIN) ไม่ถูกต้อง" });
    }
  }

  // ตรวจสอบรหัสปลดล็อกหน้าจอสอบ (Proctor Unlock PIN) ก่อนสร้างเซสชัน (Fail-Closed: ไม่มี 9999)
  const proctorPin = getProctorUnlockPinFromSheet(cfgSheet, examId);
  if (!proctorPin) {
    return jsonResponse({
      ok: false,
      error: `ยังไม่ได้ตั้งค่ารหัสปลดล็อกหน้าจอสอบ (Proctor PIN) ในชีต "${SHEET_CONFIG}" คอลัมน์ D กรุณาติดต่อครูผู้สอน`
    });
  }

  // โหลดข้อสอบจาก Cache / Google Drive ก่อนเข้า Lock เพื่อไม่ให้ขวางคิวเครื่องอื่น
  const loadedExam = loadExamObject(cfgSheet, examId, foundRowIdx, foundFileId);
  if (!loadedExam || !loadedExam.examObj) {
    return jsonResponse({
      ok: false,
      error: `ไม่พบไฟล์ข้อสอบ JSON สำหรับชุด "${examId}" ใน Google Drive กรุณาแจ้งครูผู้สอนอัปโหลดข้อสอบก่อน`
    });
  }

  const devSegment = cleanDeviceId ? ("|dev_" + cleanDeviceId) : "";
  const newToken = examId + devSegment + "|tok_" + studentId + "_" + new Date().getTime();
  let studentInfo = {
    id: studentId,
    name: data.studentName || ("นักเรียน " + studentId),
    classroom: data.classroom || "-"
  };

  // ใช้ ScriptLock เฉพาะช่วงตรวจสอบ+เขียน Session Token เพื่อป้องกันเข้าพร้อมกันแล้วค้าง/ชนกัน
  if (rosterSheet) {
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(15000);
    } catch (lockErr) {
      return jsonResponse({ ok: false, error: "ระบบกำลังหนาแน่น กรุณากดเข้าสู่ห้องสอบอีกครั้ง" });
    }
    try {
      const rRows = rosterSheet.getDataRange().getValues();
      let rowIdx = -1;
      let reclaimingSameExam = false;
      for (let i = 1; i < rRows.length; i++) {
        if (String(rRows[i][0]).trim() === studentId) {
          rowIdx = i + 1;
          const expectedPass = String(rRows[i][3] || "").trim();
          if (expectedPass && expectedPass !== password) {
            return jsonResponse({ ok: false, error: "รหัสผ่านนักเรียนไม่ถูกต้อง" });
          }
          studentInfo.name = String(rRows[i][1] || "").trim() || studentInfo.name;
          studentInfo.classroom = String(rRows[i][2] || "").trim() || studentInfo.classroom;

          // 0. ตรวจสอบสิทธิ์เข้าสอบของห้องเรียน
          const studentRoom = extractRoomName(studentInfo.classroom);
          if (!isRoomAllowed(allowedRooms, studentRoom)) {
            return jsonResponse({
              ok: false,
              error: `ชุดข้อสอบ ${examId} ไม่ได้เปิดให้ห้อง ${studentRoom || '-'} เข้าสอบ`
            });
          }

          // 1. ตรวจสอบการส่งข้อสอบซ้ำเฉพาะชุดข้อสอบ (examId) ที่กำลังจะเข้าสอบ
          const submittedExams = parseSubmittedExamIds(rRows[i][5]);
          if (submittedExams.indexOf(examId) !== -1) {
            return jsonResponse({
              ok: false,
              error: `นักเรียนรหัสนี้ได้ส่งข้อสอบชุด ${examId} เรียบร้อยแล้ว ไม่อนุญาตให้เข้าสอบซ้ำ`
            });
          }

          // 2. ตรวจสอบ Single Active Session พร้อมอนุญาตให้เครื่องเดิม (deviceId ตรงกัน + ชุดข้อสอบเดียวกัน) กู้คืนเซสชันตัวเองได้
          const activeInfo = parseActiveSessionToken(rRows[i][4]);
          const sameSession = Boolean(data.sessionToken && activeInfo.raw === data.sessionToken);
          const sameExam = Boolean(!activeInfo.examId || activeInfo.examId === examId);
          const sameDevice = Boolean(cleanDeviceId && activeInfo.deviceId && activeInfo.deviceId === cleanDeviceId && sameExam);
          if (activeInfo.isOnline && !sameSession && !sameDevice) {
            return jsonResponse({
              ok: false,
              code: "SESSION_ACTIVE_ON_ANOTHER_DEVICE",
              error: "รหัสประจำตัวนี้กำลังเข้าสอบอยู่ในอุปกรณ์อื่นแล้ว ไม่อนุญาตให้ล็อกอินซ้อน (หากต้องการเปลี่ยนเครื่อง กรุณาแจ้งครูผู้คุมสอบ)"
            });
          }
          reclaimingSameExam = Boolean(activeInfo.isOnline && (sameSession || sameDevice));
          break;
        }
      }

      if (rowIdx > 0) {
        rosterSheet.getRange(rowIdx, 5).setValue(newToken);
        SpreadsheetApp.flush();
        if (!reclaimingSameExam) {
          clearLiveProctoringCache(studentId);
        }
      } else {
        return jsonResponse({
          ok: false,
          error: "ไม่พบรหัสประจำตัว " + studentId + " ในรายชื่อนักเรียน กรุณาตรวจสอบรหัสประจำตัวให้ถูกต้อง"
        });
      }
    } finally {
      lock.releaseLock();
    }
  }

  // แปลง Proctor Unlock PIN จากชีตเป็น SHA-256 Hash สำหรับปลดล็อกเครื่องสอบแบบออฟไลน์
  const rawHash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, proctorPin, Utilities.Charset.UTF_8);
  const masterPinHash = rawHash.map(b => (b < 0 ? b + 256 : b).toString(16).padStart(2, '0')).join('');

  return jsonResponse({
    ok: true,
    sessionToken: newToken,
    student: studentInfo,
    masterPinHash: masterPinHash,
    examSet: sanitizeExamForStudent(loadedExam.examObj, studentId)
  });
}

function handleSubmitExam(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cfgSheet = ss.getSheetByName(SHEET_CONFIG);
  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  let resSheet = ss.getSheetByName(SHEET_RESULTS);
  if (!resSheet) {
    initialSetup();
    resSheet = ss.getSheetByName(SHEET_RESULTS);
  }

  const student = data.student || {};
  const studentId = String(student.id || "").trim();
  const submitExamId = String(data.examId || "quiz_m4_1").trim() || "quiz_m4_1";

  // เฟส 1 (Short Lock): ตรวจ Single Active Session และตรวจการส่งซ้ำก่อนอัปโหลดไฟล์ Drive
  const preLock = LockService.getScriptLock();
  try {
    preLock.waitLock(15000);
  } catch (e) {
    return jsonResponse({ ok: false, error: "ระบบกำลังบันทึกการส่งข้อสอบจำนวนมาก กรุณากดลองส่งอีกครั้ง" });
  }
  try {
    if (rosterSheet && studentId) {
      ensureRosterSubmittedColumn(rosterSheet);
      const rRows = rosterSheet.getDataRange().getValues();
      for (let i = 1; i < rRows.length; i++) {
        if (String(rRows[i][0]).trim() === studentId) {
          const submittedList = parseSubmittedExamIds(rRows[i][5]);
          if (submittedList.indexOf(submitExamId) !== -1) {
            const existingSubId = findExistingSubmissionId(resSheet, studentId, submitExamId);
            return jsonResponse({
              ok: true,
              duplicatePrevented: true,
              submissionId: existingSubId || ("sub_dup_" + studentId),
              message: "ระบบได้รับข้อสอบชุดนี้เรียบร้อยแล้ว (ป้องกันการส่งซ้ำ)"
            });
          }
          const activeToken = String(rRows[i][4] || "").trim();
          if (data.sessionToken && activeToken && activeToken !== data.sessionToken) {
            return jsonResponse({
              ok: false,
              code: "SESSION_INVALIDATED",
              error: "บัญชีนี้ถูกเข้าสู่ระบบจากอุปกรณ์อื่นแล้ว (Single Active Session)"
            });
          }
          break;
        }
      }
    }
  } finally {
    preLock.releaseLock();
  }

  // โหลดชุดข้อสอบต้นฉบับเพื่อแปลงคำตอบ กระดาษทด และประวัติหลุดจอกลับเป็นลำดับต้นฉบับ (Canonical) ก่อนอัปโหลด Drive และตรวจคะแนน
  let submitFileId = "";
  let submitRowIdx = -1;
  if (cfgSheet && submitExamId) {
    const cfgRows = cfgSheet.getDataRange().getValues();
    for (let i = 1; i < cfgRows.length; i++) {
      if (String(cfgRows[i][0] || "").trim() === submitExamId) {
        submitRowIdx = i + 1;
        submitFileId = String(cfgRows[i][4] || "").trim();
        break;
      }
    }
  }
  const loadedForGrading = submitExamId ? loadExamObject(cfgSheet, submitExamId, submitRowIdx, submitFileId) : null;
  const normalizedSub = loadedForGrading
    ? normalizeSubmissionToCanonical(loadedForGrading.examObj, studentId, {
        answers: data.answers || {},
        canvasImages: data.canvasImages || {},
        incidentLogs: data.incidentLogs || []
      })
    : {
        answers: data.answers || {},
        canvasImages: data.canvasImages || {},
        incidentLogs: data.incidentLogs || []
      };

  // จัดการโฟลเดอร์ Google Drive และตรวจปรนัยแบบขนาน (ไม่ถือ Lock เพื่อไม่ให้ค้างเมื่อส่งพร้อมกันทั้งห้อง)
  const mainFolder = getOrCreateMainResultFolder();
  const studentFolderName = `${submitExamId}_${studentId}_${student.name}_${new Date().getTime()}`;
  const studentFolder = mainFolder.createFolder(studentFolderName);

  const canvasImages = normalizedSub.canvasImages || {};
  const imageFileIds = {};
  for (let qIdx in canvasImages) {
    const dataUrl = canvasImages[qIdx];
    if (dataUrl && dataUrl.indexOf("data:image/png;base64,") === 0) {
      const base64Data = dataUrl.split(",")[1];
      const decoded = Utilities.base64Decode(base64Data);
      const blob = Utilities.newBlob(decoded, "image/png", `ข้อ_${parseInt(qIdx, 10) + 1}.png`);
      const file = studentFolder.createFile(blob);
      imageFileIds[qIdx] = file.getId();
    }
  }

  const submissionId = "sub_" + new Date().getTime() + "_" + studentId;
  const incidents = normalizedSub.incidentLogs || [];
  const incidentStr = incidents.map(inc => `[${inc.time}] ${inc.questionLabel || ("ข้อ " + inc.question)}: ${inc.reason}`).join("\n");

  const mcqScore = loadedForGrading ? gradeMcqOnServer(loadedForGrading.examObj, normalizedSub.answers) : 0;

  // เฟส 2 (Short Lock): ยืนยันไม่มีการส่งซ้ำระหว่างอัปโหลด Drive แล้วค่อยเขียนลงชีตพร้อมกัน
  const commitLock = LockService.getScriptLock();
  try {
    commitLock.waitLock(20000);
  } catch (e) {
    try { studentFolder.setTrashed(true); } catch (trashErr) {}
    return jsonResponse({ ok: false, error: "ระบบกำลังบันทึกการส่งข้อสอบหนาแน่น กรุณากดลองส่งอีกครั้ง" });
  }
  try {
    if (rosterSheet && studentId) {
      ensureRosterSubmittedColumn(rosterSheet);
      const rRows2 = rosterSheet.getDataRange().getValues();
      for (let i = 1; i < rRows2.length; i++) {
        if (String(rRows2[i][0]).trim() === studentId) {
          const submittedList2 = parseSubmittedExamIds(rRows2[i][5]);
          if (submittedList2.indexOf(submitExamId) !== -1) {
            try { studentFolder.setTrashed(true); } catch (trashErr) {}
            const existingSubId = findExistingSubmissionId(resSheet, studentId, submitExamId);
            return jsonResponse({
              ok: true,
              duplicatePrevented: true,
              submissionId: existingSubId || ("sub_dup_" + studentId),
              message: "ระบบได้รับข้อสอบชุดนี้เรียบร้อยแล้ว (ป้องกันการส่งซ้ำ)"
            });
          }
          break;
        }
      }
    }

    resSheet.appendRow([
      submissionId,
      new Date(),
      submitExamId,
      studentId,
      student.name || "",
      student.classroom || "",
      mcqScore,
      0,
      mcqScore,
      "PENDING_RUBRIC",
      incidents.length,
      incidentStr || "ปกติ",
      studentFolder.getUrl(),
      JSON.stringify(normalizedSub.answers || {}),
      JSON.stringify(imageFileIds),
      "{}",
      "",
      "{}"
    ]);

    clearLiveProctoringCache(studentId);

    if (rosterSheet && studentId) {
      const rRows3 = rosterSheet.getDataRange().getValues();
      for (let i = 1; i < rRows3.length; i++) {
        if (String(rRows3[i][0]).trim() === studentId) {
          const submittedList = parseSubmittedExamIds(rRows3[i][5]);
          submittedList.push(submitExamId);
          rosterSheet.getRange(i + 1, 5, 1, 2).setValues([["", formatSubmittedExamIds(submittedList)]]);
          break;
        }
      }
    }
    SpreadsheetApp.flush();
  } finally {
    commitLock.releaseLock();
  }

  return jsonResponse({
    ok: true,
    submissionId: submissionId,
    driveUrl: studentFolder.getUrl(),
    message: "ส่งข้อสอบและบันทึกรูปลายมือลง Google Drive เรียบร้อยแล้ว"
  });
}

function handleGetSubmissions(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);

  const resSheet = ss.getSheetByName(SHEET_RESULTS);
  if (!resSheet) return jsonResponse({ ok: true, submissions: [] });

  const rows = resSheet.getDataRange().getValues();
  const filterExamId = data.examId ? String(data.examId) : null;
  const includeImages = data.includeImages === true;
  const submissions = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rowExamId = String(row[2]);
    if (filterExamId && rowExamId !== filterExamId) continue;

    const fileIdsMap = safeJsonParse(row[14], {});
    const canvasImagesBase64 = {};
    if (includeImages) {
      for (let qIdx in fileIdsMap) {
        try {
          const file = DriveApp.getFileById(fileIdsMap[qIdx]);
          const b64 = Utilities.base64Encode(file.getBlob().getBytes());
          canvasImagesBase64[qIdx] = "data:image/png;base64," + b64;
        } catch (e) {
          // Ignore missing deleted file
        }
      }
    }

    submissions.push({
      rowNumber: i + 1,
      submissionId: row[0],
      submittedAt: row[1],
      examId: rowExamId,
      student: {
        id: String(row[3]),
        name: String(row[4]),
        classroom: String(row[5])
      },
      mcqScore: Number(row[6] || 0),
      constructedScore: Number(row[7] || 0),
      totalScore: Number(row[8] || 0),
      gradingStatus: String(row[9] || "PENDING_RUBRIC"),
      incidentCount: Number(row[10] || 0),
      incidentText: String(row[11] || ""),
      driveUrl: String(row[12] || ""),
      answers: safeJsonParse(row[13], {}),
      imageFileIds: fileIdsMap,
      canvasImages: canvasImagesBase64,
      rubricScores: safeJsonParse(row[15], {}),
      teacherComment: String(row[16] || ""),
      redPenStrokes: safeJsonParse(row[17], {})
    });
  }

  return jsonResponse({ ok: true, submissions: submissions.reverse() });
}

function handleGetSubmissionImages(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);

  const submissionId = String(data.submissionId || "").trim();
  if (!submissionId) return jsonResponse({ ok: false, error: "ไม่ระบุ submissionId" });

  const resSheet = ss.getSheetByName(SHEET_RESULTS);
  if (!resSheet) return jsonResponse({ ok: false, error: "ไม่พบชีตผลการสอบ" });

  const rows = resSheet.getDataRange().getValues();
  let fileIdsMap = null;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === submissionId) {
      fileIdsMap = safeJsonParse(rows[i][14], {});
      break;
    }
  }
  if (!fileIdsMap) {
    return jsonResponse({ ok: false, error: "ไม่พบรายการส่งข้อสอบ" });
  }

  const filterList = Array.isArray(data.questionIndices) ? data.questionIndices.map(String) : null;
  const canvasImagesBase64 = {};
  for (let qIdx in fileIdsMap) {
    if (filterList && filterList.indexOf(String(qIdx)) === -1) continue;
    try {
      const file = DriveApp.getFileById(fileIdsMap[qIdx]);
      const b64 = Utilities.base64Encode(file.getBlob().getBytes());
      canvasImagesBase64[qIdx] = "data:image/png;base64," + b64;
    } catch (e) {
      // Ignore missing deleted file
    }
  }

  return jsonResponse({
    ok: true,
    submissionId: submissionId,
    canvasImages: canvasImagesBase64
  });
}

function handleSaveGrade(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);

  const resSheet = ss.getSheetByName(SHEET_RESULTS);
  if (!resSheet) return jsonResponse({ ok: false, error: "ไม่พบชีตผลการสอบ" });

  const rows = resSheet.getDataRange().getValues();
  let targetRow = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(data.submissionId)) {
      targetRow = i + 1;
      break;
    }
  }
  if (targetRow === -1) return jsonResponse({ ok: false, error: "ไม่พบรายการส่งข้อสอบ" });

  const rubricScores = data.rubricScores || {};
  let constructedSum = 0;
  for (let k in rubricScores) {
    constructedSum += Number(rubricScores[k] || 0);
  }
  constructedSum = Math.round(constructedSum * 100) / 100;
  const mcqScore = Math.round(Number(rows[targetRow - 1][6] || 0) * 100) / 100;
  const totalScore = Math.round((mcqScore + constructedSum) * 100) / 100;

  // อัปเดตคะแนนและเส้นปากกาแดงเวกเตอร์ในชีต
  ensureResultsRedPenColumn(resSheet);
  resSheet.getRange(targetRow, 8).setValue(constructedSum);
  resSheet.getRange(targetRow, 9).setValue(totalScore);
  resSheet.getRange(targetRow, 10).setValue("GRADED");
  resSheet.getRange(targetRow, 16).setValue(JSON.stringify(rubricScores));
  resSheet.getRange(targetRow, 17).setValue(String(data.teacherComment || ""));
  if (data.redPenStrokes !== undefined) {
    resSheet.getRange(targetRow, 18).setValue(JSON.stringify(data.redPenStrokes || {}));
  }

  // บันทึกภาพที่ครูตรวจปากกาแดงแล้วลง Drive (เขียนทับไฟล์ชื่อเดิม ไม่สร้างซ้ำ)
  const annotatedImages = data.annotatedImages || {};
  const folderUrl = String(rows[targetRow - 1][12] || "");
  if (folderUrl && Object.keys(annotatedImages).length > 0) {
    try {
      const folderIdMatch = folderUrl.match(/[-\w]{25,}/);
      if (folderIdMatch) {
        const folder = DriveApp.getFolderById(folderIdMatch[0]);
        for (let qIdx in annotatedImages) {
          const dataUrl = annotatedImages[qIdx];
          const fileName = `ตรวจแล้ว_ข้อ_${parseInt(qIdx, 10) + 1}.png`;
          const existing = folder.getFilesByName(fileName);
          while (existing.hasNext()) {
            try { existing.next().setTrashed(true); } catch (trashErr) {}
          }
          if (dataUrl && dataUrl.indexOf("data:image/png;base64,") === 0) {
            const base64Data = dataUrl.split(",")[1];
            const decoded = Utilities.base64Decode(base64Data);
            const blob = Utilities.newBlob(decoded, "image/png", fileName);
            folder.createFile(blob);
          }
        }
      }
    } catch (e) {
      // Drive save failure should not fail the score update
    }
  }

  return jsonResponse({ ok: true, constructedScore: constructedSum, totalScore: totalScore });
}

function safeJsonParse(str, fallback) {
  try {
    return str ? JSON.parse(str) : fallback;
  } catch (e) {
    return fallback;
  }
}
