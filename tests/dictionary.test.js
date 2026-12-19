// Shared dictionary: a teacher can add new words for everyone, but can't overwrite a word another teacher added.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const cloud = new Map()
const writes = []
vi.mock('../src/firebase', () => ({ db: {}, auth: {} }))
vi.mock('../src/lib/activity', () => ({ logEvent: () => {}, trackWord: () => {} }))
vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  doc: (_db, _col, id) => ({ id }),
  getDoc: async (ref) => ({ data: () => cloud.get(ref.id) }),
  getDocs: async () => ({ forEach: (f) => cloud.forEach((v, id) => f({ id, data: () => v })), docs: [] }),
  setDoc: async (ref, v) => { writes.push(ref.id); cloud.set(ref.id, v) },
  deleteDoc: async (ref) => { cloud.delete(ref.id) },
}))
const { teachWord, canChangeWord } = await import('../src/lib/dictionary')

const ali = { uid: 'ali', displayName: 'Ali' }
const burhan = { uid: 'burhan', displayName: 'Burhan' }

describe('who may change a shared word', () => {
  it('anyone may add a new word', () => expect(canChangeWord(undefined, 'ali')).toBe(true))
  it('the teacher who added it may change it', () => expect(canChangeWord({ by: 'ali' }, 'ali')).toBe(true))
  it('another teacher may not', () => expect(canChangeWord({ by: 'ali' }, 'burhan')).toBe(false))
  it('the admin may', () => expect(canChangeWord({ by: 'ali' }, 'admin', true)).toBe(true))
  it('signed out may not change an existing word', () => expect(canChangeWord({ by: 'ali' }, undefined)).toBe(false))
})

describe('teaching a word', () => {
  beforeEach(() => { cloud.clear(); writes.length = 0 })
  it('a new word is saved for everyone', async () => {
    expect(await teachWord(ali, 'kitab', 'كتاب')).toEqual({ saved: 'cloud' })
    expect(cloud.get('kitab')).toMatchObject({ lisan: 'كتاب', by: 'ali' })
  })
  it('another teacher\'s word is not overwritten; the fix stays on this device', async () => {
    cloud.set('kitab', { en: 'kitab', lisan: 'كتاب', by: 'ali', byName: 'Ali' })
    expect(await teachWord(burhan, 'kitab', 'كتابو')).toEqual({ saved: 'taken', byName: 'Ali' })
    expect(cloud.get('kitab').lisan).toBe('كتاب')
    expect(writes).toEqual([])
  })
  it('the teacher who added a word can correct it', async () => {
    cloud.set('kitab', { en: 'kitab', lisan: 'كتب', by: 'ali', byName: 'Ali' })
    expect(await teachWord(ali, 'kitab', 'كتاب')).toEqual({ saved: 'cloud' })
    expect(cloud.get('kitab').lisan).toBe('كتاب')
  })
  it('the admin can correct anyone\'s word', async () => {
    cloud.set('kitab', { en: 'kitab', lisan: 'كتب', by: 'ali', byName: 'Ali' })
    expect(await teachWord(burhan, 'kitab', 'كتاب', { admin: true })).toEqual({ saved: 'cloud' })
  })
  it('choosing the spelling already shared is fine and writes nothing', async () => {
    cloud.set('kitab', { en: 'kitab', lisan: 'كتاب', by: 'ali', byName: 'Ali' })
    expect(await teachWord(burhan, 'kitab', 'كتاب')).toEqual({ saved: 'cloud' })
    expect(writes).toEqual([])
  })
  it('signed out: kept on this device', async () => {
    expect(await teachWord(null, 'kitab', 'كتاب')).toEqual({ saved: 'device' })
  })
})
