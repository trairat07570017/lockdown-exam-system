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

test('EXAM_SETS placeholder contains no real school exam questions/keys and passes structural check', () => {
  assert.equal(EXAM_SETS.quiz_m4_1, undefined, 'Real quiz_m4_1 must not be stored in public repo');
  assert.equal(EXAM_SETS.midterm_m4, undefined, 'Real midterm_m4 must not be stored in public repo');
  const demo = EXAM_SETS.demo_sample_1;
  assert.ok(demo);
  assert.equal(demo.questions.length, 2);
  const mcq = demo.questions.find((q) => q.type === 'mcq');
  assert.equal(mcq.choices.length, 4);
  assert.ok(mcq.choices.some((c) => c.id === mcq.correctChoice));
});
