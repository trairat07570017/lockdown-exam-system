/**
 * Deterministic MCQ Question & Choice Shuffling Module (Deep Module)
 *
 * Uses pure 32-bit integer FNV-1a hashing + Mulberry32 PRNG + Fisher-Yates shuffle
 * so browser, Node.js, and Google Apps Script V8 produce bit-for-bit identical plans
 * for the same (examId, studentId).
 */

export function hashSeed32(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createMulberry32(seed) {
  let a = seed >>> 0;
  return function nextRand() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function deterministicShuffle(items, seedStr) {
  const arr = Array.isArray(items) ? items.slice() : [];
  if (arr.length <= 1) return arr;
  const rand = createMulberry32(hashSeed32(seedStr));
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Compute deterministic question & choice permutation plan for a (examObj, studentId) pair.
 * - Question shuffling is slot-preserving: only unlocked MCQ items swap among unlocked MCQ slots.
 * - Constructed questions and MCQ questions with `lockOrder: true` stay in their canonical slots.
 * - Choice shuffling reorders choice contents for unlocked MCQ items while reassigning the
 *   canonical slot labels (e.g. ก, ข, ค, ง) sequentially top-to-bottom.
 */
export function buildStudentExamPlan(examObj, studentId) {
  const questions = Array.isArray(examObj && examObj.questions) ? examObj.questions : [];
  const cleanExamId = String((examObj && examObj.id) || '').trim();
  const cleanStudentId = String(studentId || '').trim();
  const shuffleQuestions = Boolean(examObj && examObj.shuffleQuestions);
  const shuffleChoices = Boolean(examObj && examObj.shuffleChoices);

  const displayToCanonical = questions.map((_, idx) => idx);

  if (shuffleQuestions && cleanStudentId) {
    const eligibleSlots = [];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (q && q.type === 'mcq' && !q.lockOrder) {
        eligibleSlots.push(i);
      }
    }
    if (eligibleSlots.length > 1) {
      const shuffledCanon = deterministicShuffle(
        eligibleSlots,
        `${cleanExamId}::${cleanStudentId}::questions`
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

  // Indexed by canonical question index
  const choicePlansByCanonical = {};
  for (let canonIdx = 0; canonIdx < questions.length; canonIdx++) {
    const q = questions[canonIdx];
    if (!q || q.type !== 'mcq') continue;
    const origChoices = Array.isArray(q.choices) ? q.choices : [];
    const slotLabels = origChoices.map((ch) => String((ch && ch.id) || ''));
    let choiceOrder = origChoices.map((_, i) => i);

    if (shuffleChoices && !q.lockChoices && cleanStudentId && origChoices.length > 1) {
      choiceOrder = deterministicShuffle(
        choiceOrder,
        `${cleanExamId}::${cleanStudentId}::q::${canonIdx}`
      );
    }

    const displayToCanonicalChoice = {};
    const canonicalToDisplayChoice = {};
    const studentChoices = [];

    for (let pos = 0; pos < origChoices.length; pos++) {
      const origCh = origChoices[choiceOrder[pos]] || {};
      const displayId = slotLabels[pos];
      const canonicalId = String(origCh.id || '');
      displayToCanonicalChoice[displayId] = canonicalId;
      canonicalToDisplayChoice[canonicalId] = displayId;
      studentChoices.push({
        id: displayId,
        label: String(origCh.label || '')
      });
    }

    choicePlansByCanonical[canonIdx] = {
      studentChoices,
      displayToCanonicalChoice,
      canonicalToDisplayChoice
    };
  }

  return {
    examId: cleanExamId,
    studentId: cleanStudentId,
    shuffleQuestions,
    shuffleChoices,
    displayToCanonical,
    canonicalToDisplay,
    choicePlansByCanonical
  };
}

/**
 * Produce a sanitized, student-specific examSet ready to send to the student browser.
 * Strips `correctChoice` and applies deterministic question/choice shuffling without leaking
 * canonical indices or original choice IDs.
 */
export function sanitizeAndShuffleExamForStudent(examObj, studentId) {
  if (!examObj) return null;
  const questions = Array.isArray(examObj.questions) ? examObj.questions : [];
  const plan = buildStudentExamPlan(examObj, studentId);

  const studentQuestions = plan.displayToCanonical.map((canonIdx, displayIdx) => {
    const q = questions[canonIdx] || {};
    const cleanQ = {
      id: displayIdx + 1,
      type: q.type === 'mcq' ? 'mcq' : 'constructed',
      points: Number(q.points || 0),
      isPisa: Boolean(q.isPisa),
      promptHtml: String(q.promptHtml || '')
    };
    if (q.title) cleanQ.title = String(q.title);
    if (cleanQ.type === 'mcq') {
      const cPlan = plan.choicePlansByCanonical[canonIdx];
      cleanQ.choices = cPlan ? cPlan.studentChoices.map((ch) => ({ id: ch.id, label: ch.label })) : [];
    } else {
      if (q.answerHint) cleanQ.answerHint = String(q.answerHint);
      cleanQ.requiresCanvas = q.requiresCanvas !== false;
    }
    return cleanQ;
  });

  return {
    id: String(examObj.id || ''),
    title: String(examObj.title || examObj.id || ''),
    subject: String(examObj.subject || ''),
    durationSeconds: Number(examObj.durationSeconds || 3000),
    totalPoints: Math.round(
      Number(
        examObj.totalPoints !== undefined && examObj.totalPoints !== null && examObj.totalPoints !== ''
          ? examObj.totalPoints
          : studentQuestions.reduce((s, q) => s + Number(q.points || 0), 0)
      ) * 100
    ) / 100,
    shuffleQuestions: plan.shuffleQuestions,
    shuffleChoices: plan.shuffleChoices,
    questions: studentQuestions
  };
}

/**
 * Format an incident question reference using canonical question number,
 * appending the student's on-screen question number whenever shuffling moved it.
 * Example: "ข้อ 4 (จอนร. ข้อ 9)" or "ข้อ 4".
 */
export function formatIncidentQuestionLabel(examObj, studentId, displayQuestionNumber) {
  const dispQ = Number(displayQuestionNumber || 0);
  if (!dispQ || dispQ < 1) return '';
  const plan = buildStudentExamPlan(examObj, studentId);
  const displayIdx = dispQ - 1;
  const canonIdx = displayIdx >= 0 && displayIdx < plan.displayToCanonical.length
    ? plan.displayToCanonical[displayIdx]
    : displayIdx;
  const canonQ = canonIdx + 1;
  if (plan.shuffleQuestions && canonQ !== dispQ) {
    return `ข้อ ${canonQ} (จอนร. ข้อ ${dispQ})`;
  }
  return `ข้อ ${canonQ}`;
}

/**
 * Translate a student's display-ordered submission payload (answers, canvasImages, incidentLogs)
 * back into canonical exam indices and canonical choiceIds for server grading & teacher review.
 */
export function normalizeSubmissionToCanonical(examObj, studentId, payload = {}) {
  const questions = Array.isArray(examObj && examObj.questions) ? examObj.questions : [];
  const plan = buildStudentExamPlan(examObj, studentId);
  const hasAnyShuffle = plan.shuffleQuestions || plan.shuffleChoices;

  const rawAnswers = payload.answers || {};
  const canonicalAnswers = {};
  for (const key of Object.keys(rawAnswers)) {
    const displayIdx = parseInt(key, 10);
    if (Number.isNaN(displayIdx) || displayIdx < 0 || displayIdx >= questions.length) {
      canonicalAnswers[key] = rawAnswers[key];
      continue;
    }
    const canonIdx = plan.displayToCanonical[displayIdx];
    const q = questions[canonIdx];
    const rawAns = rawAnswers[key] || {};

    if (q && q.type === 'mcq') {
      const cPlan = plan.choicePlansByCanonical[canonIdx];
      const displayChoiceId = String(rawAns.choiceId || '').trim();
      const canonicalChoiceId = (displayChoiceId && cPlan && cPlan.displayToCanonicalChoice[displayChoiceId])
        ? cPlan.displayToCanonicalChoice[displayChoiceId]
        : displayChoiceId;

      const normalizedAns = {
        ...rawAns,
        choiceId: canonicalChoiceId
      };
      if (hasAnyShuffle) {
        normalizedAns.displayQuestionNumber = displayIdx + 1;
        if (displayChoiceId) {
          normalizedAns.displayChoiceId = displayChoiceId;
        }
      }
      canonicalAnswers[canonIdx] = normalizedAns;
    } else {
      canonicalAnswers[canonIdx] = { ...rawAns };
    }
  }

  const rawCanvas = payload.canvasImages || {};
  const canonicalCanvasImages = {};
  for (const key of Object.keys(rawCanvas)) {
    const displayIdx = parseInt(key, 10);
    if (Number.isNaN(displayIdx) || displayIdx < 0 || displayIdx >= questions.length) {
      canonicalCanvasImages[key] = rawCanvas[key];
      continue;
    }
    const canonIdx = plan.displayToCanonical[displayIdx];
    canonicalCanvasImages[canonIdx] = rawCanvas[key];
  }

  const rawIncidents = Array.isArray(payload.incidentLogs) ? payload.incidentLogs : [];
  const canonicalIncidentLogs = rawIncidents.map((inc) => {
    const dispQ = Number((inc && inc.question) || 0);
    const displayIdx = dispQ - 1;
    const canonIdx = (displayIdx >= 0 && displayIdx < plan.displayToCanonical.length)
      ? plan.displayToCanonical[displayIdx]
      : displayIdx;
    const canonQ = dispQ > 0 ? canonIdx + 1 : dispQ;
    const questionLabel = dispQ > 0 ? formatIncidentQuestionLabel(examObj, studentId, dispQ) : '';
    const out = {
      ...inc,
      question: canonQ
    };
    if (questionLabel) {
      out.questionLabel = questionLabel;
    }
    if (plan.shuffleQuestions && dispQ > 0 && canonQ !== dispQ) {
      out.displayQuestion = dispQ;
    }
    return out;
  });

  return {
    plan,
    answers: canonicalAnswers,
    canvasImages: canonicalCanvasImages,
    incidentLogs: canonicalIncidentLogs
  };
}
