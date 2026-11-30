/**
 * Google Apps Script (GAS) Backend v2.0 สำหรับระบบสอบออนไลน์แบบล็อกดาวน์
 * รองรับ:
 * 1. Login + Single Active Session (ป้องกันล็อกอินซ้อน 2 เครื่อง)
 * 2. บันทึกคำตอบ + ตรวจปรนัย + อัปโหลดภาพลายมือวิธีทำลง Google Drive
 * 3. ดึงข้อมูลและภาพลายมือแบบ Base64 ให้หน้า Teacher Grading (แก้ปัญหา CORS Canvas Tainting)
 * 4. บันทึกคะแนนรูบริกและภาพตรวจปากกาแดงของครูกลับเข้า Sheet & Drive
 */

const FOLDER_NAME = "ระบบสอบออนไลน์_ลายมือวิธีทำ";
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
    cfgSheet.appendRow(["รหัสชุดข้อสอบ (examId)", "รหัสเข้าสอบ (Exam PIN)", "เปิดรับคำตอบ (TRUE/FALSE)", "รหัสปลดล็อกหน้าจอ (Proctor PIN)"]);
    cfgSheet.appendRow(["quiz_m4_1", "", true, ""]);
    cfgSheet.appendRow(["midterm_m4", "", true, ""]);
    cfgSheet.getRange(1, 1, 1, 4).setFontWeight("bold").setBackground("#dbeafe");
  }

  // 2. ชีตรหัสครู (แยกเฉพาะสำหรับการเข้าพอร์ทัลครูและคุมสอบ)
  let teacherSheet = ss.getSheetByName(SHEET_TEACHERS);
  if (!teacherSheet) {
    teacherSheet = ss.insertSheet(SHEET_TEACHERS);
    teacherSheet.appendRow(["รหัสเข้าหน้าครู (Teacher PIN)", "ชื่อครู / หมายเหตุ"]);
    teacherSheet.getRange(1, 1, 1, 2).setFontWeight("bold").setBackground("#ede9fe");
  }

  // 3. รายชื่อนักเรียน & Single Active Session
  let rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  if (!rosterSheet) {
    rosterSheet = ss.insertSheet(SHEET_ROSTER);
    rosterSheet.appendRow(["รหัสประจำตัว", "ชื่อ-นามสกุล", "ห้อง/เลขที่", "รหัสผ่าน (ว่างได้ถ้าใช้เฉพาะ Exam PIN)", "Active Session Token"]);
    rosterSheet.appendRow(["40125", "สมชาย รักเรียน", "ม.4/1 เลขที่ 1", "", ""]);
    rosterSheet.appendRow(["40126", "มานี มีนา", "ม.4/1 เลขที่ 2", "", ""]);
    rosterSheet.getRange(1, 1, 1, 5).setFontWeight("bold").setBackground("#dcfce7");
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
      "ความเห็นครู"
    ];
    resSheet.appendRow(headers);
    resSheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#f1f5f9");
    resSheet.setFrozenRows(1);
  }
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
    if (action === "studentLogout") return handleStudentLogout(data);
    if (action === "checkSession") return handleCheckSession(data);
    if (action === "forceLogoutStudent") return handleForceLogoutStudent(data);
    if (action === "forceLogoutAll") return handleBulkSessionOperation(data, "FORCE_LOGOUT_ACTIVE");
    if (action === "resetAllSessions") return handleBulkSessionOperation(data, "RESET_ALL");
    if (action === "getRosterStatus") return handleGetRosterStatus(data);
    if (action === "submitExam") return handleSubmitExam(data);
    if (action === "verifyTeacherPin") return handleVerifyTeacherPin(data);
    if (action === "resetStudentSession") return handleResetStudentSession(data);
    if (action === "getSubmissions") return handleGetSubmissions(data);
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

  const studentId = String(data.studentId || "").trim();
  const rRows = rosterSheet.getDataRange().getValues();
  for (let i = 1; i < rRows.length; i++) {
    if (String(rRows[i][0]).trim() === studentId) {
      rosterSheet.getRange(i + 1, 5).setValue("");
      return jsonResponse({ ok: true, message: `รีเซ็ตเซสชันของนักเรียนรหัส ${studentId} สำเร็จ สามารถเข้าสู่ระบบใหม่ได้แล้ว` });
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

function handleCheckSession(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  if (!rosterSheet) return jsonResponse({ ok: true, active: true });

  const studentId = String(data.studentId || "").trim();
  const sessionToken = String(data.sessionToken || "").trim();
  const rRows = rosterSheet.getDataRange().getValues();
  for (let i = 1; i < rRows.length; i++) {
    if (String(rRows[i][0]).trim() === studentId) {
      const activeToken = String(rRows[i][4] || "").trim();
      if (!activeToken || activeToken === "LOGGED_OUT" || activeToken !== sessionToken) {
        return jsonResponse({
          ok: false,
          code: "FORCE_LOGOUT",
          error: "เซสชันของคุณสิ้นสุดลงแล้ว หรือครูผู้คุมสอบได้สั่งให้ออกจากระบบ"
        });
      }
      return jsonResponse({ ok: true, active: true });
    }
  }
  return jsonResponse({ ok: true, active: true });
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
      return jsonResponse({ ok: true, message: `สั่งให้ออกจากระบบ (Force Logout) นักเรียนรหัส ${studentId} เรียบร้อยแล้ว` });
    }
  }
  return jsonResponse({ ok: false, error: "ไม่พบรหัสประจำตัว " + studentId + " ในรายชื่อนักเรียน" });
}

