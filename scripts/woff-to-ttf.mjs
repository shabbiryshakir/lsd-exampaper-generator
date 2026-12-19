// Turns a WOFF 1.0 font into a plain TrueType (.ttf) file, which Word can embed.
// Used once to make src/assets/fonts/NotoSerif-*.ttf from the @fontsource/noto-serif files:
//   node scripts/woff-to-ttf.mjs node_modules/@fontsource/noto-serif/files/noto-serif-latin-400-normal.woff src/assets/fonts/NotoSerif-Regular.ttf
import { readFileSync, writeFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

const [input, output] = process.argv.slice(2)
const woff = readFileSync(input)
if (woff.readUInt32BE(0) !== 0x774f4646) throw new Error(`${input} is not a WOFF 1.0 file`)
const flavor = woff.readUInt32BE(4)
const numTables = woff.readUInt16BE(12)
const tables = []
for (let i = 0; i < numTables; i++) {
  const o = 44 + i * 20
  const tag = woff.readUInt32BE(o), offset = woff.readUInt32BE(o + 4), compLength = woff.readUInt32BE(o + 8), origLength = woff.readUInt32BE(o + 12), checksum = woff.readUInt32BE(o + 16)
  const raw = woff.subarray(offset, offset + compLength)
  const data = compLength < origLength ? inflateSync(raw) : raw
  if (data.length !== origLength) throw new Error('bad table length')
  tables.push({ tag, checksum, data })
}
tables.sort((a, b) => a.tag - b.tag)
const pow = 2 ** Math.floor(Math.log2(numTables))
const head = Buffer.alloc(12 + numTables * 16)
head.writeUInt32BE(flavor, 0); head.writeUInt16BE(numTables, 4)
head.writeUInt16BE(pow * 16, 6); head.writeUInt16BE(Math.log2(pow), 8); head.writeUInt16BE(numTables * 16 - pow * 16, 10)
const parts = [head]
let offset = head.length
tables.forEach((t, i) => {
  const o = 12 + i * 16
  head.writeUInt32BE(t.tag, o); head.writeUInt32BE(t.checksum, o + 4); head.writeUInt32BE(offset, o + 8); head.writeUInt32BE(t.data.length, o + 12)
  const pad = (4 - (t.data.length % 4)) % 4
  parts.push(t.data, Buffer.alloc(pad))
  offset += t.data.length + pad
})
writeFileSync(output, Buffer.concat(parts))
console.log(`${output}: ${offset} bytes`)
