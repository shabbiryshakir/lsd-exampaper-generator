// Papers that use every question type, setting and page style, for the Word export tests.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DEFAULT_LAYOUT, LANGUAGES } from '../../src/lib/paper'

const here = (f) => fileURLToPath(new URL(f, import.meta.url))
const dataUrl = (f, type) => `data:${type};base64,${readFileSync(here(f)).toString('base64')}`
export const PICTURE = dataUrl('./picture.png', 'image/png')   // 320 x 160
export const TALL = dataUrl('./tall.jpg', 'image/jpeg')        // 200 x 400
export const LOGO = dataUrl('./logo.png', 'image/png')         // 120 x 120

export const SCHOOL = { nameAr: 'پنجتنية هاير سيكندري اسكول - برواني', logo: LOGO }

export const lsdPaper = (layout = {}) => ({
  header: { className: 'الدرجة الخامسة', examName: 'الامتحان السنوي', hijriYear: '1447', paperNumber: 'Paper 1', time: '1 Hr 30 Mins' },
  school: SCHOOL,
  layout: { ...DEFAULT_LAYOUT, ...layout },
  subjects: [
    {
      id: 's1', title: 'تعليم القرآن', questions: [
        { id: 'qq', type: 'quran', marks: 0, text: 'اقرأ الآيات الكريمة ثم أجب :', align: 'start', showLabels: true, items: [
          { id: 'qa1', text: '{{q 112:1-4}}', lines: 1, answer: 'سورة الإخلاص', marks: 2 },
          { id: 'qa2', text: '{{q 1:2 b=2}}', lines: 0, answer: '', marks: 1 },
        ] },
        { id: 'qc', type: 'quran', marks: 2, text: 'اكتب معنى الآية :', items: [{ id: 'qc1', text: '{{q 2:255 w=1-5 n=0}}', lines: 2, answer: '' }] },
      ],
    },
    {
      id: 's2', title: 'اللغة', newPage: true, questions: [
        { id: 'q1', type: 'subjective', marks: 0, text: 'نيححسس سؤالو نا جوابو لكهو :', subQuestions: [
          { id: 'sq1', text: 'مولى نو نام سو؟', lines: 2, answer: 'سيدنا محمد', marks: 2 },
          { id: 'sq2', text: 'ITS NO كيم لكهو؟\nبيجي لائن', lines: 1, answer: '', marks: 1.5 },
        ] },
        { id: 'q2', type: 'fillBlanks', marks: 3, text: 'خالي جككه ثثوري كرو :', showWordBank: true, blanks: [
          { id: 'b1', text: 'الشمس تطلع من *', answer: 'المشرق' },
          { id: 'b2', text: '** و * في الجملة', answer: 'كتاب / قلم' },
        ] },
        { id: 'q3', type: 'match', marks: 4, text: 'جورٌو :', pairs: [
          { right: 'كتاب', left: 'كتب' }, { right: 'قلم', left: 'أقلام' }, { right: 'بيت', left: 'بيوت' }, { right: 'ولد', left: 'أولاد' }, { right: 'باب', left: 'أبواب' },
        ] },
        { id: 'q4', type: 'mcq', marks: 2, text: 'اختر الجواب الصحيح :', optionLayout: 'row', items: [
          { id: 'm1', text: 'جمع كتاب', options: ['كتب', 'كتاب', 'مكتب'], answer: 0 },
          { id: 'm2', text: 'ضد كبير', options: ['صغير', 'طويل', ''], answer: 0 },
        ] },
        { id: 'q4b', type: 'mcq', marks: 1, text: 'عمودي :', optionLayout: 'column', items: [{ id: 'm3', text: 'لون السماء', options: ['أزرق', 'أحمر'], answer: 0 }] },
        { id: 'q5', type: 'trueFalse', marks: 2, text: 'ضع علامة ✓ أو ✗ :', tfStyle: 'box', items: [{ id: 't1', text: 'الشمس تطلع من الغرب', answer: false, marks: 1 }, { id: 't2', text: 'الماء سائل', answer: true, marks: 1 }] },
        { id: 'q5b', type: 'trueFalse', marks: 1, text: 'صحيح أو غلط :', tfStyle: 'words', items: [{ id: 't3', text: 'السمك يطير', answer: false }] },
        { id: 'q6', type: 'whoSaid', marks: 2, text: 'من قال لمن ؟', saidLabels: { speaker: 'القائل', listener: 'المقول له' }, items: [
          { id: 'w1', text: 'إني جاعل في الأرض خليفة', options: [], answer: 'الله تعالى للملائكة' },
          { id: 'w2', text: 'يا أبت', options: ['يوسف', 'موسى'], answer: 'يوسف' },
        ] },
        { id: 'q7', type: 'wordList', marks: 3, text: 'اكتب معاني الألفاظ الآتية :', columns: 3, items: [
          { id: 'l1', text: 'الحسب', answer: 'الشرف' }, { id: 'l2', text: 'سلف', answer: 'مضى' }, { id: 'l3', text: 'العذل', answer: 'اللوم' }, { id: 'l4', text: 'النبل', answer: '' },
        ] },
        { id: 'q8', type: 'textBlock', marks: 2, text: 'اقرأ النص :', content: 'السطر الأول من النص\n\nالسطر الثالث', lines: 2, answer: 'جواب النص' },
        { id: 'q9', type: 'table', marks: 3, text: 'جدول ثثورو كرو :', headerRow: true, rows: [['المفرد', 'الجمع', 'الضد'], ['كتاب', '', ''], ['قلم', '{{q 1:1 n=0}}', '']], colWidths: [50, 20, 30], rowHeights: [0, 4, 0], answer: '' },
        { id: 'q10', type: 'image', marks: 2, text: 'تصوير ديكهي نسس جواب آثثو :', src: PICTURE, width: 50, caption: 'شكل ١', lines: 1, answer: '' },
        { id: 'q11', type: 'image', marks: 1, text: '', hideNumber: true, src: TALL, width: 100, caption: '', lines: 0, newPage: true },
        { id: 'q12', type: 'subjective', marks: 5, text: 'بلا رقم', hideMarks: true, subQuestions: [{ id: 'sq3', text: 'سؤال', lines: 1 }] },
      ],
    },
  ],
})

