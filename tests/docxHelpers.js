// Helpers for the Word export tests: the Quran data and fonts from disk, and a small reader for the .docx (zip) file.
import { readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { Packer } from 'docx'
import { buildDocument, fontsNeeded, imageSize, dataUrlBytes, pictureSources } from '../src/lib/docx'
import { loadQuran } from '../src/lib/quran'

const root = (f) => fileURLToPath(new URL(`../${f}`, import.meta.url))

// The app fetches quran.json from the server; the tests read it from public/.
export async function loadQuranFromDisk() {
  const real = globalThis.fetch
  globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(root('public/quran/quran.json'), 'utf8')) })
  try { await loadQuran() } finally { globalThis.fetch = real }
}

const FONT_FILES = { kanz: 'public/fonts/KanzAlMarjaan.ttf', mushaf: 'public/fonts/UthmanicHafs.ttf', naskh: 'public/fonts/ScheherazadeNew.ttf', serif: 'src/assets/fonts/NotoSerif-Regular.ttf', serifBold: 'src/assets/fonts/NotoSerif-Bold.ttf' }
const fontBytes = (k) => new Uint8Array(readFileSync(root(FONT_FILES[k])))

// The same assets the browser gathers, read from disk.
export function assetsFor(paper, mode = 'paper') {
  const need = fontsNeeded(paper)
  const fonts = {}
  for (const k of ['kanz', 'mushaf', 'naskh', 'serif']) if (need[k]) fonts[k] = fontBytes(k)
  if (need.serif) fonts.serifBold = fontBytes('serifBold')
  const images = new Map()
  pictureSources({ ...paper, mode }).forEach(src => { const data = dataUrlBytes(src); images.set(src, { data, ...imageSize(data) }) })
  return { fonts, images }
}

export async function docxBuffer(paper, mode = 'paper') {
  return Packer.toBuffer(buildDocument({ ...paper, mode, assets: assetsFor(paper, mode) }))
}

// Reads every file of a zip into { name: Buffer }.
export function unzip(buf) {
  const files = {}
  let eocd = buf.length - 22
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10)
    const size = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const raw = buf.subarray(start, start + size)
    files[name] = method === 8 ? inflateRawSync(raw) : Buffer.from(raw)
    p += 46 + nameLen + extraLen + commentLen
  }
  return files
}

// All the text Word shows for a part, paragraph by paragraph (tabs as \t).
export function paragraphsOf(xml) {
  return [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map(m => [...m[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)].map(t => (t[0] === '<w:tab/>' ? '\t' : t[1])).join(''))
    .map(s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"))
}
