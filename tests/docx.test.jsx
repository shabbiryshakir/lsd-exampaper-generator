// Word export: the .docx carries everything the preview shows, in the right order, direction, fonts and sizes.
import { describe, it, expect, beforeAll, vi } from 'vitest'
vi.mock('../src/lib/activity', () => ({ logEvent: () => {}, trackWord: () => {} }))
const error = console.error
console.error = (m, ...a) => { if (!String(m).includes('useLayoutEffect does nothing')) error(m, ...a) }
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildBlocks, buildKeyBlocks } from '../src/components/PaperPreview'
import {
  splitDirection, imageSize, dataUrlBytes, fontsNeeded, buildDocument, keyIsEmpty, paperFontPx, quranScale,
  CONTENT_W, PAGE_W, PAGE_H, FONT, gatherAssets, downloadDocx, DOCX_MIME,
} from '../src/lib/docx'
import { DEFAULT_LAYOUT, LANGUAGES, matchOrder, matchLetter, matchAnswerRows, questionNumbers, normalizeSubjects, newQuestion, QUESTION_TYPES } from '../src/lib/paper'
import { loadQuranFromDisk, docxBuffer, unzip, paragraphsOf } from './docxHelpers'
import { wordsOf as ayahWords, wordText } from '../src/lib/quran'
// The words of an ayah as the Quran data writes them.
const ayah = (s, a) => ayahWords(s, a).map(wordText)
import { lsdPaper, enPaper, PICTURE, TALL, LOGO } from './fixtures/wordPapers'

