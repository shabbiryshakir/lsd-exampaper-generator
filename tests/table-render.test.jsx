// The table's sizes reach the printed paper (the PDF is a picture of these pages) and the editor.
import { describe, it, expect, vi } from 'vitest'
// The editor logs usage to Firebase; not needed here.
vi.mock('../src/lib/activity', () => ({ logEvent: () => {}, trackWord: () => {} }))
// React warns that layout effects don't run in a server render; that is expected here.
const error = console.error
console.error = (m, ...a) => { if (!String(m).includes('useLayoutEffect does nothing')) error(m, ...a) }
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { buildBlocks } from '../src/components/PaperPreview'
import QuestionEditor, { EditorContext, editorContextFor } from '../src/components/QuestionEditor'
import { DEFAULT_LAYOUT } from '../src/lib/paper'

const table = (extra = {}) => ({ id: 't1', type: 'table', marks: 3, text: 'جدول', headerRow: true, rows: [['المفرد', 'الجمع', 'الضد'], ['كتاب', '', ''], ['قلم', '', '']], ...extra })
const rowsHtml = (q, layout = DEFAULT_LAYOUT) => buildBlocks([{ id: 's', title: 'x', questions: [q] }], layout).filter(b => /-r\d+$/.test(b.key)).map(b => renderToStaticMarkup(b.node))

describe('Table sizes on the paper', () => {
  it('an old table prints with even columns and the normal row height, as before', () => {
    const html = rowsHtml(table())
    expect(html).toHaveLength(3)
    expect(html[0]).toContain('grid-template-columns:minmax(0, 33.33fr) minmax(0, 33.33fr) minmax(0, 33.33fr)')
    expect(html.join('')).not.toContain('min-height:')
  })
  it('set widths and heights are printed, in Lisan and English papers alike', () => {
    for (const language of ['lsd', 'en']) {
      const html = rowsHtml(table({ colWidths: [50, 20, 30], rowHeights: [0, 4, 0] }), { ...DEFAULT_LAYOUT, language })
      html.forEach(h => expect(h).toContain('grid-template-columns:minmax(0, 50.00fr) minmax(0, 20.00fr) minmax(0, 30.00fr)'))
      expect(html[1]).toContain('min-height:8.8em')
      expect(html[0]).not.toContain('min-height:')
    }
  })
})

describe('Table editor', () => {
  const render = (q, language = 'lsd') => renderToStaticMarkup(createElement(EditorContext.Provider, { value: editorContextFor({ ...DEFAULT_LAYOUT, language }, false) },
    createElement(QuestionEditor, { q, onChange: () => {}, layout: { ...DEFAULT_LAYOUT, language } })))
  it('shows a drag line between every two columns and under every row', () => {
    const html = render(table({ colWidths: [50, 20, 30], rowHeights: [0, 4, 0] }))
    expect((html.match(/table-col-handle/g) || []).length).toBe(2)
    expect((html.match(/table-row-handle/g) || []).length).toBe(9)
    expect(html).toContain('width:50%')
    expect(html).toContain('inset-inline-start:50%')
    expect(html).toContain('inset-inline-start:70%')
    expect(html).toContain('height:176px')
  })
  it('opens tables saved before sizes existed', () => {
    const html = render(table(), 'en')
    expect((html.match(/table-col-handle/g) || []).length).toBe(2)
    expect(html).toContain('Cell sizes')
  })
})
