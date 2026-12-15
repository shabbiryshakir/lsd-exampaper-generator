import { describe, it, expect } from 'vitest'
import { draftLisan, draftLisanInPlace, hasEnglish } from '../src/lib/lisanDraft'
import { convertFinishedWord } from '../src/lib/englishTyping'
import { questionMarks, itemsMarks, subjectTotal, grandTotal, splitBlankText, blankCount, answerParts, normalizeLayout, normalizeSubjects, DEFAULT_LAYOUT, PAGE_PRESETS, DEFAULT_SCHOOL_INFO, LEGACY_SCHOOL_INFO, savedSchoolOf } from '../src/lib/paper'

describe('English → Lisan draft', () => {
  it('uses the dictionary for known names and joins', () => {
    expect(draftLisan('Murtaza & Fatema')).toBe('مرتضى و فاطمة')
    expect(draftLisan('Shabbir bhai Shakir')).toBe('شبير بھائي شاكر')
  })
  it('keeps line breaks, drops "the", never returns nothing for a new word', () => {
    expect(draftLisan('the Shakir family\nHusain bhai')).toBe('شاكر عائلة\nحسين بھائي')
    expect(draftLisan('Zoher').length).toBeGreaterThan(0)
    expect(draftLisan('')).toBe('')
    expect(draftLisan(null)).toBe('')
  })
  it('converts English inside a Lisan box and keeps the script', () => {
    expect(draftLisanInPlace('Murtaza bhai')).toBe('مرتضى بھائي')
    expect(draftLisanInPlace('ابن Shabbir bhai')).toBe('ابن شبير بھائي')
  })
  it('never touches Quran tokens, blanks or numbers', () => {
    const t = 'Murtaza {{q 2:255 b=3,7-9}} * 12'
    const out = draftLisanInPlace(t)
    expect(out).toContain('{{q 2:255 b=3,7-9}}')
    expect(out).toContain('مرتضى')
    expect(out).toContain('*')
    expect(out).toContain('12')
  })
  it('hasEnglish ignores tokens and single stray letters', () => {
    expect(hasEnglish('{{q 2:255}}')).toBe(false)
    expect(hasEnglish('بسم الله')).toBe(false)
    expect(hasEnglish('x')).toBe(false)
    expect(hasEnglish('bhai')).toBe(true)
    expect(hasEnglish('{{q 2:255}} ali')).toBe(true)
  })
})

describe('sub-question marks', () => {
  it('sum of sub-question marks replaces the typed question marks', () => {
    const q = { marks: 9, subQuestions: [{ marks: 2 }, { marks: '1.5' }, {}] }
    expect(itemsMarks(q)).toBe(3.5)
    expect(questionMarks(q)).toBe(3.5)
  })
  it('falls back to the typed marks when no sub-question has marks', () => {
    expect(questionMarks({ marks: '4', subQuestions: [{ text: 'a' }] })).toBe(4)
    expect(questionMarks({ marks: 'abc' })).toBe(0)
    expect(questionMarks({})).toBe(0)
  })
  it('works for every kind of sub-list', () => {
    expect(questionMarks({ items: [{ marks: 1 }, { marks: 2 }] })).toBe(3)
    expect(questionMarks({ blanks: [{ marks: 0.5 }, { marks: 0.5 }] })).toBe(1)
  })
  it('subject and paper totals follow', () => {
    const subjects = [
      { questions: [{ marks: 5 }, { subQuestions: [{ marks: 1 }, { marks: 2 }] }] },
      { questions: [{ items: [{ marks: 4 }] }] },
    ]
    expect(subjectTotal(subjects[0])).toBe(8)
    expect(grandTotal(subjects)).toBe(12)
  })
})

describe('fill-in-the-blanks', () => {
  it('* is a blank, ** a wider one', () => {
    const segs = splitBlankText('a * b ** c')
    expect(segs.filter(s => s.blank).map(s => s.size)).toEqual([1, 2])
    expect(blankCount('a * b ** c')).toBe(2)
    expect(blankCount('no blank')).toBe(0)
    expect(splitBlankText('').length).toBe(1)
    expect(splitBlankText(null)[0].text).toBe('')
  })
  it('several blanks take several answers; one blank keeps its answer whole', () => {
    expect(answerParts({ text: 'a * b *', answer: 'x / y' })).toEqual(['x', 'y'])
    expect(answerParts({ text: 'a * b *', answer: 'x | y، z' })).toEqual(['x', 'y', 'z'])
    expect(answerParts({ text: 'a *', answer: 'two words / here' })).toEqual(['two words / here'])
    expect(answerParts({ text: 'a *', answer: '' })).toEqual([])
    expect(answerParts({})).toEqual([])
  })
})

describe('layouts', () => {
  it('new papers start with the header + marks table', () => {
    expect(DEFAULT_LAYOUT.coverStyle).toBe('table')
    expect(PAGE_PRESETS.find(p => p.id === 'paper').patch.coverStyle).toBe('table')
  })
  it('papers saved before layouts existed keep their separate cover page', () => {
    expect(normalizeLayout(undefined).coverStyle).toBe('full')
    expect(normalizeLayout({ language: 'lsd' }).coverStyle).toBe('full')
    expect(normalizeLayout({ coverStyle: 'compact' }).coverStyle).toBe('compact')
    expect(normalizeLayout({ coverStyle: 'table' }).coverStyle).toBe('table')
    expect(normalizeLayout({ language: 'xx', studentFields: 'bad' }).language).toBe('lsd')
  })
  it('old papers still normalise', () => {
    expect(normalizeSubjects(null)).toEqual([])
    const s = normalizeSubjects([{ title: 'x', questions: [{ type: 'subjective', marks: 1, subQuestions: [{ text: 'a', lines: 2 }] }] }])
    expect(s[0].questions[0].subQuestions[0].lines).toBe(2)
  })
})

