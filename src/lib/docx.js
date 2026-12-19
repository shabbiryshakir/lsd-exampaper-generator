// WORD EXPORT
// Makes the paper (or its answer key) as an editable Word file (.docx), in the teacher's browser: no server,
// nothing uploaded, nothing to pay. It is built from the same paper data the preview draws, with the same
// wording, numbering, marks, Match the Columns order, table sizes, pictures, Quran text and page style, so
// what the teacher sees in the preview is what opens in Word. Word then lays the text out into pages itself,
// so a page can end at a different line than in the preview.
//
// The fonts the paper uses (Kanz al Marjaan for Lisan, the Quran fonts, Noto Serif for English) are put inside
// the file, so Word on a computer shows the paper in the right letters even where the fonts are not installed.
import * as D from 'docx'
import {
  langOf, subjectTotal, grandTotal, subLabel, questionLabel, parseMarks, questionMarks, splitBlankText, answerParts,
  ANSWER_SEP, questionNumbers, optionLetter, matchOrder, matchLetter, matchAnswerRows, hasAnswers, expectsAnswer,
  tableColCount, tableColWidths, tableRowHeights, TABLE_LINE_EM,
} from './paper'
import { parseRich, splitToken, tokenWords, ruleClass, ayahNumber, hasQuranBlanks, blankedWords, quranReady, loadQuran } from './quran'
import serifRegularUrl from '../assets/fonts/NotoSerif-Regular.ttf?url'
import serifBoldUrl from '../assets/fonts/NotoSerif-Bold.ttf?url'

// ---------------------------------------------------------------------------
// Sizes. Word measures in twips (1/20 pt); the preview in CSS pixels (1 px = 0.75 pt = 15 twips).
// ---------------------------------------------------------------------------
const TW_MM = 1440 / 25.4;
const mm = (x) => Math.round(x * TW_MM);
const px = (x) => Math.round(x * 15);
// The A4 sheet of the preview: 210 x 297 mm, 13 mm top, 15 mm sides, 10 mm bottom, double border 6 mm in.
export const PAGE_W = mm(210);
export const PAGE_H = mm(297);
export const SIDE = mm(15);
export const CONTENT_W = PAGE_W - 2 * SIDE;
const EMU_PX = 9525; // pictures are sized in pixels at 96 per inch

// Fonts, by the names inside the font files (Word finds an embedded font by that name).
export const FONT = {
  kanz: 'AL-KANZ',                          // public/fonts/KanzAlMarjaan.ttf
  mushaf: 'KFGQPC HAFS Uthmanic Script',    // public/fonts/UthmanicHafs.ttf
  naskh: 'Scheherazade New',                // public/fonts/ScheherazadeNew.ttf
  serif: 'Noto Serif',                      // src/assets/fonts/NotoSerif-*.ttf
  sans: 'Arial',
};

// Tajweed colours, the same as in index.css.
const TAJWEED = {
  'tj-madda_normal': 'C47A00', 'tj-madda_permissible': 'E8710A', 'tj-madda_obligatory': 'E0431A', 'tj-madda_necessary': 'C62828',
  'tj-qalaqah': '0F9D8E', 'tj-tafkhim': '0B6BDC', 'tj-ghunnah': '2E9A3A', 'tj-idgham_ghunnah': '2E9A3A',
  'tj-ikhafa': '4AA84F', 'tj-ikhafa_shafawi': '4AA84F', 'tj-idgham_shafawi': '4AA84F', 'tj-iqlab': '14907F',
  'tj-idgham_mutajanisayn': '6B46C1', 'tj-idgham_mutaqaribayn': '4C5BBF',
  'tj-idgham_wo_ghunnah': '9AA0A6', 'tj-ham_wasl': '9AA0A6', 'tj-laam_shamsiyah': '9AA0A6', 'tj-slnt': '9AA0A6',
};
const GRAY = { 50: 'F9FAFB', 100: 'F3F4F6', 400: '9CA3AF', 500: '6B7280', 600: '4B5563', line: '555555', pending: '94A3B8', missing: 'DC2626' };

// Text size and line height of the sheet (index.css: .a4-sheet, .size-*, .lang-en).
export const paperFontPx = (layout) => {
  const en = layout?.language === 'en';
  const size = layout?.textSize || 'normal';
  if (en) return size === 'small' ? 14 : size === 'large' ? 18.5 : 16;
  return size === 'small' ? 17 : size === 'large' ? 23 : 20;
};
// Quran text size, relative to the text around it (index.css: --quran-scale).
export const quranScale = (layout) => {
  const s = layout?.quranSize;
  if (s === 'small') return 1.05;
  if (s === 'large') return 1.4;
  if (s === 'xlarge') return 1.65;
  return layout?.quranFont === 'naskh' ? 1.18 : 1.2;
};

// ---------------------------------------------------------------------------
// Text direction. Lisan and Arabic letters are written right to left, English letters left to right.
// A text is cut into pieces of one direction each, so Word uses the right font and order for every piece.
// Spaces, digits and punctuation go with the piece before them.
// ---------------------------------------------------------------------------
const STRONG_R = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const STRONG_L = /[A-Za-z\u00AA\u00B5\u00BA\u00C0-\u02B8\u0370-\u03FF\u0400-\u052F\u1E00-\u1FFF]/;
export const hasArabicScript = (s) => STRONG_R.test(String(s ?? ''));
export function splitDirection(text, baseRtl) {
  const out = [];
  let lead = '';
  for (const ch of String(text ?? '')) {
    const dir = STRONG_R.test(ch) ? true : STRONG_L.test(ch) ? false : null;
    const last = out[out.length - 1];
    if (dir === null) { if (last) last.text += ch; else lead += ch; continue; }
    if (last && last.rtl === dir) last.text += ch;
    else { out.push({ text: lead + ch, rtl: dir }); lead = ''; }
  }
  if (lead) out.push({ text: lead, rtl: !!baseRtl });
  return out;
}

// ---------------------------------------------------------------------------
// Context: everything the converter needs to know about the paper's look.
// ---------------------------------------------------------------------------
export function makeContext(layout, { images } = {}) {
  const L = langOf(layout);
  const rtl = L.dir === 'rtl';
  const fs = paperFontPx(layout);
  const lh = layout?.language === 'en' ? 1.7 : 1.6;
  const ctx = {
    layout, L, rtl, lang: layout?.language || 'lsd', fs, lh,
    latinFont: rtl ? FONT.kanz : FONT.serif,
    quranFont: layout?.quranFont === 'naskh' ? FONT.naskh : FONT.mushaf,
    qScale: quranScale(layout),
    qColors: layout?.quranColors !== false,
    images: images || new Map(),
  };
  ctx.hp = (em = 1) => Math.max(2, Math.round(fs * 0.75 * em * 2));   // font size in half-points
  ctx.tw = (em = 1) => Math.round(fs * 0.75 * em * 20);               // length in twips
  ctx.line = ctx.tw(lh);                                              // normal line height
  return ctx;
}

const fontFor = (ctx, kind) => {
  if (kind === 'sans') return { ascii: FONT.sans, hAnsi: FONT.sans, cs: FONT.sans, eastAsia: FONT.sans };
  if (kind === 'quran') return { ascii: ctx.quranFont, hAnsi: ctx.quranFont, cs: ctx.quranFont, eastAsia: ctx.quranFont };
  if (kind === 'arabic') return { ascii: FONT.kanz, hAnsi: FONT.kanz, cs: FONT.kanz, eastAsia: FONT.kanz };
  return { ascii: ctx.latinFont, hAnsi: ctx.latinFont, cs: FONT.kanz, eastAsia: ctx.latinFont };
};

// One run of text in one direction. `st` = { em, bold, italic, underline: true|'dotted', color, font, box }
const textRun = (ctx, text, st = {}, rtl = ctx.rtl) => {
  const size = ctx.hp(st.em || 1);
  return new D.TextRun({
    text,
    size, sizeComplexScript: size,
    bold: !!st.bold, boldComplexScript: !!st.bold,
    italics: !!st.italic, italicsComplexScript: !!st.italic,
    underline: st.underline ? { type: st.underline === 'dotted' ? D.UnderlineType.DOTTED : D.UnderlineType.SINGLE, color: '000000' } : undefined,
    color: st.color,
    font: fontFor(ctx, st.font),
    rightToLeft: rtl || undefined,
    // Lisan ud Dawat is not Arabic: Word's Arabic spell check would underline every word.
    noProof: ctx.rtl || rtl ? true : undefined,
    language: rtl ? { bidirectional: 'ar-SA' } : undefined,
    border: st.box ? { style: D.BorderStyle.SINGLE, size: 12, color: '000000', space: 0 } : undefined,
  });
};