/**
 * ดำเนินการกับ Token ในชีต "รายชื่อนักเรียน" แบบกลุ่ม (กรองตามห้องได้)
 * @param {string} mode - 'FORCE_LOGOUT_ACTIVE' (เฉพาะ tok_...) หรือ 'RESET_ALL' (ล้างทุกค่า รวมถึง SUBMITTED)
 */
function handleBulkSessionOperation(data, mode) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);

  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  if (!rosterSheet) return jsonResponse({ ok: false, error: "ไม่พบชีตรายชื่อนักเรียน" });

  const roomFilter = String(data.classroomFilter || "").trim();
  const rRows = rosterSheet.getDataRange().getValues();
  if (rRows.length <= 1) {
    return jsonResponse({ ok: true, affectedCount: 0, message: "ไม่มีรายชื่อนักเรียนในชีต" });
  }

  let affectedCount = 0;
  for (let i = 1; i < rRows.length; i++) {
    const sId = String(rRows[i][0] || "").trim();
    if (!sId) continue;

    if (roomFilter && roomFilter !== "ALL") {
      if (extractRoomName(rRows[i][2]) !== roomFilter) continue;
    }

    const token = String(rRows[i][4] || "").trim();
    if (!token) continue;

    if (mode === "FORCE_LOGOUT_ACTIVE") {
      if (token.indexOf("tok_") === 0) {
        rRows[i][4] = "";
        affectedCount++;
      }
    } else if (mode === "RESET_ALL") {
      rRows[i][4] = "";
      affectedCount++;
    }
  }

  if (affectedCount > 0) {
    const tokenColValues = rRows.slice(1).map(row => [row[4]]);
    rosterSheet.getRange(2, 5, tokenColValues.length, 1).setValues(tokenColValues);
  }

  const scopeLabel = roomFilter && roomFilter !== "ALL" ? `ห้อง ${roomFilter}` : "ทั้งหมดทั้งชีต";
  const actionLabel = mode === "FORCE_LOGOUT_ACTIVE" ? "สั่งล็อกเอาต์นักเรียนที่กำลังสอบ" : "ล้างเซสชันทั้งหมด";
  return jsonResponse({
    ok: true,
    affectedCount: affectedCount,
    message: `${actionLabel} (${scopeLabel}) เรียบร้อยแล้ว จำนวน ${affectedCount} คน`
  });
}

function handleGetRosterStatus(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const auth = verifyTeacherAccess(ss, data.teacherPin);
  if (!auth.ok) return jsonResponse(auth);

  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  if (!rosterSheet) return jsonResponse({ ok: true, students: [] });

  const rRows = rosterSheet.getDataRange().getValues();
  const list = [];
  for (let i = 1; i < rRows.length; i++) {
    const sId = String(rRows[i][0] || "").trim();
    if (!sId) continue;
    const rawClassroom = String(rRows[i][2] || "");
    const token = String(rRows[i][4] || "").trim();
    let status = "ยังไม่เข้าสอบ";
    let isOnline = false;
    if (token === "SUBMITTED") {
      status = "ส่งข้อสอบแล้ว";
    } else if (token.indexOf("tok_") === 0) {
      status = "กำลังสอบอยู่";
      isOnline = true;
    }

    list.push({
      studentId: sId,
      name: String(rRows[i][1] || ""),
      classroom: rawClassroom,
      roomName: extractRoomName(rawClassroom),
      status: status,
      isOnline: isOnline
    });
  }
  return jsonResponse({ ok: true, students: list });
}

