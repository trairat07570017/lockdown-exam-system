/**
 * Exam Auto-Grading & Rubric Calculation Module
 */

export function gradeExamSubmission(examSet, answers = {}, rubricScores = {}) {
  let mcqScore = 0;
  let mcqMax = 0;
  let constructedScore = 0;
  let constructedMax = 0;
  let missingConstructedGrade = false;

  const itemBreakdown = [];

  (examSet.questions || []).forEach((q, idx) => {
    const pts = Number(q.points || 0);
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
        const clamped = Math.max(0, Math.min(pts, Number(rawScore)));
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

  const totalScore = Math.round((mcqScore + constructedScore) * 100) / 100;
  const totalMax = Math.round((mcqMax + constructedMax) * 100) / 100;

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