// Plain text (may hold new lines) as runs.
export function plainRuns(ctx, text, st = {}) {
  const out = [];
  String(text ?? '').split('\n').forEach((line, i) => {
    if (i > 0) out.push(new D.TextRun({ break: 1 }));
    splitDirection(line, ctx.rtl).forEach(seg => out.push(textRun(ctx, seg.text, st, seg.rtl)));
  });
  return out;
}

// One ayah token as Quran text, word by word, with tajweed colours. Hidden words (a fill-in-the-blanks inside
// the ayah) keep their width but are not drawn: a line under an invisible word, as in the preview.
// `reveal` (answer key) shows them, with a dotted line.
export function quranRuns(ctx, token, st = {}, reveal = false) {
  const em = (st.em || 1) * ctx.qScale;
  if (!quranReady()) return [textRun(ctx, `﴾ Quran ${token.s}:${token.from}${token.to > token.from ? `–${token.to}` : ''} ﴿`, { em: (st.em || 1) * 0.8, font: 'sans', color: GRAY.pending }, false)];
  const words = tokenWords(token);
  if (!words) return [textRun(ctx, `{{q ${token.s}:${token.from}}} — ayah not found`, { em: (st.em || 1) * 0.8, font: 'sans', color: GRAY.missing }, false)];
  const q = { em, font: 'quran' };
  const out = [];
  words.forEach(({ a, i, w, last }, n) => {
    if (n > 0) out.push(textRun(ctx, ' ', q, true));
    const hidden = token.blanks.has(i);
    w.forEach(p => {
      const color = hidden ? (reveal ? undefined : 'FFFFFF') : (ctx.qColors ? TAJWEED[ruleClass(p.r)] : undefined);
      out.push(textRun(ctx, p.t, { ...q, color, underline: hidden ? (reveal ? 'dotted' : true) : false }, true));
    });
    // The ayah-number ornament stays on the line of the ayah's last word.
    if (last && token.numbers) out.push(textRun(ctx, `\u00A0۝${ayahNumber(a)}`, { ...q, em: em * 0.92 }, true));
  });
  return out;
}

// A teacher's text: plain words, and {{q …}} tokens drawn as Quran text. `plain` styles only the plain pieces.
export function richRuns(ctx, text, st = {}, { reveal = false, plain } = {}) {
  if (text == null || text === '') return [];
  const str = String(text);
  if (!str.includes('{{q')) return plainRuns(ctx, str, { ...st, ...plain });
  const out = [];
  parseRich(str).forEach(p => {
    if (p.token) out.push(...quranRuns(ctx, p.token, st, reveal));
    else out.push(...plainRuns(ctx, p.text, { ...st, ...plain }));
  });
  return out;
}

// Like richRuns, but a multi-ayah passage comes back as one list of runs per ayah, so each ayah gets
// its own paragraph (the preview puts each ayah on a line of its own too).
export function richPieceRuns(ctx, text, st = {}, reveal = false) {
  const str = String(text ?? '');
  if (!str.includes('{{q')) return [richRuns(ctx, str, st, { reveal })];
  const parts = parseRich(str);
  if (!parts.some(p => p.token && p.token.to > p.token.from)) return [richRuns(ctx, str, st, { reveal })];
  const out = [];
  parts.forEach(p => {
    if (p.token) (quranReady() ? splitToken(p.token) : [p.token]).forEach(t => out.push(quranRuns(ctx, t, st, reveal)));
    else if (p.text.trim()) out.push(plainRuns(ctx, p.text.trim(), st));
  });
  return out;
}

const TAB = () => new D.TextRun({ children: [new D.Tab()] });
// A tab that draws a line (dots or underscores) up to the next tab stop. Its line is drawn in Arial: in the
// Lisan font the underscore and full stop are Lisan words (Kanz al Marjaan types اوضح for _).
const LINE_TAB = (ctx) => new D.TextRun({ children: [new D.Tab()], font: fontFor(ctx, 'sans'), size: ctx.hp(1) });
// A separator the app adds between two texts (" / "), in Arial for the same reason (Kanz types بيّن for /).
const SLASH = (ctx, st = {}) => textRun(ctx, ' / ', { ...st, font: 'sans' }, false);

// ---------------------------------------------------------------------------
// Paragraphs and tables
// ---------------------------------------------------------------------------
// o = { dir: 'rtl'|'ltr', align, before, after, line, exact, indent, tabs, border, shading, keepNext, keepLines, pageBreakBefore }
const para = (ctx, children, o = {}) => new D.Paragraph({
  children,
  bidirectional: o.dir ? o.dir === 'rtl' : ctx.rtl,
  alignment: o.align,
  spacing: { before: o.before || 0, after: o.after || 0, line: o.line ?? ctx.line, lineRule: o.exact ? D.LineRuleType.EXACT : D.LineRuleType.AT_LEAST },
  indent: o.indent,
  tabStops: o.tabs,
  border: o.border,
  shading: o.shading ? { type: D.ShadingType.CLEAR, color: 'auto', fill: o.shading } : undefined,
  keepNext: o.keepNext || undefined,
  keepLines: o.keepLines || undefined,
  pageBreakBefore: o.pageBreakBefore || undefined,
});
// Empty space of a given height (px), like the preview's h-2 / h-3 gaps.
const gap = (ctx, h) => para(ctx, [new D.TextRun({ text: '', size: 2 })], { line: px(h), exact: true });
const pageBreak = (ctx) => para(ctx, [new D.TextRun({ text: '', size: 2 })], { line: px(2), exact: true, pageBreakBefore: true });

const LINE = (color = '000000', size = 6, style = D.BorderStyle.SINGLE) => ({ style, size, color, space: 0 });
const NONE = { style: D.BorderStyle.NONE, size: 0, color: 'auto' };
const ALL = (b) => ({ top: b, bottom: b, left: b, right: b });
const ALL_IN = (b) => ({ top: b, bottom: b, left: b, right: b, insideHorizontal: b, insideVertical: b });

const cell = (ctx, children, o = {}) => new D.TableCell({
  children: children.length ? children : [para(ctx, [])],
  width: o.width != null ? { size: o.width, type: D.WidthType.DXA } : undefined,
  columnSpan: o.span,
  borders: o.borders,
  shading: o.shading ? { type: D.ShadingType.CLEAR, color: 'auto', fill: o.shading } : undefined,
  margins: o.margins || { top: 0, bottom: 0, left: px(8), right: px(8) },
  verticalAlign: o.valign,
});
const table = (ctx, rows, widths, o = {}) => new D.Table({
  rows,
  width: { size: widths.reduce((a, b) => a + b, 0), type: D.WidthType.DXA },
  columnWidths: widths,
  layout: D.TableLayoutType.FIXED,
  visuallyRightToLeft: (o.dir ? o.dir === 'rtl' : ctx.rtl) || undefined,
  borders: o.borders || ALL_IN(NONE),
  indent: o.indent ? { size: o.indent, type: D.WidthType.DXA } : undefined,
  alignment: o.align,
});
const row = (cells, o = {}) => new D.TableRow({
  children: cells,
  cantSplit: o.cantSplit ?? true,
  height: o.height ? { value: o.height, rule: o.exact ? D.HeightRule.EXACT : D.HeightRule.ATLEAST } : undefined,
});
// Splits a width into whole twips that add up exactly.
const shares = (total, parts) => {
  const sum = parts.reduce((a, b) => a + b, 0) || 1;
  const out = parts.map(p => Math.floor((p * total) / sum));
  out[out.length - 1] += total - out.reduce((a, b) => a + b, 0);
  return out;
};

