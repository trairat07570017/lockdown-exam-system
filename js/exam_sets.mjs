/**
 * Exam Sets Repository (Quiz M.4 & Midterm M.4)
 * Supports both 'mcq' (Multiple Choice) and 'constructed' (Written Answer + Digital Canvas).
 */

export const EXAM_SETS = {
  quiz_m4_1: {
    id: 'quiz_m4_1',
    title: 'แบบทดสอบย่อย ม.4: ฟังก์ชันเอกซ์โพเนนเชียลและลอการิทึม (10 ข้อ อัตนัย)',
    subject: 'คณิตศาสตร์เพิ่มเติม 2 (ค31202) ชั้น ม.4',
    durationSeconds: 50 * 60,
    totalPoints: 20,
    questions: [
      {
        id: 1,
        type: 'constructed',
        points: 2,
        isPisa: false,
        title: 'การจัดรูปเศษส่วนติดกรณฑ์ด้วยสังยุค',
        promptHtml: 'จงทำให้นิพจน์ต่อไปนี้อยู่ในรูปอย่างง่าย โดยที่ตัวส่วนไม่ติดกรณฑ์:<br><br>$$\\frac{14}{\\sqrt{11} - 2} - \\frac{6}{\\sqrt{11} + \\sqrt{5}}$$',
        answerHint: 'เช่น 2√11 + 4 - √5',
        requiresCanvas: true
      },
      {
        id: 2,
        type: 'constructed',
        points: 2,
        isPisa: false,
        title: 'การถอดรากที่สองของกรณฑ์ซ้อนกรณฑ์',
        promptHtml: 'จงหาค่าของรากที่สองของกรณฑ์ซ้อนกรณฑ์ต่อไปนี้ในรูปอย่างง่าย:<br><br>$$\\sqrt{11 + 2\\sqrt{28}} - \\sqrt{9 - 2\\sqrt{14}}$$',
        answerHint: 'เช่น 2√7 - √2',
        requiresCanvas: true
      },
      {
        id: 3,
        type: 'constructed',
        points: 2,
        isPisa: false,
        title: 'การวิเคราะห์ฟังก์ชันเอกซ์โพเนนเชียล',
        promptHtml: 'กำหนดฟังก์ชัน $f(x) = 2 \\cdot \\left(\\frac{1}{3}\\right)^{x-1} - 4$<br><br>1) จงหาโดเมนและเรนจ์ของฟังก์ชัน $f$<br>2) ฟังก์ชันนี้เป็นฟังก์ชันเพิ่มหรือฟังก์ชันลดบน $\\mathbb{R}$ พร้อมบอกจุดตัดแกน $Y$',
        answerHint: 'โดเมน R, เรนจ์ (-4, ∞), ลด, จุดตัด (0, 2)',
        requiresCanvas: true
      },
      {
        id: 4,
        type: 'constructed',
        points: 2,
        isPisa: false,
        title: 'การแก้สมการเอกซ์โพเนนเชียลฐานเท่ากัน',
        promptHtml: 'จงหาเซตคำตอบของสมการเอกซ์โพเนนเชียลต่อไปนี้:<br><br>$$4^{x^2 - 3x} = 8^{x - 2}$$',
        answerHint: 'เช่น {1, 3} หรือ x = 1, 3',
        requiresCanvas: true
      },
      {
        id: 5,
        type: 'constructed',
        points: 2,
        isPisa: false,
        title: 'สมการเอกซ์โพเนนเชียลในรูปพหุนามกำลังสอง',
        promptHtml: 'จงหาเซตคำตอบของสมการเอกซ์โพเนนเชียลต่อไปนี้:<br><br>$$3^{2x+1} - 28 \\cdot 3^x + 9 = 0$$',
        answerHint: 'เช่น {-1, 2} หรือ x = -1, 2',
        requiresCanvas: true
      },
      {
        id: 6,
        type: 'constructed',
        points: 2,
        isPisa: false,
        title: 'การแก้อสมการเอกซ์โพเนนเชียลฐานเศษส่วน',
        promptHtml: 'จงหาเซตคำตอบของอสมการเอกซ์โพเนนเชียลต่อไปนี้:<br><br>$$\\left(\\frac{2}{5}\\right)^{x^2 - 4} \\ge \\left(\\frac{5}{2}\\right)^{3x}$$',
        answerHint: 'เช่น [-4, 1]',
        requiresCanvas: true
      },
      {
        id: 7,
        type: 'constructed',
        points: 2,
        isPisa: false,
        title: 'การแก้สมการลอการิทึมและตรวจโดเมน',
        promptHtml: 'จงหาเซตคำตอบของสมการลอการิทึมต่อไปนี้ พร้อมแสดงการตรวจสอบเงื่อนไขหลังลอการิทึม:<br><br>$$\\log_2(x + 6) + \\log_2(x - 1) = 3$$',
        answerHint: 'เช่น {2}',
        requiresCanvas: true
      },
      {
        id: 8,
        type: 'constructed',
        points: 2,
        isPisa: true,
        title: 'แบบจำลองการเติบโตของประชากรแบคทีเรีย',
        promptHtml: 'นักวิจัยเพาะเลี้ยงเซลล์แบคทีเรียในห้องปฏิบัติการ พบว่าการเพิ่มจำนวนของแบคทีเรียเป็นไปตามฟังก์ชัน:<br><br>$$N(t) = 800 \\cdot 2^{1.5t}$$<br>เมื่อ $N(t)$ แทนจำนวนเซลล์แบคทีเรีย และ $t$ แทนเวลาในหน่วยชั่วโมง<br><br>1) เมื่อเวลาผ่านไป 2 ชั่วโมง จะมีจำนวนเซลล์แบคทีเรียทั้งหมดกี่เซลล์<br>2) ต้องใช้เวลากี่ชั่วโมงจึงจะมีเซลล์แบคทีเรียเท่ากับ 51,200 เซลล์',
        answerHint: '1) 6,400 เซลล์, 2) 4 ชั่วโมง',
        requiresCanvas: true
      },
      {
        id: 9,
        type: 'constructed',
        points: 2,
        isPisa: true,
        title: 'เภสัชวิทยาและอัตราการสลายตัวของยา',
        promptHtml: 'ผู้ป่วยได้รับยาปฏิชีวนะเข้าสู่กระแสเลือดขนาดเริ่มต้น 600 มิลลิกรัม ยาชนิดนี้มีค่าครึ่งชีวิตในร่างกายเท่ากับ 3 ชั่วโมง โดยปริมาณยาที่เหลืออยู่ในกระแสเลือดคำนวณได้จาก:<br><br>$$A(t) = 600 \\cdot \\left(\\frac{1}{2}\\right)^{t/3}$$<br>1) เมื่อเวลาผ่านไป 9 ชั่วโมง จะมีปริมาณยาคงเหลือในกระแสเลือดกี่มิลลิกรัม<br>2) หากแพทย์กำหนดว่าจะฉีดยาเข็มต่อไปเมื่อปริมาณยาในเลือดลดลงเหลือไม่เกิน 37.5 มิลลิกรัม จะต้องเว้นระยะเวลาอย่างน้อยกี่ชั่วโมง',
        answerHint: '1) 75 มก., 2) 12 ชั่วโมง',
        requiresCanvas: true
      },
      {
        id: 10,
        type: 'constructed',
        points: 2,
        isPisa: true,
        title: 'สิ่งแวดล้อมและระดับความเข้มเสียงเดซิเบล',
        promptHtml: 'ระดับความเข้มเสียงในหน่วยเดซิเบล ($\\beta$) คำนวณจากสูตร:<br><br>$$\\beta = 10 \\log\\left(\\frac{I}{I_0}\\right)$$<br>โดยกำหนดให้ $I_0 = 10^{-12} \\text{ วัตต์/ตารางเมตร}$<br><br>1) เสียงจากเครื่องจักรในโรงงานมีความเข้มเสียง $I = 10^{-2} \\text{ วัตต์/ตารางเมตร}$ จะมีระดับความเข้มเสียงกี่เดซิเบล<br>2) บริเวณห้องเรียนที่มีระดับเสียง 70 เดซิเบล จะมีความเข้มเสียง $I$ เท่ากับกี่วัตต์/ตารางเมตร',
        answerHint: '1) 100 dB, 2) 10^-5 วัตต์/ตร.ม.',
        requiresCanvas: true
      }
    ]
  },

  midterm_m4: {
    id: 'midterm_m4',
    title: 'ข้อสอบกลางภาค ม.4/2569 (ปรนัย 15 ข้อ + อัตนัย 2 ข้อ)',
    subject: 'คณิตศาสตร์เพิ่มเติม 2 (ค31202) ชั้น ม.4',
    durationSeconds: 55 * 60,
    totalPoints: 20,
    questions: [
      {
        id: 1,
        type: 'mcq',
        points: 1,
        isPisa: false,
        promptHtml: 'กำหนดให้ $A = \\frac{\\sqrt{3}+\\sqrt{2}}{\\sqrt{3}-\\sqrt{2}}$ และ $B = \\frac{\\sqrt{3}-\\sqrt{2}}{\\sqrt{3}+\\sqrt{2}}$ ค่าของ $A^2 + B^2$ เท่ากับข้อใด',
        choices: [
          { id: 'ก', label: '$96$' },
          { id: 'ข', label: '$98$' },
          { id: 'ค', label: '$100$' },
          { id: 'ง', label: '$102$' }
        ],
        correctChoice: 'ข'
      },
      {
        id: 2,
        type: 'mcq',
        points: 1,
        isPisa: false,
        promptHtml: 'ค่าของ $\\sqrt{11 - 2\\sqrt{30}} + \\sqrt{7 + 2\\sqrt{10}} - \\sqrt{6}$ มีค่าเท่ากับข้อใด',
        choices: [
          { id: 'ก', label: '$\\sqrt{2}$' },
          { id: 'ข', label: '$\\sqrt{3}$' },
          { id: 'ค', label: '$\\sqrt{5}$' },
          { id: 'ง', label: '$2$' }
        ],
        correctChoice: 'ก'
      },
      {
        id: 3,
        type: 'mcq',
        points: 1,
        isPisa: false,
        promptHtml: 'พิจารณาฟังก์ชัน $f(x) = \\left(\\frac{2}{3}\\right)^{x-1} - 2$ ข้อใดต่อไปนี้ถูกต้อง',
        choices: [
          { id: 'ก', label: '$f$ เป็นฟังก์ชันเพิ่ม และเรนจ์คือ $(-2, \\infty)$' },
          { id: 'ข', label: '$f$ เป็นฟังก์ชันลด และเรนจ์คือ $(-2, \\infty)$' },
          { id: 'ค', label: '$f$ เป็นฟังก์ชันลด และกราฟตัดแกน $Y$ ที่ $(0, -1)$' },
          { id: 'ง', label: '$f$ เป็นฟังก์ชันเพิ่ม และกราฟตัดแกน $X$ ที่ $(1, -1)$' }
        ],
        correctChoice: 'ข'
      },
      {
        id: 4,
        type: 'mcq',
        points: 1,
        isPisa: false,
        promptHtml: 'กำหนดให้ $a = 2^{60},\\; b = 3^{45},\\; c = 5^{30},\\; d = 6^{15}$ ข้อใดเรียงลำดับจากน้อยไปมากถูกต้อง',
        choices: [
          { id: 'ก', label: '$d < a < c < b$' },
          { id: 'ข', label: '$d < a < b < c$' },
          { id: 'ค', label: '$a < d < c < b$' },
          { id: 'ง', label: '$d < c < a < b$' }
        ],
        correctChoice: 'ก'
      },
      {
        id: 5,
        type: 'mcq',
        points: 1,
        isPisa: false,
        promptHtml: 'ผลบวกของคำตอบทั้งหมดของสมการ $9^{x^2 - 2x} = 27^{x - 2}$ มีค่าเท่ากับข้อใด',
        choices: [
          { id: 'ก', label: '$2$' },
          { id: 'ข', label: '$\\frac{5}{2}$' },
          { id: 'ค', label: '$3$' },
          { id: 'ง', label: '$\\frac{7}{2}$' }
        ],
        correctChoice: 'ง'
      },
      {
        id: 6,
        type: 'mcq',
        points: 1,
        isPisa: false,
        promptHtml: 'ถ้า $x$ เป็นคำตอบของสมการ $4^x - 5 \\cdot 2^x + 4 = 0$ แล้วผลบวกของคำตอบทั้งหมดเท่ากับข้อใด',
        choices: [
          { id: 'ก', label: '$1$' },
          { id: 'ข', label: '$2$' },
          { id: 'ค', label: '$3$' },
          { id: 'ง', label: '$4$' }
        ],
        correctChoice: 'ข'
      },
      {
        id: 7,
        type: 'mcq',
        points: 1,
        isPisa: false,
        promptHtml: 'ค่าของ $\\log_2 3 \\cdot \\log_3 4 \\cdot \\log_4 8 + 5^{\\log_5 7} - \\log_{\\sqrt{3}} 9$ มีค่าเท่ากับข้อใด',
        choices: [
          { id: 'ก', label: '$4$' },
          { id: 'ข', label: '$5$' },
          { id: 'ค', label: '$6$' },
          { id: 'ง', label: '$7$' }
        ],
        correctChoice: 'ค'
      },
      {
        id: 8,
        type: 'mcq',
        points: 1,
        isPisa: false,
        promptHtml: 'กำหนดให้ $\\log 2 \\approx 0.3010$ และ $\\log 3 \\approx 0.4771$ จำนวนของ $12^{20}$ มีจำนวนหลักทั้งหมดกี่หลัก',
        choices: [
          { id: 'ก', label: '20 หลัก' },
          { id: 'ข', label: '21 หลัก' },
          { id: 'ค', label: '22 หลัก' },
          { id: 'ง', label: '23 หลัก' }
        ],
        correctChoice: 'ค'
      },
      {
        id: 9,
        type: 'mcq',
        points: 1,
        isPisa: false,
        promptHtml: 'เซตคำตอบของสมการ $\\log_2(x+3) + \\log_2(x-1) = \\log_2(3x+9)$ คือข้อใด',
        choices: [
          { id: 'ก', label: '$\\{-3, 4\\}$' },
          { id: 'ข', label: '$\\{4\\}$' },
          { id: 'ค', label: '$\\{-3\\}$' },
          { id: 'ง', label: '$\\{1, 4\\}$' }
        ],
        correctChoice: 'ข'
      },
      {
        id: 10,
        type: 'mcq',
        points: 1,
        isPisa: false,
        promptHtml: 'เซตคำตอบของอสมการ $\\log_{0.5}(2x-3) \\ge -2$ คือช่วงในข้อใดต่อไปนี้',
        choices: [
          { id: 'ก', label: '$(-\\infty, \\frac{7}{2}]$' },
          { id: 'ข', label: '$[\\frac{3}{2}, \\frac{7}{2}]$' },
          { id: 'ค', label: '$(\\frac{3}{2}, \\frac{7}{2}]$' },
          { id: 'ง', label: '$(\\frac{3}{2}, \\infty)$' }
        ],
        correctChoice: 'ค'
      },
      {
        id: 11,
        type: 'mcq',
        points: 1,
        isPisa: true,
        promptHtml: 'ในห้องปฏิบัติการวิจัยชีววิทยา เชื้อแบคทีเรียชนิดหนึ่งเพิ่มจำนวนเป็น 2 เท่าในทุกๆ 30 นาที ตามแบบจำลอง $N(t) = N_0 \\cdot 2^{2t}$ เมื่อ $t$ คือเวลาในหน่วยชั่วโมง หากเริ่มต้นเพาะเชื้อมีแบคทีเรีย 500 ตัว เมื่อเวลาผ่านไป 3 ชั่วโมง จะมีจำนวนแบคทีเรียทั้งหมดกี่ตัว',
        choices: [
          { id: 'ก', label: '16,000 ตัว' },
          { id: 'ข', label: '24,000 ตัว' },
          { id: 'ค', label: '32,000 ตัว' },
          { id: 'ง', label: '64,000 ตัว' }
        ],
        correctChoice: 'ค'
      },
      {
        id: 12,
        type: 'mcq',
        points: 1,
        isPisa: true,
        promptHtml: 'ผู้ป่วยได้รับยาปฏิชีวนะ 400 มิลลิกรัม ตัวยาสลายตัวตามครึ่งชีวิต 4 ชั่วโมง ตามฟังก์ชัน $A(t) = 400 \\cdot (\\frac{1}{2})^{t/4}$ หากแพทย์กำหนดให้รับประทานยาชุดใหม่ได้เมื่อยาเดิมเหลือไม่เกิน 25 มก. ผู้ป่วยต้องรอเวลาอย่างน้อยกี่ชั่วโมง',
        choices: [
          { id: 'ก', label: '12 ชั่วโมง' },
          { id: 'ข', label: '14 ชั่วโมง' },
          { id: 'ค', label: '16 ชั่วโมง' },
          { id: 'ง', label: '20 ชั่วโมง' }
        ],
        correctChoice: 'ค'
      },
      {
        id: 13,
        type: 'mcq',
        points: 1,
        isPisa: true,
        promptHtml: 'ระดับความเข้มเสียงคำนวณจาก $\\beta = 10\\log(\\frac{I}{I_0})$ ในโรงงาน เครื่องจักร A มีความเข้มเสียง $I_A = 10^{-4}$ และเครื่องจักร B มีความเข้ม $I_B = 10^{-6}\\;\\text{W/m}^2$ เสียงจากเครื่อง A ดังกว่าเครื่อง B กี่เดซิเบล',
        choices: [
          { id: 'ก', label: '10 เดซิเบล' },
          { id: 'ข', label: '20 เดซิเบล' },
          { id: 'ค', label: '40 เดซิเบล' },
          { id: 'ง', label: '100 เดซิเบล' }
        ],
        correctChoice: 'ข'
      },
      {
        id: 14,
        type: 'mcq',
        points: 1,
        isPisa: true,
        promptHtml: 'ค่าความเป็นกรด-ด่างคำนวณจาก $\\text{pH} = -\\log[H^+]$ ถ้าน้ำฝนตัวอย่างมีความเข้มข้น $[H^+] = 2.0 \\cdot 10^{-5}\\;\\text{mol/L}$ (กำหนด $\\log 2 \\approx 0.301$) น้ำฝนนี้มีค่า pH เท่าใด และจัดเป็นฝนกรดหรือไม่ (เกณฑ์ฝนกรดคือ $\\text{pH} < 5.6$)',
        choices: [
          { id: 'ก', label: 'pH ≈ 4.7 (จัดเป็นฝนกรด)' },
          { id: 'ข', label: 'pH ≈ 4.7 (ไม่จัดเป็นฝนกรด)' },
          { id: 'ค', label: 'pH ≈ 5.3 (จัดเป็นฝนกรด)' },
          { id: 'ง', label: 'pH ≈ 5.3 (ไม่จัดเป็นฝนกรด)' }
        ],
        correctChoice: 'ก'
      },
      {
        id: 15,
        type: 'mcq',
        points: 1,
        isPisa: true,
        promptHtml: 'ความสัมพันธ์ของขนาดแผ่นดินไหว $M$ ริกเตอร์ กับพลังงาน $E$ (จูล) คือ $\\log E = 4.8 + 1.5M$ แผ่นดินไหวขนาด 6.0 ริกเตอร์ ปลดปล่อยพลังงานคิดเป็นกี่เท่าของขนาด 4.0 ริกเตอร์',
        choices: [
          { id: 'ก', label: '1.5 เท่า' },
          { id: 'ข', label: '100 เท่า' },
          { id: 'ค', label: '1,000 เท่า' },
          { id: 'ง', label: '10,000 เท่า' }
        ],
        correctChoice: 'ค'
      },
      {
        id: 16,
        type: 'constructed',
        points: 3,
        isPisa: false,
        promptHtml: '<b>ตอนที่ 2 ข้อที่ 1 (3 คะแนน):</b> จงหาเซตคำตอบของสมการ $$\\log(x+3) + \\log(x-2) = \\log(x+10)$$<br><small>1) กำหนดเงื่อนไขโดเมน (1 คะแนน)<br>2) ยุบรูปและแก้สมการพหุนาม (1 คะแนน)<br>3) ตรวจสอบคำตอบกับเงื่อนไขโดเมน (1 คะแนน)</small>',
        answerHint: 'เช่น {4}',
        requiresCanvas: true
      },
      {
        id: 17,
        type: 'constructed',
        points: 2,
        isPisa: true,
        promptHtml: '<b>ตอนที่ 2 ข้อที่ 2 (2 คะแนน):</b> ผู้ป่วยได้รับยาปฏิชีวนะ 500 มก. โดยปริมาณยาที่คงเหลือในร่างกายเมื่อเวลาผ่านไป $t$ ชั่วโมง เป็นไปตามโมเดล $$A(t) = 500 \\cdot (0.8)^t$$<br>2.1) จงคำนวณปริมาณยาที่คงเหลือเมื่อเวลาผ่านไป 2 ชั่วโมง (1 คะแนน)<br>2.2) หากแพทย์อนุญาตให้ออกจาก รพ. ได้เมื่อยาเหลือไม่เกิน 256 มก. ต้องพักฟื้นอย่างน้อยกี่ชั่วโมง (1 คะแนน)',
        answerHint: '2.1) 320 มก., 2.2) 3 ชม.',
        requiresCanvas: true
      }
    ]
  }
};