export const enPaper = (layout = {}) => ({
  header: { className: 'Grade 5', examName: 'Unit Test', hijriYear: '2026', paperNumber: 'Paper 2', time: '1 Hr' },
  school: { nameAr: 'Burhani English School', logo: '' },
  layout: { ...DEFAULT_LAYOUT, language: 'en', studentFields: LANGUAGES.en.studentFields, ...layout },
  subjects: [{
    id: 'en1', title: 'English', questions: [
      { id: 'e1', type: 'fillBlanks', marks: 2, text: 'Fill in the blanks:', showWordBank: true, blanks: [{ id: 'eb1', text: 'The sun rises in the *.', answer: 'east' }, { id: 'eb2', text: 'Water boils at * degrees.', answer: '100' }] },
      { id: 'e2', type: 'mcq', marks: 1, text: 'Choose the correct answer:', optionLayout: 'row', items: [{ id: 'em1', text: 'Which is a noun?', options: ['run', 'table', 'quickly'], answer: 1 }] },
      { id: 'e3', type: 'match', marks: 3, text: 'Match column A with column B:', pairs: [{ right: 'cat', left: 'kitten' }, { right: 'dog', left: 'puppy' }, { right: 'cow', left: 'calf' }] },
      { id: 'e4', type: 'subjective', marks: 4, text: 'Answer the following questions:', subQuestions: [{ id: 'es1', text: 'What is your name?', lines: 2, answer: 'Any name' }, { id: 'es2', text: 'Where do you live?', lines: 2 }] },
      { id: 'e5', type: 'trueFalse', marks: 1, text: 'Write True or False:', tfStyle: 'words', items: [{ id: 'et1', text: 'Fish can fly.', answer: false }] },
      { id: 'e6', type: 'table', marks: 2, text: 'Complete the table:', headerRow: true, rows: [['Singular', 'Plural'], ['child', ''], ['mouse', '']] },
    ],
  }],
})