// ---------------------------------------------------------------------------
// Pictures. Each picture is read once (in the browser) into { data, type, width, height }.
// ---------------------------------------------------------------------------
// Pixel size of a PNG or JPEG file, read from its first bytes.
export function imageSize(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { type: 'png', width: (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0, height: (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0 };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = b[i + 2] << 8 | b[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { type: 'jpg', height: b[i + 5] << 8 | b[i + 6], width: b[i + 7] << 8 | b[i + 8] };
      i += 2 + len;
    }
  }
  return null;
}
// A data: URL as bytes (null for anything else).
export function dataUrlBytes(src) {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(String(src || ''));
  if (!m) return null;
  if (!m[2]) return new TextEncoder().encode(decodeURIComponent(m[3]));
  const bin = atob(m[3]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
// A picture fitted inside a box of maxW x maxH pixels (like object-contain), keeping its shape.
const pictureRun = (ctx, src, maxW, maxH) => {
  const img = ctx.images.get(src);
  if (!img || !img.width || !img.height) return null;
  const scale = Math.min(maxW / img.width, maxH / img.height);
  return new D.ImageRun({ type: img.type, data: img.data, transformation: { width: Math.max(1, Math.round(img.width * scale)), height: Math.max(1, Math.round(img.height * scale)) } });
};
const TW_PX = 15; // twips per pixel
const twToPx = (tw) => tw / TW_PX;
const mmPx = (x) => (x * 96) / 25.4;

// ---------------------------------------------------------------------------
// THE PAPER (mirrors buildBlocks in PaperPreview.jsx)
// ---------------------------------------------------------------------------
// Content of the page sits between the side margins; most rows have the preview's px-3 (12 px) inset.
const INSET = px(12);
const END = CONTENT_W - INSET;

// Width of the label column (الف) ب) / a) b)…), so the text after every label starts at the same place.
const labelWidth = (ctx, labels) => Math.max(ctx.tw(1.8), ...labels.map(l => ctx.tw(0.5 * [...String(l)].length + 0.6)));

// "label   text …   (marks)" — the label column, the text, and anything at the end of the row.
const itemPara = (ctx, { label, labelW, runs, endRuns, o = {} }) => {
  const start = INSET + (o.extraIndent || 0);
  const tabs = [];
  const children = [];
  if (label != null) {
    tabs.push({ type: D.TabStopType.START, position: start + labelW });
    children.push(...plainRuns(ctx, label, { bold: true }), TAB());
  }
  children.push(...runs);
  if (endRuns && endRuns.length) {
    tabs.push({ type: D.TabStopType.END, position: END });
    children.push(TAB(), ...endRuns);
  }
  return para(ctx, children, {
    indent: { start: label != null ? start + labelW : start, hanging: label != null ? labelW : undefined, end: INSET },
    tabs, ...o,
  });
};

const badgeRuns = (ctx, it, q) => (!q.hideMarks && parseMarks(it?.marks) > 0 ? plainRuns(ctx, `(${ctx.L.num(parseMarks(it.marks))})`, { bold: true }) : []);

// Dotted answer lines, 2.1em apart. `between` draws the line under each of them (Word joins
// paragraphs with the same borders into one box and would otherwise draw only the last line).
const answerLines = (ctx, n) => {
  const b = { style: D.BorderStyle.DOTTED, size: 12, color: GRAY.line, space: 1 };
  return Array.from({ length: n }, () => para(ctx, [], { line: ctx.tw(2.1), exact: true, border: { bottom: b, between: b } }));
};

const subjectHeader = (ctx, sub, o = {}) => para(ctx, [...plainRuns(ctx, sub.title, { bold: true, em: 1.1 }), TAB(), ...plainRuns(ctx, ctx.L.num(subjectTotal(sub)), { bold: true, em: 1.1 })], {
  shading: GRAY[100],
  border: { top: LINE('000000', 12), bottom: LINE('000000', 12), left: { style: D.BorderStyle.SINGLE, size: 4, color: GRAY[100], space: 9 }, right: { style: D.BorderStyle.SINGLE, size: 4, color: GRAY[100], space: 9 } },
  indent: { start: INSET, end: INSET },
  tabs: [{ type: D.TabStopType.END, position: END }],
  before: px(4), after: px(16), keepNext: true, ...o,
});

const questionHeader = (ctx, q, num, reveal = false) => {
  const hasText = (q.text || '').trim() !== '';
  const total = questionMarks(q);
  const showMarks = !q.hideMarks && total > 0;
  if (!hasText && num === null && !showMarks) return null;
  const u = { underline: true };
  const children = [];
  if (num !== null) children.push(...plainRuns(ctx, questionLabel(num, ctx.layout.questionLabel, ctx.lang), { bold: true, ...u }), ...plainRuns(ctx, ' ', { bold: true }));
  if (hasText) children.push(...richRuns(ctx, q.text, { bold: true }, { reveal, plain: u }));
  const tabs = [];
  if (showMarks) { tabs.push({ type: D.TabStopType.END, position: CONTENT_W }); children.push(TAB(), ...plainRuns(ctx, `(${ctx.L.num(total)})`, { bold: true, ...u })); }
  return para(ctx, children, { tabs, before: px(8), after: px(8), keepNext: true });
};

const optionRuns = (ctx, opt) => [textRun(ctx, '○', { font: 'sans', em: 1.05 }, false), ...plainRuns(ctx, '\u00A0'), ...richRuns(ctx, opt)];

// Builds the body of the paper: a list of Word paragraphs and tables.
export function paperBody(ctx, subjects) {
  const { L, layout, lang } = ctx;
  const out = [];
  let breakNext = false;
  const push = (...items) => items.forEach(it => {
    // "Start on a new page": an empty, hair-thin line that starts the next page.
    if (breakNext) { out.push(pageBreak(ctx)); breakNext = false; }
    out.push(it);
  });
  const tableGap = () => push(gap(ctx, 12));

  (subjects || []).forEach((sub, sIndex) => {
    if (sub.newPage && sIndex > 0) breakNext = true;
    push(subjectHeader(ctx, sub));
    const numbers = questionNumbers(sub.questions);
    (sub.questions || []).forEach((q, qIndex) => {
      if (q.newPage) breakNext = true;
      const head = questionHeader(ctx, q, numbers[qIndex]);
      if (head) push(head);

      if (q.type === 'quran') {
        const center = q.align !== 'start';
        const items = q.items || [];
        const labelW = labelWidth(ctx, items.map((_, i) => subLabel(i, layout.subNumbering, lang)));
        items.forEach((it, i) => {
          const lines = Math.max(0, parseInt(it.lines) || 0);
          if ((it.text || '').trim() !== '') {
            const pieces = richPieceRuns(ctx, it.text);
            pieces.forEach((runs, n) => {
              const badge = n === 0 ? badgeRuns(ctx, it, q) : [];
              const keepNext = n < pieces.length - 1 || lines > 0;
              if (center) {
                // Centred ayat: the marks follow the ayah (a tab would pull it off centre).
                push(para(ctx, [...runs, ...(badge.length ? [...plainRuns(ctx, '  '), ...badge] : [])], { align: D.AlignmentType.CENTER, indent: { start: INSET, end: INSET }, before: px(4), keepNext }));
              } else {
                push(itemPara(ctx, { label: q.showLabels ? (n === 0 ? subLabel(i, layout.subNumbering, lang) : '') : null, labelW, runs, endRuns: badge, o: { before: px(4), keepNext } }));
              }
            });
          }
          push(...answerLines(ctx, lines), gap(ctx, 8));
        });
      }

      else if (q.type === 'subjective') {
        const subs = q.subQuestions || [];
        const labelW = labelWidth(ctx, subs.map((_, i) => subLabel(i, layout.subNumbering, lang)));
        subs.forEach((sq, i) => {
          const lines = Math.max(0, parseInt(sq.lines) || 0);
          if ((sq.text || '').trim() !== '') {
            push(itemPara(ctx, { label: subLabel(i, layout.subNumbering, lang), labelW, runs: richRuns(ctx, sq.text), endRuns: badgeRuns(ctx, sq, q), o: { before: px(4), keepNext: lines > 0 } }));
          }
          push(...answerLines(ctx, lines), gap(ctx, 8));
        });
      }

      else if (q.type === 'fillBlanks') {
        const bank = (q.blanks || []).flatMap(b => [...answerParts(b), ...blankedWords(b.text)]).filter(Boolean).sort((a, b) => a.localeCompare(b, lang === 'en' ? 'en' : 'ar'));
        if (q.showWordBank !== false && bank.length > 0) {
          const runs = [];
          bank.forEach((w, i) => { if (i) runs.push(...plainRuns(ctx, '\u2003\u2003')); runs.push(...plainRuns(ctx, w)); });
          const box = LINE('000000', 12);
          push(para(ctx, runs, {
            align: D.AlignmentType.CENTER, shading: GRAY[50], keepNext: true, after: px(8),
            border: { top: { ...box, space: 1 }, bottom: { ...box, space: 1 }, left: { ...box, space: 9 }, right: { ...box, space: 9 } },
            indent: { start: INSET + px(12), end: INSET + px(12) },
          }));
        }
        const blanks = q.blanks || [];
        const labelW = labelWidth(ctx, blanks.map((_, i) => subLabel(i, 'numeric', lang)));
        blanks.forEach((b, i) => {
          const runs = [];
          splitBlankText(b.text).forEach(p => {
            if (p.blank) runs.push(textRun(ctx, ' ', {}), textRun(ctx, '\u2003'.repeat(7 + 5 * (p.size - 1)), { underline: true }), textRun(ctx, ' ', {}));
            else runs.push(...richRuns(ctx, p.text));
          });
          push(itemPara(ctx, { label: subLabel(i, 'numeric', lang), labelW, runs, endRuns: badgeRuns(ctx, b, q), o: { line: ctx.tw(2.4), before: px(4), after: px(4) } }));
        });
      }

      else if (q.type === 'match') {
        const pairs = q.pairs || [];
        const n = pairs.length;
        if (n) {
          const order = matchOrder(n, q.id);
          const widths = shares(CONTENT_W - 2 * px(8), [5, 2, 5]);
          const m = { top: px(4), bottom: px(4), left: px(12), right: px(12) };
          const rows = pairs.map((pair, i) => {
            const jumbled = pairs[order[i]];
            const o = { keepNext: i === 0 && n > 1 };
            return row([
              cell(ctx, [para(ctx, [...plainRuns(ctx, `${L.num(i + 1)}.`, { bold: true }), ...plainRuns(ctx, ' '), ...richRuns(ctx, pair.right)], o)], { width: widths[0], margins: m }),
              cell(ctx, [para(ctx, [textRun(ctx, '[\u00A0\u00A0\u00A0\u00A0]', { font: 'sans', color: GRAY[400] }, false)], { ...o, align: D.AlignmentType.CENTER })], { width: widths[1], margins: m }),
              cell(ctx, [para(ctx, [...plainRuns(ctx, matchLetter(i, lang), { bold: true }), ...plainRuns(ctx, ' '), ...richRuns(ctx, jumbled?.left)], o)], { width: widths[2], margins: m }),
            ]);
          });
          push(table(ctx, rows, widths, { borders: ALL_IN(LINE()), indent: px(8) }));
          tableGap();
        }
      }

      else if (q.type === 'mcq') {
        const items = q.items || [];
        const labelW = labelWidth(ctx, items.map((_, i) => subLabel(i, layout.subNumbering, lang)));
        items.forEach((it, i) => {
          const opts = (it.options || []).filter(o => (o || '').trim() !== '');
          push(itemPara(ctx, { label: subLabel(i, layout.subNumbering, lang), labelW, runs: richRuns(ctx, it.text), endRuns: badgeRuns(ctx, it, q), o: { before: px(4), after: opts.length ? 0 : px(4), keepNext: opts.length > 0 } }));
          const optIndent = { start: INSET + labelW, end: INSET };
          if (opts.length && q.optionLayout === 'column') {
            opts.forEach((o, k) => push(para(ctx, optionRuns(ctx, o), { indent: optIndent, after: k === opts.length - 1 ? px(4) : 0, keepNext: k < opts.length - 1 })));
          } else if (opts.length) {
            const runs = [];
            opts.forEach((o, k) => { if (k) runs.push(...plainRuns(ctx, '\u2003\u2003')); runs.push(...optionRuns(ctx, o)); });
            push(para(ctx, runs, { indent: optIndent, after: px(4) }));
          }
        });
      }

      else if (q.type === 'trueFalse') {
        const items = q.items || [];
        const labelW = labelWidth(ctx, items.map((_, i) => subLabel(i, 'numeric', lang)));
        items.forEach((it, i) => {
          const badge = badgeRuns(ctx, it, q);
          const mark = q.tfStyle === 'words'
            ? [...plainRuns(ctx, `( ${L.t.true}`), SLASH(ctx), ...plainRuns(ctx, `${L.t.false} )`)]
            // The box to tick: two spaces with a border, in Arial, whose letters are not as tall as Lisan ones.
            : [textRun(ctx, '\u2003\u2003', { box: true, em: 1.15, font: 'sans' }, false)];
          push(itemPara(ctx, { label: subLabel(i, 'numeric', lang), labelW, runs: richRuns(ctx, it.text), endRuns: [...badge, ...(badge.length ? plainRuns(ctx, '\u2003') : []), ...mark], o: { before: px(4), after: px(4) } }));
        });
      }

      else if (q.type === 'whoSaid') {
        const labels = q.saidLabels || {};
        const items = q.items || [];
        const labelW = labelWidth(ctx, items.map((_, i) => subLabel(i, 'numeric', lang)));
        items.forEach((it, i) => {
          const quote = lang === 'en' ? [...plainRuns(ctx, '“'), ...richRuns(ctx, it.text), ...plainRuns(ctx, '”')] : [...plainRuns(ctx, '« '), ...richRuns(ctx, it.text), ...plainRuns(ctx, ' »')];
          push(itemPara(ctx, { label: subLabel(i, 'numeric', lang), labelW, runs: quote, o: { before: px(4), keepNext: true } }));
          const opts = (it.options || []).filter(o => (o || '').trim() !== '');
          const indent = { start: INSET + labelW, end: INSET };
          if (opts.length) {
            const runs = [];
            opts.forEach((o, k) => { if (k) runs.push(...plainRuns(ctx, '\u2003\u2003')); runs.push(...optionRuns(ctx, o)); });
            push(para(ctx, runs, { indent, after: px(4) }));
          } else {
            const mid = INSET + labelW + Math.round((END - INSET - labelW) / 2);
            push(para(ctx, [
              ...plainRuns(ctx, `${labels.speaker || L.t.speaker} :`), LINE_TAB(ctx),
              ...plainRuns(ctx, '\u2003'), ...plainRuns(ctx, `${labels.listener || L.t.listener} :`), LINE_TAB(ctx),
            ], { indent, after: px(4), before: px(4), tabs: [{ type: D.TabStopType.START, position: mid, leader: D.LeaderType.DOT }, { type: D.TabStopType.END, position: END, leader: D.LeaderType.DOT }] }));
          }
        });
      }

      else if (q.type === 'wordList') {
        const cols = Math.min(4, Math.max(1, parseInt(q.columns) || 2));
        const items = q.items || [];
        if (items.length) {
          const widths = shares(CONTENT_W - 2 * INSET, Array(cols).fill(1));
          const m = { top: px(4), bottom: px(4), left: px(16), right: px(16) };
          const rows = [];
          for (let r = 0; r < items.length; r += cols) {
            rows.push(row(Array.from({ length: cols }, (_, c) => {
              const it = items[r + c];
              if (!it) return cell(ctx, [], { width: widths[c], margins: m });
              const lineEnd = widths[c] - m.left - m.right;
              return cell(ctx, [para(ctx, [
                ...plainRuns(ctx, subLabel(r + c, 'numeric', lang), { bold: true }), ...plainRuns(ctx, ' '), ...richRuns(ctx, it.text), ...plainRuns(ctx, ' -'), LINE_TAB(ctx),
              ], { tabs: [{ type: D.TabStopType.END, position: lineEnd, leader: D.LeaderType.UNDERSCORE }] })], { width: widths[c], margins: m });
            })));
          }
          push(table(ctx, rows, widths, { indent: INSET }));
          push(gap(ctx, 8));
        }
      }

      else if (q.type === 'textBlock') {
        (q.content || '').split('\n').forEach(line => push(para(ctx, richRuns(ctx, line), { indent: { start: INSET, end: INSET } })));
        push(...answerLines(ctx, Math.max(0, parseInt(q.lines) || 0)), gap(ctx, 8));
      }

      else if (q.type === 'table') {
        const rowsData = q.rows || [];
        const cols = tableColCount(q);
        const widths = shares(CONTENT_W - 2 * px(8), tableColWidths(q, cols));
        const heights = tableRowHeights(q, rowsData.length);
        const m = { top: px(4), bottom: px(4), left: px(8), right: px(8) };
        const rows = rowsData.map((r, ri) => {
          const head = q.headerRow && ri === 0;
          return row(Array.from({ length: cols }, (_, c) => cell(ctx, [
            para(ctx, richRuns(ctx, (r[c] || ''), { bold: head }), { align: D.AlignmentType.CENTER, keepNext: head && rowsData.length > 1 }),
          ], { width: widths[c], margins: m, shading: head ? GRAY[100] : undefined })), { height: ctx.tw(Math.max(1, heights[ri] || 0) * TABLE_LINE_EM) });
        });
        if (rows.length) { push(table(ctx, rows, widths, { borders: ALL_IN(LINE()), indent: px(8) })); tableGap(); }
      }

      else if (q.type === 'image') {
        if (q.src) {
          const pct = Math.min(100, Math.max(15, parseInt(q.width) || 60));
          const pic = pictureRun(ctx, q.src, (twToPx(CONTENT_W - 2 * INSET) * pct) / 100, mmPx(200));
          if (pic) push(para(ctx, [pic], { align: D.AlignmentType.CENTER, before: px(8), after: (q.caption || '').trim() ? px(4) : px(8), line: 240, keepNext: !!(q.caption || '').trim() }));
          else push(para(ctx, [textRun(ctx, '[ picture ]', { color: GRAY[400], font: 'sans' }, false)], { align: D.AlignmentType.CENTER }));
          if ((q.caption || '').trim()) push(para(ctx, richRuns(ctx, q.caption, { em: 0.85 }), { align: D.AlignmentType.CENTER, after: px(8) }));
        }
        push(...answerLines(ctx, Math.max(0, parseInt(q.lines) || 0)), gap(ctx, 8));
      }
    });
  });
  return out;
}

// ---------------------------------------------------------------------------
// THE ANSWER KEY (mirrors buildKeyBlocks in PaperPreview.jsx)
// ---------------------------------------------------------------------------
export function keyBody(ctx, subjects) {
  const { L, layout, lang } = ctx;
  const all = layout.keyAll !== false;
  const withQuestions = layout.keyQuestions !== false;
  const note = (layout.keyNote || '').trim() || L.keyNote;
  const out = [];
  const R = (t, st = {}) => richRuns(ctx, t, st, { reveal: true });
  const ans = (t) => (Array.isArray(t) ? t : R(t, { bold: true }));
  const vary = () => plainRuns(ctx, note, { italic: true, color: GRAY[600], em: 0.9 });
  const labelW = ctx.tw(2.2);
  const line = (label, content, prompt) => {
    const lab = label ? label : null;
    if (prompt && prompt.length) {
      out.push(itemPara(ctx, { label: lab, labelW, runs: prompt, o: { before: px(2), keepNext: true } }));
      out.push(para(ctx, content, { indent: { start: INSET + (lab != null ? labelW : 0), end: INSET }, after: px(2) }));
    } else {
      out.push(itemPara(ctx, { label: lab, labelW, runs: content, o: { before: px(2), after: px(2) } }));
    }
  };
  const promptOf = (t) => (withQuestions && (t || '').trim() ? R(t, { em: 0.85, color: GRAY[600] }) : null);
  const filled = (text, answer) => {
    const segs = splitBlankText(text);
    const blanks = segs.filter(x => x.blank).length;
    const answers = blanks > 1 ? String(answer || '').split(ANSWER_SEP) : [answer];
    let k = -1;
    return segs.flatMap(p => {
      if (!p.blank) return R(p.text);
      k += 1;
      return plainRuns(ctx, answers[k] ?? answers[0] ?? '', { bold: true, underline: true });
    });
  };

  (subjects || []).forEach((sub) => {
    const written = (q) => ['subjective', 'quran', 'textBlock', 'table', 'image'].includes(q.type);
    const questions = (sub.questions || []).filter(q => hasAnswers(q) || (all && written(q) && expectsAnswer(q)));
    if (questions.length === 0) return;
    out.push(subjectHeader(ctx, sub));
    const numbers = questionNumbers(sub.questions);
    questions.forEach((q) => {
      const num = numbers[(sub.questions || []).indexOf(q)];
      const head = questionHeader(ctx, withQuestions ? q : { ...q, text: '' }, num ?? null, true);
      if (head) out.push(head);
      if (q.type === 'subjective') (q.subQuestions || []).forEach((sq, i) => {
        const a = (sq.answer || '').trim();
        if (a || all) line(subLabel(i, layout.subNumbering, lang), a ? ans(a) : vary(), promptOf(sq.text));
      });
      if (q.type === 'fillBlanks') (q.blanks || []).forEach((b, i) => {
        const a = (b.answer || '').trim();
        const fromAyah = hasQuranBlanks(b.text);
        if (a || fromAyah) line(subLabel(i, 'numeric', lang), (withQuestions || fromAyah) && (b.text || '').includes('*') || fromAyah ? filled(b.text, a) : ans(a));
      });
      if (q.type === 'match') {
        const rows = matchAnswerRows((q.pairs || []).length, q.id);
        (q.pairs || []).forEach((p, i) => line(`${L.num(i + 1)}.`, [
          ...R(p.right), textRun(ctx, '  ⟷  ', { font: 'sans' }, false),
          ...plainRuns(ctx, `${matchLetter(rows[i], lang)} `, { bold: true }), ...R(p.left, { bold: true }),
        ]));
      }
      if (q.type === 'mcq') (q.items || []).forEach((it, i) => it.answer != null && line(subLabel(i, layout.subNumbering, lang), [
        ...plainRuns(ctx, `${optionLetter(it.answer, lang)} `, { bold: true }), ...R((it.options || [])[it.answer] || '', { bold: true }),
      ], promptOf(it.text)));
      if (q.type === 'trueFalse') (q.items || []).forEach((it, i) => it.answer != null && line(subLabel(i, 'numeric', lang), ans(it.answer ? `✓ ${L.t.true}` : `✗ ${L.t.false}`), promptOf(it.text)));
      if (q.type === 'whoSaid') (q.items || []).forEach((it, i) => String(it.answer || '').trim() && line(subLabel(i, 'numeric', lang), ans(String(it.answer)),
        withQuestions && (it.text || '').trim() ? (lang === 'en' ? [...plainRuns(ctx, '“', { em: 0.85, color: GRAY[600] }), ...R(it.text, { em: 0.85, color: GRAY[600] }), ...plainRuns(ctx, '”', { em: 0.85, color: GRAY[600] })] : [...plainRuns(ctx, '« ', { em: 0.85, color: GRAY[600] }), ...R(it.text, { em: 0.85, color: GRAY[600] }), ...plainRuns(ctx, ' »', { em: 0.85, color: GRAY[600] })]) : null));
      if (q.type === 'wordList') (q.items || []).forEach((it, i) => String(it.answer || '').trim() && line(subLabel(i, 'numeric', lang), [...R(it.text), ...plainRuns(ctx, ' — '), ...ans(String(it.answer))]));
      if (q.type === 'quran') (q.items || []).forEach((it, i) => {
        const a = (it.answer || '').trim();
        const hidden = hasQuranBlanks(it.text);
        if (!a && !hidden && !(all && (parseInt(it.lines) || 0) > 0)) return;
        if (hidden && !a) richPieceRuns(ctx, it.text, {}, true).forEach((piece, n) => line(n === 0 && q.showLabels ? subLabel(i, layout.subNumbering, lang) : null, piece, null));
        else line(q.showLabels ? subLabel(i, layout.subNumbering, lang) : null, a ? ans(a) : vary(), withQuestions && (it.text || '').trim() && (a || !hidden) ? R(it.text, { em: 0.85, color: GRAY[600] }) : null);
      });
      if (['textBlock', 'table', 'image'].includes(q.type)) {
        const a = (q.answer || '').trim();
        line(null, a ? ans(a) : vary());
      }
      out.push(gap(ctx, 8));
    });
  });
  return out;
}

// True when the answer key has nothing to show yet (the preview shows a hint instead of pages).
export const keyIsEmpty = (subjects, layout) => keyBody(makeContext(layout), subjects).length === 0;

// ---------------------------------------------------------------------------
// PAGE CHROME: first-page headers, running header, footer
// ---------------------------------------------------------------------------
// Keeps a short line on one line (whitespace-nowrap in the preview).
const nbsp = (t) => String(t ?? '').replace(/ /g, '\u00A0');
const yearText = (header, L) => `${L.num(header?.hijriYear || '')}${L.yearSuffix}`;
const isLatin = (t) => /[A-Za-z]/.test(t);

// Marks table: No. | Subject | Marks | Obtained, and the total.
const marksTable = (ctx, subjects, pad) => {
  const { L } = ctx;
  const fixed = [px(64), px(96), px(128)];
  const widths = [fixed[0], CONTENT_W - fixed[0] - fixed[1] - fixed[2], fixed[1], fixed[2]];
  const m = { top: px(pad), bottom: px(pad), left: px(4), right: px(4) };
  const c = (text, o = {}) => cell(ctx, [para(ctx, plainRuns(ctx, text, { bold: true }), { align: o.align || D.AlignmentType.CENTER, indent: o.indent })], { width: o.width, span: o.span, margins: m, shading: o.shading });
  const rows = [
    row([c(L.t.no, { width: widths[0], shading: GRAY[100] }), c(L.t.subjects, { width: widths[1], shading: GRAY[100] }), c(L.t.marks, { width: widths[2], shading: GRAY[100] }), c(L.t.obtained, { width: widths[3], shading: GRAY[100] })]),
    ...subjects.map((sub, i) => row([c(L.num(i + 1), { width: widths[0] }), c(sub.title, { width: widths[1], align: D.AlignmentType.START, indent: { start: px(12) } }), c(L.num(subjectTotal(sub)), { width: widths[2] }), c('', { width: widths[3] })])),
    row([c(L.t.total, { width: widths[0] + widths[1], span: 2, shading: GRAY[50] }), c(L.num(grandTotal(subjects)), { width: widths[2], shading: GRAY[50] }), c('', { width: widths[3], shading: GRAY[50] })]),
  ];
  return table(ctx, rows, widths, { borders: ALL_IN(LINE()) });
};

// A student detail label ("نام :", "ITS NO:"), right to left or left to right like the preview.
const fieldRuns = (ctx, f, small) => (isLatin(f) && ctx.rtl ? [textRun(ctx, `${f}:`, { bold: true, font: 'sans', em: small }, false)] : plainRuns(ctx, isLatin(f) ? `${f}:` : `${f} :`, { bold: true }));

// Cover page and Class test: the student's details in boxes, two to a row.
const studentTable = (ctx, fields, pad) => {
  const list = (fields || []).filter(f => (f || '').trim() !== '');
  if (!list.length) return null;
  const textW = (f) => (isLatin(f) && ctx.rtl ? Math.round(ctx.tw(0.65) * 0.75 * f.length) + px(8) : ctx.tw(0.55 * [...f].length));
  const labelW = Math.min(px(170), Math.max(...list.map(textW)) + px(28));
  const rest = Math.floor((CONTENT_W - 2 * labelW) / 2);
  const widths = [labelW, rest, labelW, CONTENT_W - 2 * labelW - rest];
  const m = { top: px(pad), bottom: px(pad), left: px(pad), right: px(pad) };
  const label = (f, w) => cell(ctx, [para(ctx, fieldRuns(ctx, f, 0.65), { dir: isLatin(f) ? 'ltr' : 'rtl' })], { width: w, margins: m });
  const empty = (w, span) => cell(ctx, [para(ctx, [])], { width: w, span, margins: m });
  const rows = [];
  for (let i = 0; i < list.length; i += 2) {
    const [a, b] = list.slice(i, i + 2);
    rows.push(row(b ? [label(a, widths[0]), empty(widths[1]), label(b, widths[2]), empty(widths[3])] : [label(a, widths[0]), empty(widths[1] + widths[2] + widths[3], 3)]));
  }
  return table(ctx, rows, widths, { borders: ALL_IN(LINE()) });
};

// "Exam paper": school header box with class, subjects and marks and the student's details, then the marks table.
function examPaperHeader(ctx, header, school, subjects, fields) {
  const { L, rtl } = ctx;
  const list = (fields || []).filter(f => (f || '').trim() !== '');
  const names = subjects.map(s => s.title).filter(Boolean).join(rtl ? ' ، ' : ', ');
  const grid = shares(CONTENT_W, [19, 11, 20, 20, 11, 19]);
  const span = (a, b) => grid.slice(a, b).reduce((x, y) => x + y, 0);
  const m = { top: px(2), bottom: px(2), left: px(12), right: px(12) };
  const rows = [];
  if (rtl) rows.push(row([cell(ctx, [para(ctx, [textRun(ctx, '۷۸٦', { font: 'sans', em: 0.7 }, true)], { align: D.AlignmentType.CENTER, line: ctx.tw(0.9) })], { span: 6, width: CONTENT_W, margins: { ...m, top: px(4) } })]));
  const logo = school?.logo ? pictureRun(ctx, school.logo, Math.min(ctx.fs * 5, twToPx(span(0, 1) - m.left - m.right)), ctx.fs * 4.4) : null;
  const paperNo = (header.paperNumber || '').trim();
  rows.push(row([
    cell(ctx, [para(ctx, logo ? [logo] : [], { line: 240 })], { width: span(0, 1), margins: m, valign: D.VerticalAlign.TOP }),
    cell(ctx, [
      para(ctx, plainRuns(ctx, school?.nameAr || '', { bold: true, em: 1.5, font: 'arabic' }), { align: D.AlignmentType.CENTER, dir: 'rtl' }),
      para(ctx, plainRuns(ctx, `${header.examName} ${yearText(header, L)}`, { bold: true }), { align: D.AlignmentType.CENTER }),
    ], { span: 4, width: span(1, 5), margins: m, valign: D.VerticalAlign.CENTER }),
    cell(ctx, [
      para(ctx, paperNo ? [textRun(ctx, `\u00A0\u00A0${nbsp(paperNo)}\u00A0\u00A0`, { bold: true, font: 'sans', em: 0.9, box: true }, false)] : [], { align: D.AlignmentType.CENTER, dir: 'ltr', before: px(4) }),
      para(ctx, [textRun(ctx, nbsp(`${L.t.time}: ${header.time}`), { font: 'sans', em: 0.65 }, false)], { align: D.AlignmentType.CENTER, dir: 'ltr', before: px(4) }),
    ], { width: span(5, 6), margins: m, valign: D.VerticalAlign.TOP }),
  ], { height: ctx.tw(4.6) }));
  const cls = rtl ? String(header.className || '').replace(/^الدرجة\s*/, '') : header.className;
  rows.push(row([
    cell(ctx, [para(ctx, plainRuns(ctx, `${L.t.classOf} : ${cls}`, { bold: true }))], { span: 2, width: span(0, 2), margins: m }),
    cell(ctx, [para(ctx, plainRuns(ctx, `${L.t.subjectOf} : ${names}`, { bold: true }), { align: D.AlignmentType.CENTER })], { span: 2, width: span(2, 4), margins: m }),
    cell(ctx, [para(ctx, plainRuns(ctx, `${L.t.marksOf} : ${L.num(grandTotal(subjects))}`, { bold: true }), { align: D.AlignmentType.END })], { span: 2, width: span(4, 6), margins: m }),
  ]));
  for (let i = 0; i < list.length; i += 3) {
    const group = list.slice(i, i + 3);
    const spans = group.length === 3 ? [[0, 2], [2, 4], [4, 6]] : group.length === 2 ? [[0, 3], [3, 6]] : [[0, 6]];
    rows.push(row(group.map((f, k) => {
      const w = span(...spans[k]);
      return cell(ctx, [para(ctx, [...fieldRuns(ctx, f, 0.7), ...plainRuns(ctx, ' '), LINE_TAB(ctx)], {
        dir: isLatin(f) ? 'ltr' : (rtl ? 'rtl' : 'ltr'), before: px(6),
        tabs: [{ type: D.TabStopType.END, position: w - m.left - m.right - px(12), leader: D.LeaderType.UNDERSCORE }],
      })], { span: spans[k][1] - spans[k][0], width: w, margins: { ...m, bottom: i + 3 >= list.length ? px(8) : px(2) } });
    })));
  }
  const box = LINE('000000', 12);
  return [
    table(ctx, rows, grid, { borders: { top: box, bottom: box, left: box, right: box, insideHorizontal: NONE, insideVertical: NONE } }),
    gap(ctx, 12),
    marksTable(ctx, subjects, subjects.length > 5 ? 2 : 6),
    gap(ctx, 12),
  ];
}

// "Class test": a strip with the school, exam and class, then the student's details.
function classTestHeader(ctx, header, school, subjects, fields) {
  const { L, rtl } = ctx;
  const logo = school?.logo ? pictureRun(ctx, school.logo, 140, 48) : null;
  const logoW = logo ? px(150) : 0;
  const centre = [
    para(ctx, plainRuns(ctx, school?.nameAr || '', { bold: true, em: 1.15, font: 'arabic' }), { align: D.AlignmentType.CENTER, dir: 'rtl' }),
    para(ctx, plainRuns(ctx, `${header.examName} ${yearText(header, L)} — ${header.className}`, { bold: true }), { align: D.AlignmentType.CENTER, after: px(4) }),
  ];
  const strip = logo
    ? table(ctx, [row([cell(ctx, [para(ctx, [logo], { line: 240 })], { width: logoW, valign: D.VerticalAlign.CENTER }), cell(ctx, centre, { width: CONTENT_W - logoW, valign: D.VerticalAlign.CENTER })])], [logoW, CONTENT_W - logoW], { borders: { ...ALL_IN(NONE), bottom: LINE('000000', 12) } })
    : null;
  const info = para(ctx, [
    ...plainRuns(ctx, subjects.map(s => s.title).join(rtl ? ' ، ' : ', '), { bold: true, em: 0.8 }), TAB(),
    textRun(ctx, `${header.paperNumber} · ${L.t.time}: ${header.time} · ${rtl ? 'Marks' : L.t.marks}: ${grandTotal(subjects)}`, { bold: true, em: 0.8, font: 'sans' }, false),
  ], { tabs: [{ type: D.TabStopType.END, position: CONTENT_W }], before: px(6), after: px(8) });
  const students = studentTable(ctx, fields, 6);
  return [
    ...(strip ? [strip] : centre.map((p, i) => (i === centre.length - 1 ? para(ctx, plainRuns(ctx, `${header.examName} ${yearText(header, L)} — ${header.className}`, { bold: true }), { align: D.AlignmentType.CENTER, after: px(4), border: { bottom: { ...LINE('000000', 12), space: 2 } } }) : p))),
    info,
    ...(students ? [students, gap(ctx, 12)] : []),
  ];
}

// "Full exam": a separate cover page.
function coverPage(ctx, header, school, subjects, fields) {
  const { L } = ctx;
  const dense = subjects.length > 5;
  const out = [];
  const logo = school?.logo ? pictureRun(ctx, school.logo, 300, dense ? 80 : 112) : null;
  out.push(gap(ctx, 24));
  if (logo) out.push(para(ctx, [logo], { align: D.AlignmentType.CENTER, after: px(12), line: 240 }));
  out.push(para(ctx, plainRuns(ctx, school?.nameAr || '', { bold: true, em: 1.9, font: 'arabic' }), { align: D.AlignmentType.CENTER, dir: 'rtl', after: px(12) }));
  out.push(para(ctx, plainRuns(ctx, `${header.examName} ${yearText(header, L)}`, { bold: true, em: 1.5 }), { align: D.AlignmentType.CENTER, after: px(12) }));
  out.push(para(ctx, plainRuns(ctx, header.className, { bold: true, em: 1.25 }), { align: D.AlignmentType.CENTER, after: px(dense ? 16 : 40) }));
  out.push(para(ctx, [
    ...plainRuns(ctx, header.className, { bold: true }), TAB(),
    textRun(ctx, header.paperNumber || '', { bold: true, font: 'sans', em: 0.75 }, false), TAB(),
    textRun(ctx, `${L.t.time}: ${header.time}`, { font: 'sans', em: 0.75 }, false),
  ], { tabs: [{ type: D.TabStopType.CENTER, position: Math.round(CONTENT_W / 2) }, { type: D.TabStopType.END, position: CONTENT_W }], after: px(16), border: { bottom: { ...LINE('000000', 12), space: 4 } } }));
  const students = studentTable(ctx, fields, dense ? 4 : 10);
  if (students) out.push(students, gap(ctx, dense ? 16 : 40));
  out.push(marksTable(ctx, subjects, dense ? 4 : 10));
  return out;
}

// The line at the top of every page (or every page after the first): class | exam + year | paper number.
// Written as a left-to-right line with its three parts in the order they appear, so numbers never swap sides.
const runningHeader = (ctx, header, title) => {
  const { L, rtl } = ctx;
  const parts = [
    plainRuns(ctx, header.className, { bold: true, em: 0.85 }),
    plainRuns(ctx, title || `${header.examName} ${yearText(header, L)}`, { bold: true, em: 0.85 }),
    [textRun(ctx, header.paperNumber || '', { bold: true, font: 'sans', em: 0.6 }, false)],
  ];
  if (rtl) parts.reverse();
  return para(ctx, [...parts[0], TAB(), ...parts[1], TAB(), ...parts[2]], {
    dir: 'ltr', after: px(12),
    tabs: [{ type: D.TabStopType.CENTER, position: Math.round(CONTENT_W / 2) }, { type: D.TabStopType.RIGHT, position: CONTENT_W }],
    border: { bottom: { ...LINE('000000', 12), space: 2 } },
  });
};

// The line at the bottom of every page: class | subjects | page n / total (or just the page number).
const footerPara = (ctx, header, subjectTitles, showFooter) => {
  const { L, rtl } = ctx;
  if (!showFooter) {
    return para(ctx, [new D.TextRun({ children: [D.PageNumber.CURRENT], bold: true, color: GRAY[500], size: ctx.hp(0.85), sizeComplexScript: ctx.hp(0.85), boldComplexScript: true, font: fontFor(ctx, 'body'), rightToLeft: rtl || undefined })], { align: D.AlignmentType.CENTER, dir: 'ltr', before: px(4) });
  }
  const page = new D.TextRun({ children: [D.PageNumber.CURRENT, ' / ', D.PageNumber.TOTAL_PAGES], bold: true, size: ctx.hp(0.675), font: fontFor(ctx, 'sans') });
  const parts = [
    plainRuns(ctx, header.className, { bold: true, em: 0.75 }),
    subjectTitles.flatMap((t, i) => [...(i ? [SLASH(ctx, { bold: true, em: 0.75 })] : []), ...plainRuns(ctx, t, { bold: true, em: 0.75 })]),
    [page],
  ];
  if (rtl) parts.reverse();
  return para(ctx, [...parts[0], TAB(), ...parts[1], TAB(), ...parts[2]], {
    dir: 'ltr', before: px(4),
    tabs: [{ type: D.TabStopType.CENTER, position: Math.round(CONTENT_W / 2) }, { type: D.TabStopType.RIGHT, position: CONTENT_W }],
    border: { top: { ...LINE('000000', 12), space: 2 } },
  });
};

// ---------------------------------------------------------------------------
// THE DOCUMENT
// ---------------------------------------------------------------------------
// Every piece of text the paper prints, to decide which fonts the file needs.
const allText = ({ header, subjects, school, layout, L }) => JSON.stringify([header, subjects, school?.nameAr, layout?.studentFields, layout?.keyNote, L.t, L.keyNote]);

// Which font files the paper needs inside the Word file.
export function fontsNeeded({ header, subjects, school, layout }) {
  const L = langOf(layout);
  const text = allText({ header, subjects, school, layout, L });
  const quran = text.includes('{{q');
  return {
    kanz: L.dir === 'rtl' || hasArabicScript(text),
    mushaf: quran && layout?.quranFont !== 'naskh',
    naskh: quran && layout?.quranFont === 'naskh',
    serif: layout?.language === 'en',
  };
}

// Builds the Word document. `assets` = { fonts: { kanz, mushaf, naskh, serif, serifBold } (bytes), images: Map(src -> picture) }
export function buildDocument({ header, subjects, school, layout, mode = 'paper', assets = {} }) {
  const ctx = makeContext(layout, { images: assets.images });
  const { L } = ctx;
  const isKey = mode === 'key';
  const cover = !isKey && layout.coverStyle === 'full';
  const compact = !isKey && layout.coverStyle === 'compact';
  const tableHead = !isKey && layout.coverStyle === 'table';
  const fields = layout.studentFields;
  const subs = subjects || [];

  const first = tableHead ? examPaperHeader(ctx, header, school, subs, fields) : compact ? classTestHeader(ctx, header, school, subs, fields) : cover ? coverPage(ctx, header, school, subs, fields) : [];
  const body = isKey ? keyBody(ctx, subs) : paperBody(ctx, subs);
  // The full cover page is a page of its own: the questions start on the next page.
  const children = [...first, ...(cover ? [pageBreak(ctx)] : []), ...body];
  if (!children.length) children.push(para(ctx, []));
  // Word needs a paragraph after a table at the end of the document.
  if (!(children[children.length - 1] instanceof D.Paragraph)) children.push(gap(ctx, 2));

  const keyTitle = isKey ? `${L.t.answerKey} — ${header.examName} ${yearText(header, L)}` : null;
  const titles = subs.map(s => s.title).filter(Boolean);
  const own = !isKey && (tableHead || compact || cover); // the first page has its own header
  const run = new D.Header({ children: [runningHeader(ctx, header, keyTitle)] });
  const foot = new D.Footer({ children: [footerPara(ctx, header, titles, layout.showFooter)] });
  const border = { style: D.BorderStyle.DOUBLE, size: 6, color: '000000', space: 17 };

  const fonts = assets.fonts || {};
  const embedded = [];
  if (fonts.kanz) embedded.push({ name: FONT.kanz, data: fonts.kanz, characterSet: D.CharacterSet.ARABIC });
  if (fonts.mushaf) embedded.push({ name: FONT.mushaf, data: fonts.mushaf, characterSet: D.CharacterSet.ARABIC });
  if (fonts.naskh) embedded.push({ name: FONT.naskh, data: fonts.naskh, characterSet: D.CharacterSet.ARABIC });
  if (fonts.serif) embedded.push({ name: FONT.serif, data: fonts.serif, ...(fonts.serifBold ? { bold: fonts.serifBold } : {}) });

  const bodyFont = fontFor(ctx, 'body');
  return new D.Document({
    creator: 'LSD Paper Maker',
    title: isKey ? keyTitle : `${header.className} — ${header.examName} ${yearText(header, L)}`,
    description: 'Made with LSD Paper Maker',
    fonts: embedded.length ? embedded : undefined,
    styles: {
      default: {
        document: {
          run: { font: bodyFont, size: ctx.hp(1), sizeComplexScript: ctx.hp(1), noProof: ctx.rtl || undefined },
          paragraph: { spacing: { line: ctx.line, lineRule: D.LineRuleType.AT_LEAST, before: 0, after: 0 }, bidirectional: ctx.rtl || undefined },
        },
      },
    },
    sections: [{
      properties: {
        titlePage: own,
        page: {
          size: { width: PAGE_W, height: PAGE_H, orientation: D.PageOrientation.PORTRAIT },
          // Lisan papers without the footer line print the page number in Lisan digits (١ ٢ ٣), as the preview does.
          ...(ctx.rtl && !layout.showFooter ? { pageNumbers: { formatType: D.NumberFormat.HINDI_NUMBERS } } : {}),
          margin: { top: mm(13), bottom: mm(10), left: SIDE, right: SIDE, header: mm(8), footer: mm(6), gutter: 0 },
          ...(layout.pageBorder ? {
            borders: {
              pageBorders: { display: D.PageBorderDisplay.ALL_PAGES, offsetFrom: D.PageBorderOffsetFrom.PAGE, zOrder: D.PageBorderZOrder.FRONT },
              pageBorderTop: border, pageBorderBottom: border, pageBorderLeft: border, pageBorderRight: border,
            },
          } : {}),
        },
      },
      headers: own ? { default: run, first: new D.Header({ children: [para(ctx, [], { line: px(2), exact: true })] }) } : { default: run },
      footers: own ? { default: foot, first: new D.Footer({ children: [footerPara(ctx, header, cover ? [] : titles, layout.showFooter)] }) } : { default: foot },
      children,
    }],
  });
}

// ---------------------------------------------------------------------------
// IN THE BROWSER: gather the fonts and pictures, build, download.
// ---------------------------------------------------------------------------
const BASE = import.meta.env?.BASE_URL ?? '/';
const fontCache = new Map();
const fetchBytes = async (url) => {
  if (!fontCache.has(url)) {
    fontCache.set(url, fetch(url).then(r => { if (!r.ok) throw new Error(`${url} ${r.status}`); return r.arrayBuffer(); }).then(b => new Uint8Array(b)).catch(e => { fontCache.delete(url); throw e; }));
  }
  return fontCache.get(url);
};

// Every picture the paper shows: pictures in questions and the school logo.
export function pictureSources({ subjects, school, layout, mode }) {
  const list = new Set();
  if (mode !== 'key' && school?.logo && ['table', 'compact', 'full'].includes(layout?.coverStyle)) list.add(school.logo);
  if (mode !== 'key') (subjects || []).forEach(s => (s.questions || []).forEach(q => { if (q.type === 'image' && q.src) list.add(q.src); }));
  return [...list];
}

// Reads one picture into bytes Word can hold (PNG or JPEG). Other kinds are redrawn as PNG.
async function readPicture(src) {
  let bytes = dataUrlBytes(src);
  if (!bytes) {
    try { bytes = new Uint8Array(await (await fetch(src)).arrayBuffer()); } catch { bytes = null; }
  }
  const size = bytes && imageSize(bytes);
  if (size && size.width && size.height) return { data: bytes, ...size };
  // Anything else (WebP, SVG, GIF…): draw it on a canvas and take a PNG.
  const img = await new Promise((resolve, reject) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => resolve(i); i.onerror = reject; i.src = src; });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width; canvas.height = img.naturalHeight || img.height;
  canvas.getContext('2d').drawImage(img, 0, 0);
  const png = dataUrlBytes(canvas.toDataURL('image/png'));
  return { data: png, type: 'png', width: canvas.width, height: canvas.height };
}

export async function gatherAssets(paper) {
  const need = fontsNeeded(paper);
  const [kanz, mushaf, naskh, serif, serifBold] = await Promise.all([
    need.kanz ? fetchBytes(`${BASE}fonts/KanzAlMarjaan.ttf`) : null,
    need.mushaf ? fetchBytes(`${BASE}fonts/UthmanicHafs.ttf`) : null,
    need.naskh ? fetchBytes(`${BASE}fonts/ScheherazadeNew.ttf`) : null,
    need.serif ? fetchBytes(serifRegularUrl) : null,
    need.serif ? fetchBytes(serifBoldUrl) : null,
  ]);
  const images = new Map();
  await Promise.all(pictureSources(paper).map(async (src) => {
    try { images.set(src, await readPicture(src)); } catch (e) { console.warn('Picture left out of the Word file', e); }
  }));
  return { fonts: { kanz, mushaf, naskh, serif, serifBold }, images };
}

export async function docxBlob(paper, assets) {
  return D.Packer.toBlob(buildDocument({ ...paper, assets }));
}

// Makes the Word file and downloads it. paper = { header, subjects, school, layout, mode }
export async function downloadDocx(paper, fileName) {
  if (allText({ ...paper, L: langOf(paper.layout) }).includes('{{q')) await loadQuran();
  const assets = await gatherAssets(paper);
  const blob = await docxBlob(paper, assets);
  const url = URL.createObjectURL(new Blob([blob], { type: DOCX_MIME }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
