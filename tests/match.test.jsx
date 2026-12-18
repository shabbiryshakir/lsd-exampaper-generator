// Match the Columns: column B is truly jumbled, carries letters to write in the box, and the key gives the letter.
import { describe, it, expect, vi } from 'vitest'
vi.mock('../src/lib/activity', () => ({ logEvent: () => {}, trackWord: () => {} }))
const error = console.error
console.error = (m, ...a) => { if (!String(m).includes('useLayoutEffect does nothing')) error(m, ...a) }
import { renderToStaticMarkup } from 'react-dom/server'
import { buildBlocks, buildKeyBlocks } from '../src/components/PaperPreview'
import { DEFAULT_LAYOUT, matchOrder, matchAnswerRows, matchLetter } from '../src/lib/paper'

const isShift = (o) => o.every((x, i) => (x - i + o.length) % o.length === o[0] % o.length)

describe('Match the Columns order', () => {
  it('never prints an answer on its own pair\'s row', () => {
    for (let n = 2; n <= 12; n++) {
      for (let s = 0; s < 40; s++) {
        const o = matchOrder(n, `q${s}`)
        expect([...o].sort((a, b) => a - b)).toEqual([...Array(n).keys()])
        o.forEach((pair, row) => expect(pair).not.toBe(row))
      }
    }
  })
  it('with 4 or more pairs, the answers are not all moved by the same number of rows', () => {
    for (let n = 4; n <= 12; n++) for (let s = 0; s < 40; s++) expect(isShift(matchOrder(n, `q${s}`))).toBe(false)
  })
  it('is not the old "answer one row up" pattern', () => {
    const o = matchOrder(5, 'q1')
    expect(o).not.toEqual([1, 2, 3, 4, 0])
  })
  it('stays the same for the same question, and differs between questions', () => {
    expect(matchOrder(6, 'abc')).toEqual(matchOrder(6, 'abc'))
    const seen = new Set(Array.from({ length: 20 }, (_, s) => matchOrder(6, `q${s}`).join()))
    expect(seen.size).toBeGreaterThan(5)
  })
  it('handles 0 and 1 pairs', () => {
    expect(matchOrder(0, 'x')).toEqual([])
    expect(matchOrder(1, 'x')).toEqual([0])
  })
  it('answer rows are the inverse of the order', () => {
    const o = matchOrder(7, 'q9'), rows = matchAnswerRows(7, 'q9')
    o.forEach((pair, row) => expect(rows[pair]).toBe(row))
  })
})

describe('Match the Columns on the paper', () => {
  const pairs = [['Cat', 'Kitten'], ['Dog', 'Puppy'], ['Cow', 'Calf'], ['Hen', 'Chick'], ['Sheep', 'Lamb']].map(([right, left]) => ({ right, left }))
  const q = { id: 'm1', type: 'match', marks: 5, text: 'Match', pairs }
  const subjects = [{ id: 's', title: 'x', questions: [q] }]
  const layout = { ...DEFAULT_LAYOUT, language: 'en' }
  const rowsHtml = buildBlocks(subjects, layout).filter(b => /-p\d+$/.test(b.key)).map(b => renderToStaticMarkup(b.node))

  it('puts a letter beside every answer in column B, in order', () => {
    expect(rowsHtml).toHaveLength(5)
    rowsHtml.forEach((h, row) => expect(h).toContain(`${matchLetter(row, 'en')}</span>`))
  })
  it('prints the answers in the jumbled order', () => {
    const o = matchOrder(5, 'm1')
    rowsHtml.forEach((h, row) => expect(h).toContain(pairs[o[row]].left))
  })
  it('the answer key gives the letter that matches each pair', () => {
    const rows = matchAnswerRows(5, 'm1')
    const key = buildKeyBlocks(subjects, layout).filter(b => /^k-m1-\d+$/.test(b.key)).map(b => renderToStaticMarkup(b.node))
    expect(key).toHaveLength(5)
    key.forEach((h, i) => { expect(h).toContain(matchLetter(rows[i], 'en')); expect(h).toContain(pairs[i].left) })
  })
  it('uses Lisan letters on a Lisan paper', () => {
    const html = buildBlocks(subjects, DEFAULT_LAYOUT).filter(b => /-p\d+$/.test(b.key)).map(b => renderToStaticMarkup(b.node))
    expect(html[0]).toContain('(الف)')
  })
})
