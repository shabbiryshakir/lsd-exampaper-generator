// The admin Activity tab: every teacher shows up, paper work included, and typing bursts don't crowd the list.
import { describe, it, expect, vi } from 'vitest'
vi.mock('../src/firebase', () => ({ db: {}, auth: {} }))
import { buildActivity } from '../src/components/ActivityTab'

const now = new Date('2026-12-15T12:00:00Z').getTime()
const iso = (minAgo) => new Date(now - minAgo * 60000).toISOString()

describe('Activity tab', () => {
  const v = buildActivity({
    now,
    users: [{ id: 'a', displayName: 'Aliasgar', lastSeen: iso(600) }, { id: 'c', displayName: 'Classic teacher' }],
    presence: [{ id: 'a', name: 'Aliasgar', lastSeen: iso(1), installed: true }],
    papers: [
      { id: 'p1', userId: 'c', authorName: 'Classic teacher', lastEdited: iso(30), header: { examName: 'Annual', className: 'Grade 4' } },
      { id: 'p2', userId: 'a', lastEdited: iso(2000), lastEditedBy: { uid: 'b', name: 'Burhan' }, header: { examName: 'Mid term' } },
    ],
    events: [
      ...Array.from({ length: 50 }, (_, i) => ({ id: `t${i}`, userId: 'a', name: 'Aliasgar', type: 'lisan_typing', at: iso(i), data: { words: [['kitab', 'كتاب']] } })),
      { id: 'e1', userId: 'a', name: 'Aliasgar', type: 'pdf_download', at: iso(5), data: { title: 'Annual — Grade 5' } },
      { id: 'e2', userId: 'a', name: 'Aliasgar', type: 'open', at: iso(10) },
    ],
  })
  it('lists every teacher: from accounts, presence, papers and colleagues who edited', () => {
    expect(v.teachers.map(t => t.id).sort()).toEqual(['a', 'b', 'c'])
  })
  it('a teacher with no logged events still shows their paper work', () => {
    const c = v.teachers.find(t => t.id === 'c')
    expect(c.lastWhat).toContain('Annual — Grade 4')
    expect(c.papers).toBe(1)
    expect(v.feed.some(e => e.userId === 'c' && e.type === 'paper_last_edit')).toBe(true)
  })
  it('typing bursts stay out of the activity list', () => {
    expect(v.feed.some(e => e.type === 'lisan_typing')).toBe(false)
    expect(v.feed[0].type).toBe('pdf_download')
    expect(v.use.length).toBe(50)
  })
  it('counts and online state per teacher', () => {
    const a = v.teachers.find(t => t.id === 'a')
    expect(a.online).toBe(true)
    expect(a.pdfs).toBe(1)
    expect(a.opens).toBe(1)
    expect(v.activeToday).toBe(2)
  })
})
