// Two teachers editing the same paper: changes to the same question are merged, not lost.
import { describe, it, expect } from 'vitest'
import { mergePaper, mergeQuestion } from '../src/lib/merge'

const paper = (questions) => ({ header: { examName: 'Annual' }, layout: { language: 'lsd' }, subjects: [{ id: 's1', title: 'Lisan', questions }] })
const clone = (x) => JSON.parse(JSON.stringify(x))
const q1 = { id: 'q1', type: 'subjective', text: 'Old wording', marks: 4, subQuestions: [{ id: 'a', text: 'first', lines: 3 }, { id: 'b', text: 'second', lines: 3 }] }

describe('two teachers edit the same question at once', () => {
  it('one changes the wording, the other the marks: both survive', () => {
    const base = paper([q1])
    const local = clone(base); local.subjects[0].questions[0].text = 'New wording'
    const remote = clone(base); remote.subjects[0].questions[0].marks = 6
    const q = mergePaper(base, local, remote).subjects[0].questions[0]
    expect(q.text).toBe('New wording')
    expect(q.marks).toBe(6)
  })
  it('it works the same whichever device saves first', () => {
    const base = paper([q1])
    const a = clone(base); a.subjects[0].questions[0].text = 'New wording'
    const b = clone(base); b.subjects[0].questions[0].marks = 6
    expect(mergePaper(base, a, b)).toEqual(mergePaper(base, b, a))
  })
  it('each teacher edits a different sub-question: both survive', () => {
    const base = paper([q1])
    const local = clone(base); local.subjects[0].questions[0].subQuestions[0].text = 'first, fixed'
    const remote = clone(base); remote.subjects[0].questions[0].subQuestions[1].lines = 5
    const sq = mergePaper(base, local, remote).subjects[0].questions[0].subQuestions
    expect(sq[0].text).toBe('first, fixed')
    expect(sq[1].lines).toBe(5)
  })
  it('one adds a sub-question while the other changes the marks', () => {
    const base = paper([q1])
    const local = clone(base); local.subjects[0].questions[0].subQuestions.push({ id: 'c', text: 'third', lines: 2 })
    const remote = clone(base); remote.subjects[0].questions[0].marks = 6
    const q = mergePaper(base, local, remote).subjects[0].questions[0]
    expect(q.subQuestions.map(x => x.id)).toEqual(['a', 'b', 'c'])
    expect(q.marks).toBe(6)
  })
  it('different match pairs and different table cells are both kept', () => {
    const match = { id: 'm', type: 'match', text: 'Match', pairs: [{ right: 'A', left: '1' }, { right: 'B', left: '2' }] }
    const table = { id: 't', type: 'table', rows: [['x', 'y'], ['', '']] }
    const base = paper([match, table])
    const local = clone(base); local.subjects[0].questions[0].pairs[0].left = 'one'; local.subjects[0].questions[1].rows[1][0] = 'L'
    const remote = clone(base); remote.subjects[0].questions[0].pairs[1].right = 'Bee'; remote.subjects[0].questions[1].rows[1][1] = 'R'
    const [m, t] = mergePaper(base, local, remote).subjects[0].questions
    expect(m.pairs).toEqual([{ right: 'A', left: 'one' }, { right: 'Bee', left: '2' }])
    expect(t.rows).toEqual([['x', 'y'], ['L', 'R']])
  })
  it('MCQ: one fixes an option, the other sets the answer', () => {
    const mcq = { id: 'q', type: 'mcq', items: [{ id: 'i', text: 'Which?', options: ['a', 'b', 'c'], answer: null }] }
    const base = paper([mcq])
    const local = clone(base); local.subjects[0].questions[0].items[0].options[1] = 'bee'
    const remote = clone(base); remote.subjects[0].questions[0].items[0].answer = 2
    expect(mergePaper(base, local, remote).subjects[0].questions[0].items[0]).toEqual({ id: 'i', text: 'Which?', options: ['a', 'bee', 'c'], answer: 2 })
  })
  it('both change the very same field: this device\'s version is kept, as before', () => {
    const base = paper([q1])
    const local = clone(base); local.subjects[0].questions[0].text = 'Mine'
    const remote = clone(base); remote.subjects[0].questions[0].text = 'Theirs'; remote.subjects[0].questions[0].marks = 6
    const q = mergePaper(base, local, remote).subjects[0].questions[0]
    expect(q.text).toBe('Mine')
    expect(q.marks).toBe(6)
  })
  it('a field one teacher removed and the other left alone stays removed', () => {
    const b = { id: 'q', type: 'subjective', text: 't', hideMarks: true }
    const l = { id: 'q', type: 'subjective', text: 't' }
    const r = { id: 'q', type: 'subjective', text: 't2', hideMarks: true }
    expect(mergeQuestion(b, l, r)).toEqual({ id: 'q', type: 'subjective', text: 't2' })
  })
  it('both changed the kind of question: this device\'s question is kept whole', () => {
    const b = { id: 'q', type: 'subjective', text: 't' }
    expect(mergeQuestion(b, { id: 'q', type: 'mcq', items: [] }, { id: 'q', type: 'match', pairs: [] })).toEqual({ id: 'q', type: 'mcq', items: [] })
  })
})