function handleLogin(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cfgSheet = ss.getSheetByName(SHEET_CONFIG);
  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);

  const examId = String(data.examId || "quiz_m4_1").trim();
  const studentId = String(data.studentId || "").trim();
  const password = String(data.password || "").trim();
  const examPin = String(data.examPin || "").trim();

  // ตรวจสอบ Exam PIN
  if (cfgSheet) {
    const cfgRows = cfgSheet.getDataRange().getValues();
    let foundExam = null;
    for (let i = 1; i < cfgRows.length; i++) {
      if (String(cfgRows[i][0]).trim() === examId) {
        foundExam = cfgRows[i];
        break;
      }
    }
    if (foundExam) {
      if (foundExam[2] === false || String(foundExam[2]).toUpperCase() === "FALSE") {
        return jsonResponse({ ok: false, error: "ชุดข้อสอบนี้ยังไม่เปิดให้เข้าสอบ" });
      }
      if (String(foundExam[1]).trim() !== examPin) {
        return jsonResponse({ ok: false, error: "รหัสเข้าสอบ (Exam PIN) ไม่ถูกต้อง" });
      }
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

  const newToken = "tok_" + studentId + "_" + new Date().getTime();
  let studentInfo = {
    id: studentId,
    name: data.studentName || ("นักเรียน " + studentId),
    classroom: data.classroom || "-"
  };

  // ตรวจสอบรายชื่อ & บันทึก Session Token ใหม่ (Single Active Session)
  if (rosterSheet) {
    const rRows = rosterSheet.getDataRange().getValues();
    let rowIdx = -1;
    for (let i = 1; i < rRows.length; i++) {
      if (String(rRows[i][0]).trim() === studentId) {
        rowIdx = i + 1;
        const expectedPass = String(rRows[i][3] || "").trim();
        if (expectedPass && expectedPass !== password) {
          return jsonResponse({ ok: false, error: "รหัสผ่านนักเรียนไม่ถูกต้อง" });
        }
        studentInfo.name = String(rRows[i][1] || "").trim() || studentInfo.name;
        studentInfo.classroom = String(rRows[i][2] || "").trim() || studentInfo.classroom;

        // ตรวจสอบ Single Active Session
        const existingToken = String(rRows[i][4] || "").trim();
        if (existingToken === "SUBMITTED") {
          return jsonResponse({ ok: false, error: "นักเรียนรหัสนี้ได้ส่งข้อสอบเรียบร้อยแล้ว ไม่อนุญาตให้เข้าสอบซ้ำ" });
        }
        if (existingToken && (!data.sessionToken || existingToken !== data.sessionToken)) {
          return jsonResponse({
            ok: false,
            code: "SESSION_ACTIVE_ON_ANOTHER_DEVICE",
            error: "รหัสประจำตัวนี้กำลังเข้าสอบอยู่ในอุปกรณ์อื่นแล้ว ไม่อนุญาตให้ล็อกอินซ้อน (หากต้องการเปลี่ยนเครื่อง กรุณาแจ้งครูผู้คุมสอบ)"
          });
        }
        break;
      }
    }

    if (rowIdx > 0) {
      rosterSheet.getRange(rowIdx, 5).setValue(newToken);
    } else {
      return jsonResponse({
        ok: false,
        error: "ไม่พบรหัสประจำตัว " + studentId + " ในรายชื่อนักเรียน กรุณาตรวจสอบรหัสประจำตัวให้ถูกต้อง"
      });
    }
  }

  // แปลง Proctor Unlock PIN จากชีตเป็น SHA-256 Hash สำหรับปลดล็อกเครื่องสอบแบบออฟไลน์
  const rawHash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, proctorPin, Utilities.Charset.UTF_8);
  const masterPinHash = rawHash.map(b => (b < 0 ? b + 256 : b).toString(16).padStart(2, '0')).join('');

  return jsonResponse({
    ok: true,
    sessionToken: newToken,
    student: studentInfo,
    masterPinHash: masterPinHash
  });
}