const NB = /[\u00A0\u2003]/g
const open = async (paper, mode = 'paper') => {
  const files = unzip(await docxBuffer(paper, mode))
  const xml = (n) => files[n]?.toString('utf8') || ''
  const doc = xml('word/document.xml')
  const headers = Object.keys(files).filter(n => /^word\/header\d+\.xml$/.test(n)).map(xml)
  const footers = Object.keys(files).filter(n => /^word\/footer\d+\.xml$/.test(n)).map(xml)
  return { files, xml, doc, paras: paragraphsOf(doc), text: paragraphsOf(doc).join('\n'), headers, footers }
}
// The paragraph whose text holds `needle`.
const paraXml = (doc, needle) => [...doc.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map(m => m[0]).find(p => paragraphsOf(p).join('').includes(needle)) || ''
// The words a preview block shows (tags stripped), to compare with the Word file.
const previewWords = (blocks) => blocks.flatMap(b => renderToStaticMarkup(b.node).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').split(/\s+/)).filter(Boolean)
const wordsOf = (text) => new Set(text.replace(NB, ' ').split(/[\s\t]+/).filter(Boolean))

beforeAll(loadQuranFromDisk)

describe('Text direction', () => {
  it('cuts mixed text into right-to-left and left-to-right pieces', () => {
    expect(splitDirection('ITS NO كيم لكهو؟', true)).toEqual([{ text: 'ITS NO ', rtl: false }, { text: 'كيم لكهو؟', rtl: true }])
    expect(splitDirection('Paper 1', true)).toEqual([{ text: 'Paper 1', rtl: false }])
    expect(splitDirection('(٥)', false)).toEqual([{ text: '(٥)', rtl: true }])
    expect(splitDirection('  ', true)).toEqual([{ text: '  ', rtl: true }])
    expect(splitDirection('', true)).toEqual([])
  })
})

describe('Pictures', () => {
  it('reads the size of PNG and JPEG pictures', () => {
    expect(imageSize(dataUrlBytes(PICTURE))).toEqual({ type: 'png', width: 320, height: 160 })
    expect(imageSize(dataUrlBytes(TALL))).toEqual({ type: 'jpg', width: 200, height: 400 })
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBe(null)
    expect(dataUrlBytes('https://example.com/a.png')).toBe(null)
  })
})

describe('Fonts inside the file', () => {
  it('a Lisan paper carries Kanz al Marjaan, and the Quran font it uses', () => {
    expect(fontsNeeded(lsdPaper())).toEqual({ kanz: true, mushaf: true, naskh: false, serif: false })
    expect(fontsNeeded(lsdPaper({ quranFont: 'naskh' }))).toEqual({ kanz: true, mushaf: false, naskh: true, serif: false })
    const noQuran = lsdPaper(); noQuran.subjects = noQuran.subjects.slice(1); noQuran.subjects[0].questions = noQuran.subjects[0].questions.filter(q => q.id !== 'q9')
    expect(fontsNeeded(noQuran).mushaf).toBe(false)
  })
  it('an English paper carries Noto Serif, and Kanz only when it has Arabic letters', () => {
    expect(fontsNeeded(enPaper())).toEqual({ kanz: false, mushaf: false, naskh: false, serif: true })
    expect(fontsNeeded({ ...enPaper(), school: { nameAr: 'مدرسة' } }).kanz).toBe(true)
  })
  it('embeds them by the names inside the font files, and tells Word to use them', async () => {
    const lsd = await open(lsdPaper())
    const table = lsd.xml('word/fontTable.xml')
    expect(table).toContain(`w:name="${FONT.kanz}"`)
    expect(table).toContain(`w:name="${FONT.mushaf}"`)
    expect(Object.keys(lsd.files).filter(n => n.startsWith('word/fonts/'))).toHaveLength(2)
    expect(lsd.xml('word/settings.xml')).toContain('w:embedTrueTypeFonts')
    expect(lsd.doc).toContain(`w:cs="${FONT.kanz}"`)
    expect(lsd.doc).toContain(`w:cs="${FONT.mushaf}"`)
    const en = await open(enPaper())
    expect(en.xml('word/fontTable.xml')).toContain(`w:name="${FONT.serif}"`)
    expect(en.xml('word/fontTable.xml')).toContain('w:embedBold')
    expect(en.xml('word/fontTable.xml')).not.toContain(FONT.kanz)
  })
  it('uses the text size of the paper', async () => {
    expect(paperFontPx(DEFAULT_LAYOUT)).toBe(20)
    expect(paperFontPx({ ...DEFAULT_LAYOUT, textSize: 'large' })).toBe(23)
    expect(paperFontPx({ language: 'en', textSize: 'small' })).toBe(14)
    expect(quranScale({ quranSize: 'xlarge' })).toBe(1.65)
    expect(quranScale({ quranFont: 'naskh' })).toBe(1.18)
    const small = await open(lsdPaper({ textSize: 'small' }))
    expect(small.xml('word/styles.xml')).toContain('<w:sz w:val="26"/>') // 17 px = 12.75 pt
    const normal = await open(lsdPaper())
    expect(normal.xml('word/styles.xml')).toContain('<w:sz w:val="30"/>') // 20 px = 15 pt
  })
})

describe('A Lisan paper in Word', () => {
  let W
  const paper = lsdPaper({ coverStyle: 'table' })
  beforeAll(async () => { W = await open(paper) })

  it('is an A4 page with the preview\'s margins and double border', () => {
    expect(W.doc).toContain(`<w:pgSz w:w="${PAGE_W}" w:h="${PAGE_H}"`)
    expect(W.doc).toMatch(/<w:pgMar w:top="737" w:right="850" w:bottom="567" w:left="850"/)
    expect(W.doc).toMatch(/<w:pgBorders[^>]*w:offsetFrom="page"[\s\S]*w:val="double"[^>]*w:space="17"/)
    expect(CONTENT_W).toBe(PAGE_W - 2 * 850)
    const plain = (async () => open(lsdPaper({ pageBorder: false })))()
    return plain.then(p => expect(p.doc).not.toContain('<w:pgBorders'))
  })

  it('is right to left: paragraphs, Lisan words and tables', () => {
    expect(paraXml(W.doc, 'مولى نو نام سو؟')).toContain('<w:bidi/>')
    expect(paraXml(W.doc, 'مولى نو نام سو؟')).toMatch(/<w:rtl\/>[\s\S]*مولى نو نام سو؟/)
    expect(W.doc).toContain('<w:bidiVisual/>')
    // English inside Lisan stays left to right.
    const its = paraXml(W.doc, 'ITS NO كيم لكهو؟')
    const latinRun = its.match(/<w:r>(?:(?!<w:r>)[\s\S])*?ITS NO (?:(?!<w:r>)[\s\S])*?<\/w:r>/)[0]
    expect(latinRun).not.toContain('<w:rtl')
    // Lisan is not Arabic: no red spell-check lines.
    expect(its).toContain('<w:noProof/>')
  })

  it('has the school header, exam, class, subjects, marks and student boxes on page 1', () => {
    expect(W.text).toContain(paper.school.nameAr)
    expect(W.text).toContain('الامتحان السنوي ١٤٤٧هـ')
    expect(W.text).toContain('الدرجة : الخامسة')
    expect(W.text).toContain('موضوع : تعليم القرآن ، اللغة')
    expect(W.text).toMatch(/مارکس : ٣٩\.٥/)
    expect(W.text).toContain('Paper\u00A01')
    expect(W.text).toContain('Time:\u00A01\u00A0Hr\u00A030\u00A0Mins')
    for (const f of ['نام :', 'ITS NO:', 'ROLL NO:']) expect(W.text).toContain(f)
    // Marks table: one row per subject and the total.
    for (const t of ['رقم', 'المواضيع', 'ماركس', 'المحصول', 'جملة']) expect(W.text).toContain(t)
    expect(W.paras.some(p => p.startsWith('٢') || p === '٢')).toBe(true)
    expect(W.files['word/media/image1.png'] || Object.keys(W.files).some(n => n.startsWith('word/media/'))).toBeTruthy()
  })

  it('puts the running header on the other pages and the footer on every page', () => {
    expect(W.doc).toContain('<w:titlePg/>')
    const running = W.headers.find(h => h.includes('Paper 1'))
    expect(paragraphsOf(running).join('')).toContain('الامتحان السنوي ١٤٤٧هـ')
    expect(paragraphsOf(running).join('')).toContain('الدرجة الخامسة')
    W.footers.forEach(f => {
      expect(f).toContain('PAGE')
      expect(f).toContain('NUMPAGES')
      expect(paragraphsOf(f).join('')).toMatch(/تعليم القرآن \/ اللغة|اللغة \/ تعليم القرآن/)
    })
  })

  it('numbers questions like the preview, skipping "no number" questions', () => {
    const qs = paper.subjects[1].questions
    const nums = questionNumbers(qs)
    qs.forEach((q, i) => {
      if (nums[i] === null || !(q.text || '').trim()) return
      const label = `س${LANGUAGES.lsd.num(nums[i] + 1)} :`
      expect(paraXml(W.doc, q.text)).toContain(label)
    })
    expect(paraXml(W.doc, 'بلا رقم')).toContain('س١٣ :')
  })

  it('prints question and sub-question marks at the end of the line, and hides them when asked', () => {
    expect(paraXml(W.doc, 'نيححسس سؤالو نا جوابو لكهو')).toMatch(/\t\(٣\.٥\)|<w:tab\/>[\s\S]*\(٣\.٥\)/)
    expect(paragraphsOf(paraXml(W.doc, 'مولى نو نام سو؟')).join('')).toMatch(/الف\)\tمولى نو نام سو؟\t\(٢\)/)
    expect(paragraphsOf(paraXml(W.doc, 'بلا رقم')).join('')).not.toContain('(٥)')
    expect(paraXml(W.doc, 'نيححسس سؤالو نا جوابو لكهو')).toContain('w:val="end"')
  })

  it('draws answer lines as dotted lines, one under each', () => {
    const lines = [...W.doc.matchAll(/<w:p>(?:(?!<w:p>)[\s\S])*?<w:between w:val="dotted"[\s\S]*?<\/w:p>/g)]
    const expected = paper.subjects.flatMap(s => s.questions).reduce((t, q) => t + (q.subQuestions || q.items || []).reduce((a, x) => a + (q.type === 'subjective' || q.type === 'quran' ? (x.lines || 0) : 0), 0) + (['textBlock', 'image'].includes(q.type) ? (q.lines || 0) : 0), 0)
    expect(lines.length).toBe(expected)
  })

  it('Quran ayat: one paragraph per ayah, tajweed colours, the ayah numbers, hidden words left as lines', () => {
    for (let a = 1; a <= 4; a++) expect(W.paras.some(p => p.includes(ayah(112, a).join(' ')))).toBe(true)
    // Each ayah of 112:1-4 has a paragraph of its own.
    expect(W.paras.filter(p => [1, 2, 3, 4].some(a => p.includes(ayah(112, a)[0])) && p.includes('۝')).length).toBeGreaterThanOrEqual(4)
    expect(W.doc).toMatch(/w:color w:val="(C47A00|0F9D8E|0B6BDC|2E9A3A|9AA0A6)"/)
    ;['۝١', '۝٢', '۝٣', '۝٤'].forEach(n => expect(W.text).toContain(n))
    // 1:2 with word 2 hidden: the word is in the file, white, with a line under it.
    expect(W.doc).toMatch(/<w:color w:val="FFFFFF"\/>[\s\S]{0,200}<w:u w:val="single" w:color="000000"\/>|<w:u w:val="single" w:color="000000"\/>[\s\S]{0,200}<w:color w:val="FFFFFF"\/>/)
    // A part of an ayah without the number ornament.
    const part = ayah(2, 255).slice(0, 5).join(' ')
    expect(W.text).toContain(part)
    expect(paragraphsOf(paraXml(W.doc, part)).join('')).not.toContain('۝')
    // Without tajweed colours the text is black.
    return open(lsdPaper({ quranColors: false })).then(p => expect(p.doc).not.toMatch(/w:color w:val="(C47A00|0F9D8E|0B6BDC|2E9A3A)"/))
  })

  it('Fill in the blanks: sorted word bank, and blanks as wide as the preview\'s', () => {
    const bank = paragraphsOf(paraXml(W.doc, 'المشرق')).join('').replace(NB, ' ').split(/\s+/).filter(Boolean)
    expect(bank).toEqual(['المشرق', 'كتاب', 'قلم'].sort((a, b) => a.localeCompare(b, 'ar')))
    expect(W.doc).toContain(`>${'\u2003'.repeat(7)}<`)
    expect(W.doc).toContain(`>${'\u2003'.repeat(12)}<`)
    expect(paragraphsOf(paraXml(W.doc, 'في الجملة')).join('').match(/\u2003+/g)).toHaveLength(2)
  })

  it('Match the Columns: the same jumbled order and letters as the preview', () => {
    const q = paper.subjects[1].questions.find(x => x.type === 'match')
    const order = matchOrder(q.pairs.length, q.id)
    const matchTable = [...W.doc.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].map(m => m[0]).find(t => t.includes(q.pairs[0].right) && t.includes('['))
    const tableRows = [...matchTable.matchAll(/<w:tr>[\s\S]*?<\/w:tr>/g)].map(m => m[0])
    expect(tableRows).toHaveLength(q.pairs.length)
    q.pairs.forEach((pair, i) => {
      const cells = [...tableRows[i].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(c => paragraphsOf(c[0]).join(''))
      expect(cells[0]).toBe(`${LANGUAGES.lsd.num(i + 1)}. ${pair.right}`)
      expect(cells[1]).toContain('[')
      expect(cells[2]).toBe(`${matchLetter(i, 'lsd')} ${q.pairs[order[i]].left}`)
    })
    // Columns 5 : 2 : 5, like the preview.
    const cols = [...matchTable.match(/<w:tblGrid>[\s\S]*?<\/w:tblGrid>/)[0].matchAll(/w:w="(\d+)"/g)].map(m => +m[1])
    expect(cols).toHaveLength(3)
    expect(Math.abs(cols[0] - cols[2])).toBeLessThanOrEqual(1)
    expect(Math.abs(cols[1] / cols[0] - 2 / 5)).toBeLessThan(0.01)
  })

  it('Multiple choice: every option with its circle, empty options left out, in a row or a column', () => {
    expect(paragraphsOf(paraXml(W.doc, 'مكتب')).join('').replace(NB, ' ')).toMatch(/○ كتب +○ كتاب +○ مكتب/)
    expect(paragraphsOf(paraXml(W.doc, 'طويل')).join('').match(/○/g)).toHaveLength(2)
    expect(W.paras.filter(p => /^○/.test(p) && /أزرق|أحمر/.test(p))).toHaveLength(2)
  })

  it('True / False: a box to tick, or the two words', () => {
    expect(paraXml(W.doc, 'الماء سائل')).toContain('<w:bdr ')
    expect(paragraphsOf(paraXml(W.doc, 'السمك يطير')).join('')).toContain(`( ${LANGUAGES.lsd.t.true} / ${LANGUAGES.lsd.t.false} )`)
  })

  it('Who said: the quotation, then dotted lines for the speaker and the listener (or the options)', () => {
    expect(W.text).toContain('« إني جاعل في الأرض خليفة »')
    const lines = paraXml(W.doc, 'المقول له')
    expect(lines.match(/w:leader="dot"/g)).toHaveLength(2)
    expect(paragraphsOf(paraXml(W.doc, 'موسى')).join('')).toContain('○')
  })

  it('Word list: the words in the chosen number of columns, each with a line', () => {
    const grid = W.doc.match(/<w:tblGrid>((?:<w:gridCol w:w="\d+"\/>)+)<\/w:tblGrid>(?:(?!<w:tblGrid>)[\s\S])*?الحسب/)[1]
    expect(grid.match(/gridCol/g)).toHaveLength(3)
    expect(paraXml(W.doc, 'الحسب')).toContain('w:leader="underscore"')
    expect(W.text).toContain('٤) النبل -')
  })

  it('Free text: every line of the passage, empty lines kept', () => {
    const i = W.paras.indexOf('السطر الأول من النص')
    expect(i).toBeGreaterThan(-1)
    expect(W.paras[i + 1]).toBe('')
    expect(W.paras[i + 2]).toBe('السطر الثالث')
  })

  it('Table: the teacher\'s column widths and row heights, header row shaded, ayat in cells', () => {
    const t = W.doc.match(/<w:tbl>(?:(?!<w:tbl>)[\s\S])*?المفرد[\s\S]*?<\/w:tbl>/)[0]
    const cols = [...t.match(/<w:tblGrid>[\s\S]*?<\/w:tblGrid>/)[0].matchAll(/w:w="(\d+)"/g)].map(m => +m[1])
    const sum = cols.reduce((a, b) => a + b, 0)
    expect(cols.map(c => Math.round((c * 100) / sum))).toEqual([50, 20, 30])
    const heights = [...t.matchAll(/<w:trHeight w:val="(\d+)" w:hRule="atLeast"\/>/g)].map(m => +m[1])
    expect(heights).toEqual([660, 2640, 660]) // 2.2 em, 4 x 2.2 em, 2.2 em at 15 pt
    expect(t).toContain('w:fill="F3F4F6"')
    expect(paragraphsOf(t).join('')).toContain(ayah(1, 1).join(' '))
    expect(t).toContain('<w:cantSplit/>')
  })

  it('Pictures: the size the teacher chose, and never taller than the preview allows', () => {
    const media = Object.keys(W.files).filter(n => n.startsWith('word/media/'))
    expect(media).toHaveLength(3) // logo + two pictures
    const extents = [...W.doc.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g)].map(m => [+m[1] / 9525, +m[2] / 9525])
    const half = extents.find(([w, h]) => Math.abs(w / h - 2) < 0.02)
    expect(half[0]).toBeCloseTo(((CONTENT_W - 360) / 15) * 0.5, 0)
    const tall = extents.find(([w, h]) => Math.abs(h / w - 2) < 0.02)
    expect(tall[1]).toBeCloseTo((200 * 96) / 25.4, 0) // capped at 200 mm, shape kept
    expect(W.text).toContain('شكل ١')
  })

  it('starts a new page where the teacher asked', () => {
    expect((W.doc.match(/<w:pageBreakBefore\/>/g) || []).length).toBe(2)
  })

  it('shows every word of every preview block', () => {
    const missing = [...new Set(previewWords(buildBlocks(paper.subjects, paper.layout)))].filter(w => !wordsOf(W.text).has(w) && !W.text.includes(w))
    expect(missing).toEqual([])
  })
})

describe('Every page style', () => {
  it('Exam paper, Full exam, Class test and Simple sheet each build, with their own first page', async () => {
    const table = await open(lsdPaper({ coverStyle: 'table' }))
    const full = await open(lsdPaper({ coverStyle: 'full' }))
    const compact = await open(lsdPaper({ coverStyle: 'compact' }))
    const none = await open(lsdPaper({ coverStyle: 'none', pageBorder: false, showFooter: false }))
    // Full exam: a cover page, then the questions on page 2.
    expect(full.doc).toContain('<w:titlePg/>')
    expect(full.paras.indexOf('الدرجة الخامسة')).toBeLessThan(full.paras.findIndex(p => p.startsWith('تعليم القرآن')))
    expect((full.doc.match(/<w:pageBreakBefore\/>/g) || []).length).toBe(3)
    // Class test: the strip with the paper number, time and marks.
    expect(compact.text).toContain('Paper 1 · Time: 1 Hr 30 Mins · Marks: 39.5')
    // Simple sheet: the running header on every page, Lisan page numbers, no border.
    expect(none.doc).not.toContain('<w:titlePg/>')
    expect(none.doc).toContain('w:fmt="hindiNumbers"')
    expect(none.footers.join('')).not.toContain('NUMPAGES')
    expect(table.doc).not.toContain('hindiNumbers')
    for (const p of [table, full, compact, none]) expect(p.text).toContain('مولى نو نام سو؟')
  })
})

describe('The answer key in Word', () => {
  let K
  const paper = lsdPaper({ coverStyle: 'table' })
  beforeAll(async () => { K = await open(paper, 'key') })

  it('has the answer-key title on every page and no student boxes', () => {
    expect(K.doc).not.toContain('<w:titlePg/>')
    expect(paragraphsOf(K.headers[0]).join('')).toContain('الجوابات — الامتحان السنوي ١٤٤٧هـ')
    expect(K.text).not.toContain('المحصول')
  })

  it('gives every answer: model answers, letters for Match, options, ✓/✗, filled blanks, hidden ayah words', () => {
    expect(K.text).toContain('سيدنا محمد')
    expect(K.text).toContain('سورة الإخلاص')
    const q = paper.subjects[1].questions.find(x => x.type === 'match')
    const rows = matchAnswerRows(q.pairs.length, q.id)
    q.pairs.forEach((p, i) => expect(K.text.replace(NB, ' ')).toContain(`${p.right}  ⟷  ${matchLetter(rows[i], 'lsd')} ${p.left}`))
    expect(K.text).toContain('(الف) كتب')
    expect(K.text).toContain(`✗ ${LANGUAGES.lsd.t.false}`)
    expect(K.text).toContain(`✓ ${LANGUAGES.lsd.t.true}`)
    expect(paraXml(K.doc, 'الشمس تطلع من')).toMatch(/<w:u w:val="single"[\s\S]*المشرق/)
    expect(K.text).toContain('كتاب')
    expect(K.text).toContain('الله تعالى للملائكة')
    expect(K.text).toContain('الحسب — الشرف')
    expect(K.text).toContain(LANGUAGES.lsd.keyNote)
    // The hidden word of 1:2 is shown, with a dotted line.
    expect(K.doc).toContain('<w:u w:val="dotted"')
    expect(K.doc).not.toContain('w:val="FFFFFF"')
  })

  it('shows every word of every answer-key block in the preview', () => {
    const missing = [...new Set(previewWords(buildKeyBlocks(paper.subjects, paper.layout)))].filter(w => !wordsOf(K.text).has(w) && !K.text.includes(w))
    expect(missing).toEqual([])
  })

  it('knows when the answer key is empty', () => {
    expect(keyIsEmpty(paper.subjects, paper.layout)).toBe(false)
    expect(keyIsEmpty([{ id: 's', title: 'x', questions: [newQuestion('mcq')] }], DEFAULT_LAYOUT)).toBe(true)
    expect(keyIsEmpty([], DEFAULT_LAYOUT)).toBe(true)
  })
})

describe('An English paper in Word', () => {
  it('is left to right, in Noto Serif, with English numbering and labels', async () => {
    const paper = enPaper({ coverStyle: 'compact' })
    const E = await open(paper)
    // Only the school name is written right to left (as in the preview, where it can be in Lisan).
    expect([...E.doc.matchAll(/<w:p>(?:(?!<w:p>)[\s\S])*?<w:bidi\/>[\s\S]*?<\/w:p>/g)].map(m => paragraphsOf(m[0]).join(''))).toEqual([paper.school.nameAr])
    expect(E.doc).not.toContain('<w:bidiVisual/>')
    expect(E.doc).toContain(`w:ascii="${FONT.serif}"`)
    expect(E.text).toContain('Q1.\u0020Fill in the blanks:\t(2)')
    expect(E.text).toContain('a)\tWhat is your name?')
    expect(E.text).toContain('( True / False )')
    const q = paper.subjects[0].questions.find(x => x.type === 'match')
    const order = matchOrder(3, q.id)
    q.pairs.forEach((p, i) => expect(E.text).toContain(`${matchLetter(i, 'en')} ${q.pairs[order[i]].left}`))
    const missing = [...new Set(previewWords(buildBlocks(paper.subjects, paper.layout)))].filter(w => !wordsOf(E.text).has(w) && !E.text.includes(w))
    expect(missing).toEqual([])
    const key = await open(paper, 'key')
    expect(key.text).toContain('Any name')
    expect(key.text).toContain('(b) table')
  })
})

describe('Any paper opens without a problem', () => {
  it('a new empty paper, every new question type, and old or damaged papers', async () => {
    const empty = { header: { className: '', examName: '', hijriYear: '', paperNumber: '', time: '' }, school: null, layout: DEFAULT_LAYOUT, subjects: [] }
    for (const mode of ['paper', 'key']) expect((await docxBuffer(empty, mode)).length).toBeGreaterThan(1000)
    for (const language of ['lsd', 'en']) {
      const subjects = [{ id: 's', title: 'All types', questions: QUESTION_TYPES.map(t => newQuestion(t.type, language)) }]
      const layout = { ...DEFAULT_LAYOUT, language }
      for (const coverStyle of ['table', 'full', 'compact', 'none']) {
        for (const mode of ['paper', 'key']) expect((await docxBuffer({ header: empty.header, school: { nameAr: 'x', logo: '' }, layout: { ...layout, coverStyle }, subjects }, mode)).length).toBeGreaterThan(1000)
      }
    }
    const damaged = normalizeSubjects([{ title: null, questions: [
      { type: 'table', rows: [['a'], ['b', 'c', 'd']], colWidths: ['x', -1] }, { type: 'match' }, { type: 'mcq', items: [{ text: null, options: null }] },
      { type: 'image', src: 'data:image/webp;base64,AAAA', width: 'wide' }, { type: 'quran', items: [{ text: '{{q 999:1}}' }] }, { text: 5 },
    ] }])
    const D2 = await open({ ...empty, subjects: damaged })
    expect(D2.text).toContain('[ picture ]')
    expect(D2.text).toContain('ayah not found')
  })

  it('a long paper is quick to make', async () => {
    const base = lsdPaper()
    const many = { ...base, subjects: Array.from({ length: 10 }, (_, i) => ({ ...base.subjects[1], id: `s${i}`, title: `subject ${i}`, questions: base.subjects[1].questions.map(q => ({ ...q, id: `${q.id}-${i}` })) })) }
    const t = Date.now()
    await docxBuffer(many)
    expect(Date.now() - t).toBeLessThan(5000)
  })
})

describe('In the browser', () => {
  it('fetches only the fonts the paper needs, reads the pictures and downloads a .docx', async () => {
    const asked = []
    const realFetch = globalThis.fetch
    globalThis.fetch = async (url) => {
      asked.push(String(url))
      const file = String(url).includes('KanzAlMarjaan') ? 'public/fonts/KanzAlMarjaan.ttf' : String(url).includes('UthmanicHafs') ? 'public/fonts/UthmanicHafs.ttf' : null
      if (!file) return { ok: false, status: 404 }
      const b = readFileSync(new URL(`../${file}`, import.meta.url))
      return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }
    }
    const saved = {}
    const doc0 = globalThis.document, URL0 = globalThis.URL.createObjectURL
    globalThis.document = { createElement: () => ({ click() { saved.clicked = true }, remove() {}, set href(v) { saved.href = v }, set download(v) { saved.name = v } }), body: { appendChild() {} } }
    globalThis.URL.createObjectURL = (blob) => { saved.blob = blob; return 'blob:x' }
    try {
      const paper = { ...lsdPaper(), mode: 'paper' }
      const assets = await gatherAssets(paper)
      expect(assets.fonts.kanz.length).toBeGreaterThan(100000)
      expect(assets.fonts.mushaf.length).toBeGreaterThan(100000)
      expect(assets.fonts.naskh).toBe(null)
      expect(assets.images.size).toBe(3)
      expect(asked.filter(u => u.includes('Scheherazade') || u.includes('NotoSerif'))).toEqual([])
      await downloadDocx(paper, 'Paper - 1447: "x".docx')
      expect(saved.clicked).toBe(true)
      expect(saved.name).toBe('Paper - 1447 x .docx')
      expect(saved.blob.type).toBe(DOCX_MIME)
      expect(saved.blob.size).toBeGreaterThan(100000)
    } finally {
      globalThis.fetch = realFetch; globalThis.document = doc0; globalThis.URL.createObjectURL = URL0
    }
  })
})
