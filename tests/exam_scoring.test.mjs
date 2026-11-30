import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeExamSubmission } from '../js/exam_scoring.mjs';
import { EXAM_SETS } from '../js/exam_sets.mjs';

test('auto-grades MCQ questions accurately and sums teacher rubric scores for constructed items', () => {
  const sampleExam = {
    id: 'midterm_m4',
    questions: [
      { id: 1, type: 'mcq', points: 1, correctChoice: 'ข' },
      { id: 2, type: 'mcq', points: 1, correctChoice: 'ก' },
      { id: 3, type: 'constructed', points: 3 },
      { id: 4, type: 'constructed', points: 2 }
    ]
  };

  const studentAnswers = {
    0: { choiceId: 'ข' }, // correct -> +1
    1: { choiceId: 'ค' }, // wrong -> +0
    2: { textValue: '{5}' },
    3: { textValue: '320' }
  };

  // Without teacher rubric yet
  const initialGrade = gradeExamSubmission(sampleExam, studentAnswers, {});
  assert.equal(initialGrade.mcqScore, 1);
  assert.equal(initialGrade.mcqMax, 2);
  assert.equal(initialGrade.constructedScore, 0);
  assert.equal(initialGrade.constructedMax, 5);
  assert.equal(initialGrade.totalScore, 1);
  assert.equal(initialGrade.totalMax, 7);
  assert.equal(initialGrade.gradingStatus, 'PENDING_RUBRIC');

  // With teacher rubric scores (0.5 increments allowed)
  const finalGrade = gradeExamSubmission(sampleExam, studentAnswers, {
    2: 2.5,
    3: 2
  });
  assert.equal(finalGrade.mcqScore, 1);
  assert.equal(finalGrade.constructedScore, 4.5);
  assert.equal(finalGrade.totalScore, 5.5);
  assert.equal(finalGrade.gradingStatus, 'GRADED');
});

test('EXAM_SETS data integrity: quiz_m4_1 (10 items, 3 PISA, 20 pts) and midterm_m4 (15 MCQ + 2 Constructed, 20 pts)', () => {
  const quiz = EXAM_SETS.quiz_m4_1;
  assert.equal(quiz.questions.length, 10);
  assert.equal(quiz.questions.filter((q) => q.isPisa).length, 3);
  assert.equal(quiz.questions.reduce((sum, q) => sum + q.points, 0), 20);

  const midterm = EXAM_SETS.midterm_m4;
  assert.equal(midterm.questions.length, 17);
  const mcqs = midterm.questions.filter((q) => q.type === 'mcq');
  const cons = midterm.questions.filter((q) => q.type === 'constructed');
  assert.equal(mcqs.length, 15);
  assert.equal(cons.length, 2);
  assert.equal(midterm.questions.reduce((sum, q) => sum + q.points, 0), 20);
  mcqs.forEach((q) => {
    assert.equal(q.choices.length, 4);
    assert.ok(q.choices.some((c) => c.id === q.correctChoice), `Q${q.id} correctChoice invalid`);
  });
});