describe('Typing in English letters turns finished words into Lisan', () => {
  it('converts the word before the space and moves the caret with it', () => {
    const r = convertFinishedWord('Murtaza ', 8)
    expect(r.value).toBe('مرتضى ')
    expect(r.caret).toBe('مرتضى '.length)
  })
  it('works in the middle of a line and keeps what is after the caret', () => {
    const r = convertFinishedWord('ابن bhai  الدين', 9)
    expect(r.value).toBe('ابن بھائي  الدين')
    expect(r.caret).toBe('ابن بھائي '.length)
  })
  it('leaves single letters, Lisan script, numbers, blanks and Quran tokens alone', () => {
    expect(convertFinishedWord('a ', 2)).toBeNull()
    expect(convertFinishedWord('مرتضى ', 6)).toBeNull()
    expect(convertFinishedWord('12 ', 3)).toBeNull()
    expect(convertFinishedWord('** ', 3)).toBeNull()
    expect(convertFinishedWord('{{q 2:255 b=3 ', 14)).toBeNull()
  })
  it('only fires after a word boundary, never mid-word', () => {
    expect(convertFinishedWord('Murtaz', 6)).toBeNull()
    expect(convertFinishedWord('Murtaza,', 8).value).toBe('مرتضى,')
  })
})

describe('Part of an ayah (w=)', async () => {
  const { parseRich, formatToken } = await import('../src/lib/quran')
  it('reads and writes the chosen words', () => {
    const t = parseRich('{{q 2:255 w=3-6 b=4}}')[0].token
    expect([...t.words]).toEqual([3, 4, 5, 6])
    expect(formatToken(t)).toBe('{{q 2:255 b=4 w=3-6}}')
    expect(parseRich('{{q 2:255}}')[0].token.words).toBeNull()
  })
})

describe('Table cell sizes', async () => {
  const { tableColWidths, tableRowHeights, moveColumnLine, setColumnWidth, clampRowHeight, toCloud, fromCloud, TABLE_MIN_COL } = await import('../src/lib/paper')
  const sum = (a) => Math.round(a.reduce((x, y) => x + y, 0) * 10) / 10
  const q = { rows: [['a', 'b', 'c'], ['', '', '']] }
  it('old tables (no sizes) keep even columns and rows that fit their text', () => {
    expect(tableColWidths(q).map(w => Math.round(w * 100) / 100)).toEqual([33.33, 33.33, 33.33])
    expect(tableRowHeights(q)).toEqual([0, 0])
  })
  it('saved sizes are read back, and broken or missing ones are repaired', () => {
    expect(tableColWidths({ ...q, colWidths: [50, 25, 25] })).toEqual([50, 25, 25])
    expect(sum(tableColWidths({ ...q, colWidths: [60, 'x'] }))).toBe(100)       // a column added later gets the average
    expect(tableColWidths({ ...q, colWidths: [1, 1, 2] })).toEqual([25, 25, 50]) // always adds up to 100
    expect(tableRowHeights({ ...q, rowHeights: [3, -1, 9] })).toEqual([3, 0])    // one per row
    expect(tableRowHeights({ ...q, rowHeights: [99] })[0]).toBe(15)
  })
  it('dragging a line only changes the two columns beside it, never below the minimum', () => {
    expect(moveColumnLine([30, 40, 30], 0, 10)).toEqual([40, 30, 30])
    expect(moveColumnLine([30, 40, 30], 1, -100)).toEqual([30, TABLE_MIN_COL, 65])
    expect(moveColumnLine([50, 50], 1, 10)).toEqual([50, 50])
  })
  it('typing a width shares the rest between the other columns', () => {
    const w = setColumnWidth([25, 25, 50], 0, 50)
    expect(w[0]).toBe(50)
    expect(sum(w)).toBe(100)
    expect(w[2]).toBeGreaterThan(w[1])
  })
  it('row heights go in half lines; under 1½ lines is the normal height', () => {
    expect(clampRowHeight(2.3)).toBe(2.5)
    expect(clampRowHeight(1.2)).toBe(0)
    expect(clampRowHeight(40)).toBe(15)
  })
  it('sizes survive saving to the cloud', () => {
    const t = { ...q, colWidths: [50, 25, 25], rowHeights: [0, 3] }
    expect(fromCloud(toCloud(t))).toEqual(t)
    expect(normalizeSubjects([{ id: 's', questions: [{ id: 't', type: 'table', ...t }] }])[0].questions[0]).toMatchObject({ colWidths: [50, 25, 25], rowHeights: [0, 3] })
  })
})

describe('school name and logo', () => {
  it('a new teacher starts with no school, not Panjataniyah', () => {
    expect(DEFAULT_SCHOOL_INFO.nameAr).toBe('')
    expect(DEFAULT_SCHOOL_INFO.logo).toBe('')
    expect(LEGACY_SCHOOL_INFO.nameAr).toContain('پنجتنية')
  })
  it('reads the school a teacher saved, or nothing', () => {
    expect(savedSchoolOf({ schoolSettings: { nameAr: 'My school', logo: 'data:x' } })).toEqual({ nameAr: 'My school', logo: 'data:x' })
    expect(savedSchoolOf({ schoolSettings: { nameAr: 'Only name' } })).toEqual({ nameAr: 'Only name', logo: '' })
    expect(savedSchoolOf({})).toBeNull()
    expect(savedSchoolOf(null)).toBeNull()
  })
})
