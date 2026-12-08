/**
 * Exam Auto-Grading & Rubric Calculation Module
 */

export function roundScore2(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Math.sign(n) * 1e-9) * 100) / 100;
}

export function gradeExamSubmission(examSet, answers = {}, rubricScores = {}) {
  let mcqScore = 0;
  let mcqMax = 0;
  let constructedScore = 0;
  let constructedMax = 0;
  let missingConstructedGrade = false;

  const itemBreakdown = [];

  (examSet.questions || []).forEach((q, idx) => {
    const pts = Math.max(0, roundScore2(q.points || 0));
    const ans = answers[idx] || {};

    if (q.type === 'mcq') {
      mcqMax += pts;
      const isCorrect = Boolean(q.correctChoice && ans.choiceId === q.correctChoice);
      const earned = isCorrect ? pts : 0;
      mcqScore += earned;
      itemBreakdown.push({
        index: idx,
        id: q.id,
        type: 'mcq',
        earned,
        max: pts,
        isCorrect
      });
    } else {
      constructedMax += pts;
      const rawScore = rubricScores[idx];
      if (rawScore === undefined || rawScore === null || rawScore === '') {
        missingConstructedGrade = true;
        itemBreakdown.push({
          index: idx,
          id: q.id,
          type: 'constructed',
          earned: 0,
          max: pts,
          graded: false
        });
      } else {
        const clamped = roundScore2(Math.max(0, Math.min(pts, Number(rawScore))));
        constructedScore += clamped;
        itemBreakdown.push({
          index: idx,
          id: q.id,
          type: 'constructed',
          earned: clamped,
          max: pts,
          graded: true
        });
      }
    }
  });

  mcqScore = roundScore2(mcqScore);
  mcqMax = roundScore2(mcqMax);
  constructedScore = roundScore2(constructedScore);
  constructedMax = roundScore2(constructedMax);
  const totalScore = roundScore2(mcqScore + constructedScore);
  const totalMax = roundScore2(mcqMax + constructedMax);

  return {
    mcqScore,
    mcqMax,
    constructedScore,
    constructedMax,
    totalScore,
    totalMax,
    gradingStatus: missingConstructedGrade ? 'PENDING_RUBRIC' : 'GRADED',
    itemBreakdown
  };
}
