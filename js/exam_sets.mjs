/**
 * Local Demo / Sample Exam Set Placeholder
 * Real exam questions and answer keys live in Google Drive JSON (คลังข้อสอบออนไลน์_JSON)
 * and are served to students only after login verification via Google Apps Script.
 */

export const EXAM_SETS = {
  demo_sample_1: {
    id: 'demo_sample_1',
    title: 'ชุดข้อสอบตัวอย่าง (โหมดทดสอบ Local)',
    subject: 'คณิตศาสตร์ (ตัวอย่างสำหรับทดสอบระบบ)',
    durationSeconds: 30 * 60,
    totalPoints: 3,
    questions: [
      {
        id: 1,
        type: 'mcq',
        points: 1,
        isPisa: false,
        promptHtml: 'ข้อใดคือค่าของ $2 + 3 \\times 4$?',
        choices: [
          { id: 'ก', label: '$14$' },
          { id: 'ข', label: '$20$' },
          { id: 'ค', label: '$10$' },
          { id: 'ง', label: '$24$' }
        ],
        correctChoice: 'ก'
      },
      {
        id: 2,
        type: 'constructed',
        points: 2,
        isPisa: false,
        promptHtml: 'จงแก้สมการ $2x - 6 = 0$ พร้อมแสดงวิธีทำในกระดานด้านขวา',
        answerHint: 'เช่น x = a',
        requiresCanvas: true
      }
    ]
  }
};