function handleSubmitExam(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rosterSheet = ss.getSheetByName(SHEET_ROSTER);
  let resSheet = ss.getSheetByName(SHEET_RESULTS);
  if (!resSheet) {
    initialSetup();
    resSheet = ss.getSheetByName(SHEET_RESULTS);
  }

  const student = data.student || {};
  const studentId = String(student.id || "").trim();

  // ตรวจสอบ Single Active Session
  if (rosterSheet && data.sessionToken) {
    const rRows = rosterSheet.getDataRange().getValues();
    for (let i = 1; i < rRows.length; i++) {
      if (String(rRows[i][0]).trim() === studentId) {
        const activeToken = String(rRows[i][4] || "").trim();
        if (activeToken && activeToken !== data.sessionToken) {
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

  // จัดการโฟลเดอร์ Google Drive
  const rootFolders = DriveApp.getFoldersByName(FOLDER_NAME);
  const mainFolder = rootFolders.hasNext() ? rootFolders.next() : DriveApp.createFolder(FOLDER_NAME);
  const studentFolderName = `${data.examId}_${studentId}_${student.name}_${new Date().getTime()}`;
  const studentFolder = mainFolder.createFolder(studentFolderName);

  // บันทึกรูปลายมือแต่ละข้อเป็น PNG และเก็บ File ID
  const canvasImages = data.canvasImages || {};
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
  const incidents = data.incidentLogs || [];
  const incidentStr = incidents.map(inc => `[${inc.time}] ข้อ ${inc.question}: ${inc.reason}`).join("\n");
  const mcqScore = Number(data.mcqScore || 0);

  resSheet.appendRow([
    submissionId,
    new Date(),
    data.examId || "quiz_m4_1",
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
    JSON.stringify(data.answers || {}),
    JSON.stringify(imageFileIds),
    "{}",
    ""
  ]);

  // บันทึกสถานะว่าส่งแล้วลงในชีตรายชื่อนักเรียน เพื่อป้องกันการเข้าสอบซ้ำ
  if (rosterSheet && studentId) {
    const rRows = rosterSheet.getDataRange().getValues();
    for (let i = 1; i < rRows.length; i++) {
      if (String(rRows[i][0]).trim() === studentId) {
        rosterSheet.getRange(i + 1, 5).setValue("SUBMITTED");
        break;
      }
    }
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
  const submissions = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rowExamId = String(row[2]);
    if (filterExamId && rowExamId !== filterExamId) continue;

    const fileIdsMap = safeJsonParse(row[14], {});
    const canvasImagesBase64 = {};
    for (let qIdx in fileIdsMap) {
      try {
        const file = DriveApp.getFileById(fileIdsMap[qIdx]);
        const b64 = Utilities.base64Encode(file.getBlob().getBytes());
        canvasImagesBase64[qIdx] = "data:image/png;base64," + b64;
      } catch (e) {
        // Ignore missing deleted file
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
      canvasImages: canvasImagesBase64,
      rubricScores: safeJsonParse(row[15], {}),
      teacherComment: String(row[16] || "")
    });
  }

  return jsonResponse({ ok: true, submissions: submissions.reverse() });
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
  const mcqScore = Number(rows[targetRow - 1][6] || 0);
  const totalScore = mcqScore + constructedSum;

  // อัปเดตคะแนนในชีต
  resSheet.getRange(targetRow, 8).setValue(constructedSum);
  resSheet.getRange(targetRow, 9).setValue(totalScore);
  resSheet.getRange(targetRow, 10).setValue("GRADED");
  resSheet.getRange(targetRow, 16).setValue(JSON.stringify(rubricScores));
  resSheet.getRange(targetRow, 17).setValue(String(data.teacherComment || ""));

  // บันทึกภาพที่ครูตรวจปากกาแดงแล้วลง Drive (ถ้ามี)
  const annotatedImages = data.annotatedImages || {};
  const folderUrl = String(rows[targetRow - 1][12] || "");
  if (folderUrl && Object.keys(annotatedImages).length > 0) {
    try {
      const folderIdMatch = folderUrl.match(/[-\w]{25,}/);
      if (folderIdMatch) {
        const folder = DriveApp.getFolderById(folderIdMatch[0]);
        for (let qIdx in annotatedImages) {
          const dataUrl = annotatedImages[qIdx];
          if (dataUrl && dataUrl.indexOf("data:image/png;base64,") === 0) {
            const base64Data = dataUrl.split(",")[1];
            const decoded = Utilities.base64Decode(base64Data);
            const blob = Utilities.newBlob(decoded, "image/png", `ตรวจแล้ว_ข้อ_${parseInt(qIdx, 10) + 1}.png`);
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
