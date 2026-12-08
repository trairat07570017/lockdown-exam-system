import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeExamSubmission, roundScore2 } from '../js/exam_scoring.mjs';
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

test('supports arbitrary 2-decimal fractional points (0.75, 0.25, 0.6, 1.25) without floating-point artifacts', () => {
  const exam = {
    id: 'fractional_pts_exam',
    questions: [
      { id: 1, type: 'mcq', points: 0.75, correctChoice: 'ก' },
      { id: 2, type: 'mcq', points: 0.75, correctChoice: 'ข' },
      { id: 3, type: 'mcq', points: 0.6, correctChoice: 'ค' },
      { id: 4, type: 'mcq', points: 0.6, correctChoice: 'ง' },
      { id: 5, type: 'mcq', points: 0.6, correctChoice: 'ก' },
      { id: 6, type: 'constructed', points: 0.75 },
      { id: 7, type: 'constructed', points: 1.25 }
    ]
  };

  const answers = {
    0: { choiceId: 'ก' },
    1: { choiceId: 'ข' },
    2: { choiceId: 'ค' },
    3: { choiceId: 'ง' },
    4: { choiceId: 'ก' }
  };

  // 0.75 + 0.75 + 0.6 + 0.6 + 0.6 = 3.3 (avoids 3.3000000000000003)
  const graded = gradeExamSubmission(exam, answers, {
    5: 0.75,
    6: 0.85
  });
  assert.equal(graded.mcqScore, 3.3);
  assert.equal(graded.mcqMax, 3.3);
  assert.equal(graded.constructedScore, 1.6);
  assert.equal(graded.constructedMax, 2);
  assert.equal(graded.totalScore, 4.9);
  assert.equal(graded.totalMax, 5.3);
  assert.equal(graded.gradingStatus, 'GRADED');

  // Clamping above max points & 2-decimal rounding
  const clamped = gradeExamSubmission(exam, answers, {
    5: 1.5, // clamped to 0.75
    6: 1.234 // rounded to 1.23
  });
  assert.equal(clamped.constructedScore, 1.98);
  assert.equal(roundScore2(0.1 + 0.2), 0.3);
});
