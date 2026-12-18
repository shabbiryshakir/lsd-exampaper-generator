import { useState, useRef, useLayoutEffect, createContext, useContext } from 'react'
import { uid, subLabel, langOf, itemsMarks, tableColCount, tableColWidths, tableRowHeights, moveColumnLine, setColumnWidth, clampRowHeight, TABLE_MIN_COL } from '../lib/paper'
import { draftLisanInPlace, hasEnglish } from '../lib/lisanDraft'
import { convertFinishedWord, useEnglishTyping, setEnglishTyping } from '../lib/englishTyping'
import { logEvent, trackWord } from '../lib/activity'
import { resizeImage } from '../lib/pdf'
import { parseRich, tokenTitle, useQuran } from '../lib/quran'
import { QuranRun } from './QuranText'
import Icon from './Icon'

// Paper language + "show answers" for every input inside the editor.
export const EditorContext = createContext({ dir: 'rtl', font: 'font-arabic', lang: 'lsd', answers: false, L: langOf({}), quranFont: 'mushaf', openQuran: () => {} });
export const editorContextFor = (layout, answers) => {
  const L = langOf(layout);
  return { dir: L.dir, font: L.fontClass, lang: layout.language || 'lsd', answers, L, quranFont: layout.quranFont === 'naskh' ? 'naskh' : 'mushaf', openQuran: () => {} };
};
const useUI = () => useContext(EditorContext);

const baseInput = 'w-full border border-slate-300 px-3 py-2 rounded-xl text-xl leading-relaxed bg-white focus:border-brand-500 focus:ring-2 focus:ring-brand-100 focus:outline-none';
const answerInput = 'w-full border border-amber-300 bg-amber-50 px-3 py-2 rounded-xl text-lg focus:border-amber-500 focus:outline-none placeholder:text-amber-600/60';

// Puts an ayah token into a text at the caret, with a space on each side when needed.
const insertToken = (value, pos, token) => {
  const at = Math.min(Math.max(pos ?? value.length, 0), value.length);
  const before = value.slice(0, at), after = value.slice(at);
  return `${before}${before && !/\s$/.test(before) ? ' ' : ''}${token}${after && !/^\s/.test(after) ? ' ' : ''}${after}`;
};

// What the teacher sees under a text box that holds ayat: the real Quran text, with Change and Remove.
function TokenChips({ value, onChange }) {
  const UI = useUI();
  useQuran();
  const tokens = parseRich(value).filter(p => p.token);
  return (
    <div className="mt-1.5 space-y-1.5" dir="ltr">
      {tokens.map((p, i) => (
        <div key={`${p.raw}-${i}`} className="bg-brand-50 border border-brand-100 rounded-xl ps-3 pe-1 py-1.5">
          <div className="flex items-center gap-2 text-xs font-bold text-brand-800">
            <Icon name="BookOpenText" size={14} />
            <span className="flex-1 min-w-0 leading-tight">{tokenTitle(p.token)}{p.token.blanks.size ? ` · ${p.token.blanks.size} hidden` : ''}</span>
            <button type="button" onClick={() => UI.openQuran({ initial: p.token, onDone: (tok) => onChange(value.replace(p.raw, tok)) })} className="px-2.5 py-1.5 rounded-lg bg-white border border-brand-200 hover:bg-brand-100">Change</button>
            <button type="button" aria-label="Remove ayat" onClick={() => onChange(value.replace(p.raw, '').replace(/ {2,}/g, ' '))} className="w-8 h-8 rounded-lg text-slate-400 hover:text-red-600 hover:bg-white flex items-center justify-center"><Icon name="X" size={16} /></button>
          </div>
          <div className={`quran-scope qf-${UI.quranFont} text-slate-900 mt-0.5 max-h-24 overflow-hidden`} style={{ fontSize: 22 }}><QuranRun token={p.token} reveal /></div>
        </div>
      ))}
    </div>
  );
}

// The little book button inside a text box: opens the ayah picker and inserts at the caret.
function QuranButton({ value, onChange, caret }) {
  const UI = useUI();
  return (
    <button type="button" aria-label="Insert ayat from the Quran" title="Insert ayat from the Quran" onClick={() => UI.openQuran({ onDone: (tok) => onChange(insertToken(value, caret.current, tok)) })}
      className="absolute end-1.5 top-1.5 w-8 h-8 rounded-lg text-brand-700 bg-brand-50 hover:bg-brand-100 flex items-center justify-center"><Icon name="BookOpenText" size={17} /></button>
  );
}

// "A→ع": turns English letters typed in a Lisan box into Lisan script (a draft — check the spelling).
function LsdButton({ value, onChange }) {
  return (
    <button type="button" title="Turn the English letters into Lisan script" aria-label="Convert English letters to Lisan script" onClick={() => { const out = draftLisanInPlace(value); logEvent('lisan_convert', { from: String(value).slice(0, 300), to: out.slice(0, 300) }); onChange(out); }}
      className="absolute end-11 top-1.5 h-8 px-2 rounded-lg text-sm font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 flex items-center whitespace-nowrap"><bdi>A→ع</bdi></button>
  );
}
const useLsd = (value) => { const UI = useUI(); return UI.lang === 'lsd' && typeof value === 'string' && hasEnglish(value); };

// Shown under the box being edited in a Lisan paper, so the English-typing feature can't be missed.
function LsdHint() {
  const auto = useEnglishTyping();
  const keep = (e) => e.preventDefault(); // tapping the link must not take focus away from the box
  return (
    <div dir="ltr" className="mt-1.5 flex items-start gap-2 text-xs leading-snug text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
      <Icon name="Languages" size={15} className="mt-px" />
      <span className="flex-1">
        {auto
          ? <>Don't have an Arabic keyboard? Just type in English letters, e.g. <b>Murtaza bhai</b>. Each word turns into <span className="font-arabic text-sm">لسان</span> when you press space. Please check the spelling.</>
          : <>Auto-convert is off. Type in English letters and tap <b>A→ع</b> to change them into Lisan.</>}
      </span>
      <button type="button" onMouseDown={keep} onClick={() => setEnglishTyping(!auto)} className="font-bold underline shrink-0">{auto ? 'Turn off' : 'Turn on'}</button>
    </div>
  );
}

// English → Lisan while typing: finished words are converted on the spot and the caret stays put.
function useLisanTyping(value, onChange, remember, caret) {
  const UI = useUI();
  const auto = useEnglishTyping();
  const [focused, setFocused] = useState(false);
  const pending = useRef(null);
  useLayoutEffect(() => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    try { p.el.setSelectionRange(p.pos, p.pos); } catch { /* element gone */ }
  }, [value]);
  const isLsd = UI.lang === 'lsd';
  return {
    hint: isLsd && focused ? <LsdHint /> : null,
    focusProps: { onFocus: () => setFocused(true), onBlur: (e) => { setFocused(false); remember(e); } },
    onType: (e) => {
      const el = e.target;
      const r = isLsd && auto ? convertFinishedWord(el.value, el.selectionStart) : null;
      if (r) { trackWord(r.word, r.lisan); pending.current = { el, pos: r.caret }; caret.current = r.caret; onChange(r.value); }
      else { remember(e); onChange(el.value); }
    },
  };
}

// A small "Marks" box for one sub-question.
const ItemMarks = ({ value, onChange }) => (
  <div className="flex items-center gap-3" dir="ltr">
    <span className="text-sm font-bold text-slate-500">Marks</span>
    <Stepper value={value} onChange={onChange} step={0.5} decimals />
  </div>
);

// Textarea that grows with its content, so long lines are never hidden.
export function AutoText({ value, onChange, placeholder, className = '', minRows = 1, answer = false, noQuran = false }) {
  const UI = useUI();
  const ref = useRef(null);
  const caret = useRef(null);
  const remember = (e) => { caret.current = e.target.selectionStart; };
  const lsd = useLsd(value);
  const typing = useLisanTyping(value, onChange, remember, caret);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 2 + 'px';
  }, [value]);
  return (
    <div className="relative flex-1 min-w-0" dir={UI.dir}>
      <textarea ref={ref} rows={minRows} value={value} onChange={typing.onType} onSelect={remember} {...typing.focusProps} placeholder={placeholder} dir={UI.dir} spellCheck={false} autoComplete="off" className={`${answer ? answerInput : baseInput} ${UI.font} resize-none overflow-hidden ${noQuran ? '' : lsd ? 'pe-24' : 'pe-11'} ${className}`} />
      {!noQuran && <QuranButton value={value} onChange={onChange} caret={caret} />}
      {!noQuran && lsd && <LsdButton value={value} onChange={onChange} />}
      {!noQuran && typeof value === 'string' && value.includes('{{q') && <TokenChips value={value} onChange={onChange} />}
      {typing.hint}
    </div>
  );
}

function TextInput({ value, onChange, placeholder, className = '', answer = false }) {
  const UI = useUI();
  const caret = useRef(null);
  const remember = (e) => { caret.current = e.target.selectionStart; };
  const lsd = useLsd(value);
  const typing = useLisanTyping(value, onChange, remember, caret);
  return (
    <div className="relative flex-1 min-w-0" dir={UI.dir}>
      <input type="text" value={value} onChange={typing.onType} onSelect={remember} {...typing.focusProps} placeholder={placeholder} dir={UI.dir} spellCheck={false} autoComplete="off" className={`${answer ? answerInput : baseInput} ${UI.font} ${lsd ? 'pe-24' : 'pe-11'} ${className}`} />
      <QuranButton value={value} onChange={onChange} caret={caret} />
      {lsd && <LsdButton value={value} onChange={onChange} />}
      {typeof value === 'string' && value.includes('{{q') && <TokenChips value={value} onChange={onChange} />}
      {typing.hint}
    </div>
  );
}

export const Stepper = ({ value, onChange, step = 1, min = 0, decimals = false, className = '' }) => {
  const parse = (v) => (decimals ? parseFloat(v) : parseInt(v)) || 0;
  const fix = (n) => Math.max(min, Math.round(n * 100) / 100);
  return (
    <div className={`flex border border-slate-300 rounded-xl overflow-hidden bg-white w-32 h-11 ${className}`} dir="ltr">
      <button type="button" aria-label="Less" onClick={() => onChange(fix(parse(value) - step))} className="w-10 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xl font-bold border-r border-slate-300">−</button>
      <input type="number" inputMode="decimal" step={decimals ? 0.5 : 1} min={min} value={value ?? 0} onChange={(e) => onChange(e.target.value)} onBlur={(e) => onChange(fix(parse(e.target.value)))} className="w-full min-w-0 text-center p-1.5 font-sans text-base outline-none" />
      <button type="button" aria-label="More" onClick={() => onChange(fix(parse(value) + step))} className="w-10 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xl font-bold border-l border-slate-300">+</button>
    </div>
  );
};

const RemoveBtn = ({ onClick, title = 'Remove' }) => (
  <button type="button" onClick={onClick} aria-label={title} title={title} className="shrink-0 w-10 h-10 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center"><Icon name="X" size={20} /></button>
);

const AddBtn = ({ onClick, children }) => (
  <button type="button" onClick={onClick} className="mt-3 text-sm bg-white text-brand-700 px-4 py-2.5 rounded-xl font-bold border border-brand-200 hover:bg-brand-50 inline-flex items-center gap-1.5"><Icon name="Plus" size={16} />{children}</button>
);

const Hint = ({ children }) => <p className="text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 mb-3">{children}</p>;

export const Toggle = ({ checked, onChange, children }) => (
  <label className="inline-flex items-center gap-3 text-sm font-bold text-slate-700 cursor-pointer select-none">
    <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} className="w-5 h-5 accent-brand-600" />{children}
  </label>
);

const Label = ({ i, style }) => {
  const UI = useUI();
  return <span className={`font-bold ${UI.font} text-slate-400 text-lg pt-2 w-10 text-center shrink-0`}>{subLabel(i, style, UI.lang)}</span>;
};

// Generic editor for a list of { id, text } items (used by MCQ, True/False, Who said, Word list).
function ItemList({ items, onChange, placeholder, numbering = 'numeric', renderExtra, newItem, addLabel, multiline, marks }) {
  const UI = useUI();
  const update = (id, patch) => onChange(items.map(it => (it.id === id ? { ...it, ...patch } : it)));
  return (
    <div className="space-y-2" dir={UI.dir}>
      {items.map((it, i) => (
        <div key={it.id} className="bg-white p-2 border border-slate-200 rounded-xl">
          <div className="flex gap-1 items-start">
            <Label i={i} style={numbering} />
            {multiline
              ? <AutoText value={it.text || ''} onChange={(v) => update(it.id, { text: v })} placeholder={placeholder} />
              : <TextInput value={it.text || ''} onChange={(v) => update(it.id, { text: v })} placeholder={placeholder} />}
            <RemoveBtn onClick={() => onChange(items.filter(x => x.id !== it.id))} />
          </div>
          {renderExtra && <div className="mt-2 ps-11">{renderExtra(it, (patch) => update(it.id, patch))}</div>}
          {marks && <div className="mt-2 ps-11"><ItemMarks value={it.marks} onChange={(v) => update(it.id, { marks: v })} /></div>}
        </div>
      ))}
      <AddBtn onClick={() => onChange([...items, newItem ? newItem() : { id: uid(), text: '' }])}>{addLabel || 'Add item'}</AddBtn>
    </div>
  );
}

// Options with a tap-to-mark correct answer (used for the answer key).
function OptionsEditor({ options, onChange, optional, answer, onAnswer }) {
  const UI = useUI();
  const opts = options || [];
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {opts.map((o, k) => (
          <div key={k} className={`flex items-center gap-1 border rounded-xl ps-1 ${answer === k ? 'bg-amber-50 border-amber-400' : 'bg-slate-50 border-slate-200'}`}>
            {onAnswer && (
              <button type="button" onClick={() => onAnswer(answer === k ? null : k)} aria-label="Mark as correct answer" title="Mark as correct answer"
                className={`w-8 h-8 rounded-full flex items-center justify-center ${answer === k ? 'text-amber-600' : 'text-slate-300 hover:text-amber-500'}`}>
                <Icon name="CircleCheckBig" size={20} />
              </button>
            )}
            <input type="text" value={o} onChange={(e) => onChange(opts.map((x, j) => (j === k ? e.target.value : x)))} placeholder={`Option ${k + 1}`} className={`w-32 bg-transparent p-2 ${UI.font} text-xl outline-none`} dir={UI.dir} />
            <button type="button" aria-label="Insert ayat from the Quran" title="Insert ayat from the Quran" onClick={() => UI.openQuran({ onDone: (tok) => onChange(opts.map((x, j) => (j === k ? insertToken(x || '', (x || '').length, tok) : x))) })} className="w-7 h-7 rounded-lg text-brand-700 hover:bg-brand-100 flex items-center justify-center"><Icon name="BookOpenText" size={15} /></button>
            <button type="button" aria-label="Remove option" onClick={() => onChange(opts.filter((_, j) => j !== k))} className="px-1.5 text-slate-400 hover:text-red-600"><Icon name="X" size={16} /></button>
          </div>
        ))}
        <button type="button" onClick={() => onChange([...opts, ''])} className="text-sm text-brand-700 font-bold px-3 py-1.5 rounded-xl border border-dashed border-brand-300 hover:bg-brand-50">+ Option</button>
      </div>
      {opts.map((o, k) => typeof o === 'string' && o.includes('{{q') && <div key={`ay${k}`}><div className="text-xs font-bold text-slate-500 mt-2">Option {k + 1}</div><TokenChips value={o} onChange={(v) => onChange(opts.map((x, j) => (j === k ? v : x)))} /></div>)}
      {onAnswer && opts.length > 0 && <p className="text-xs text-amber-700 mt-1">Tap the ✓ next to the correct option for the answer key.</p>}
      {optional && opts.length === 0 && <p className="text-xs text-slate-400 mt-1">No options → answer lines are printed instead.</p>}
    </div>
  );
}

const Segmented = ({ value, onChange, options }) => (
  <div className="inline-flex bg-slate-100 rounded-xl p-1 gap-1 flex-wrap">
    {options.map(o => (
      <button key={o.value} type="button" onClick={() => onChange(o.value)} className={`px-3 py-1.5 rounded-lg text-sm font-bold ${value === o.value ? 'bg-white shadow text-brand-700' : 'text-slate-500'}`}>{o.label}</button>
    ))}
  </div>
);

export default function QuestionEditor({ q, onChange, layout }) {
  const UI = useUI();
  const set = (field, value) => onChange({ ...q, [field]: value });
  const settingsOn = q.newPage || q.hideNumber || q.hideMarks;
  const [more, setMore] = useState(false);

  return (
    <div>
      <div className="flex flex-col sm:flex-row gap-3 mb-3">
        <div className="flex-1">
          <label className="block mb-1 text-sm font-bold text-slate-600">Question / Instruction</label>
          <AutoText value={q.text || ''} onChange={(v) => set('text', v)} placeholder={UI.lang === 'en' ? 'Question…' : 'سؤال…'} />
        </div>
        <div>
          <label className="block mb-1 text-sm font-bold text-slate-600">Marks</label>
          {itemsMarks(q) > 0
            ? <div className="h-11 w-32 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center font-bold text-slate-700" title="Added up from the sub-question marks">{itemsMarks(q)}</div>
            : <Stepper value={q.marks} onChange={(v) => set('marks', v)} step={0.5} decimals />}
          {itemsMarks(q) > 0 && <p className="text-xs text-slate-500 mt-1 max-w-[9rem]">Added up from the sub-questions</p>}
        </div>
      </div>

      <button type="button" onClick={() => setMore(!more)} className="text-sm text-slate-500 font-bold mb-3 inline-flex items-center gap-1"><Icon name={more ? 'ChevronUp' : 'ChevronDown'} size={16} /> More options{settingsOn && !more ? ' (on)' : ''}</button>
      {more && (
        <div className="flex flex-col gap-3 mb-4 bg-white border border-slate-200 rounded-xl p-3">
          <Toggle checked={q.newPage} onChange={(v) => set('newPage', v)}>Start this question on a new page</Toggle>
          <Toggle checked={q.hideNumber} onChange={(v) => set('hideNumber', v)}>No question number</Toggle>
          <Toggle checked={q.hideMarks} onChange={(v) => set('hideMarks', v)}>Don't print the marks</Toggle>
        </div>
      )}

      <div className="border-t border-slate-200 pt-3">
        {q.type === 'quran' && <QuranEditor q={q} set={set} layout={layout} />}

        {q.type === 'subjective' && (
          <>
            <div className="space-y-2" dir={UI.dir}>
              {(q.subQuestions || []).map((sq, i) => {
                const upd = (patch) => set('subQuestions', q.subQuestions.map(x => (x.id === sq.id ? { ...x, ...patch } : x)));
                return (
                  <div key={sq.id} className="bg-white p-2 rounded-xl border border-slate-200">
                    <div className="flex gap-1 items-start">
                      <Label i={i} style={layout.subNumbering} />
                      <AutoText value={sq.text || ''} onChange={(v) => upd({ text: v })} placeholder="…" />
                      {q.subQuestions.length > 1 && <RemoveBtn onClick={() => set('subQuestions', q.subQuestions.filter(x => x.id !== sq.id))} />}
                    </div>
                    <div className="flex items-center gap-3 mt-2 ps-11" dir="ltr">
                      <span className="text-sm font-bold text-slate-500">Answer lines</span>
                      <Stepper value={sq.lines} onChange={(v) => upd({ lines: v })} />
                      <ItemMarks value={sq.marks} onChange={(v) => upd({ marks: v })} />
                    </div>
                    {UI.answers && <div className="mt-2 ps-11"><AutoText answer value={sq.answer || ''} onChange={(v) => upd({ answer: v })} placeholder="Model answer or marking points (for the answer key)" minRows={2} /></div>}
                  </div>
                );
              })}
            </div>
            <AddBtn onClick={() => set('subQuestions', [...(q.subQuestions || []), { id: uid(), text: '', lines: 3, answer: '' }])}>Sub-question</AddBtn>
          </>
        )}

        {q.type === 'fillBlanks' && (
          <>
            <Hint>Type a <b>*</b> where a blank line should go (<b>**</b> makes a wider blank for two words). The yellow box is the answer — for several blanks in one sentence, separate the answers with <b>/</b>.</Hint>
            <div className="mb-3"><Toggle checked={q.showWordBank !== false} onChange={(v) => set('showWordBank', v)}>Show the answers as a word bank above</Toggle></div>
            <div className="space-y-2" dir={UI.dir}>
              {(q.blanks || []).map((b, i) => {
                const upd = (patch) => set('blanks', q.blanks.map(x => (x.id === b.id ? { ...x, ...patch } : x)));
                return (
                  <div key={b.id} className="bg-white p-2 border border-slate-200 rounded-xl">
                    <div className="flex gap-1 items-start">
                      <Label i={i} style="numeric" />
                      <AutoText value={b.text || ''} onChange={(v) => upd({ text: v })} placeholder={UI.lang === 'en' ? 'The sun rises in the *.' : 'وَيَطُوفُ عَلَيْهِمْ وِلْدَانٌ *'} />
                      <RemoveBtn onClick={() => set('blanks', q.blanks.filter(x => x.id !== b.id))} />
                    </div>
                    {(q.showWordBank !== false || UI.answers) && <div className="mt-2 ps-11 pe-11"><TextInput answer value={b.answer || ''} onChange={(v) => upd({ answer: v })} placeholder="Answer" /></div>}
                    <div className="mt-2 ps-11"><ItemMarks value={b.marks} onChange={(v) => upd({ marks: v })} /></div>
                  </div>
                );
              })}
            </div>
            <AddBtn onClick={() => set('blanks', [...(q.blanks || []), { id: uid(), text: '', answer: '' }])}>Sentence</AddBtn>
          </>
        )}

        {q.type === 'match' && (
          <>
            <Hint>Type the correct pairs. The second column is jumbled on the paper and lettered, so students write the letter in the box.</Hint>
            <div className="space-y-2" dir={UI.dir}>
              {(q.pairs || []).map((p, i) => (
                <div key={i} className="flex gap-2 items-center bg-white p-2 border border-slate-200 rounded-xl">
                  <span className="font-bold text-slate-400 text-sm w-5 text-center">{i + 1}</span>
                  <TextInput value={p.right || ''} onChange={(v) => set('pairs', q.pairs.map((x, j) => (j === i ? { ...x, right: v } : x)))} placeholder="Column A" />
                  <Icon name="ArrowRightLeft" size={16} className="text-slate-300" />
                  <TextInput value={p.left || ''} onChange={(v) => set('pairs', q.pairs.map((x, j) => (j === i ? { ...x, left: v } : x)))} placeholder="Column B" />
                  <RemoveBtn onClick={() => set('pairs', q.pairs.filter((_, j) => j !== i))} />
                </div>
              ))}
            </div>
            <AddBtn onClick={() => set('pairs', [...(q.pairs || []), { right: '', left: '' }])}>Pair</AddBtn>
          </>
        )}

        {q.type === 'mcq' && (
          <>
            <div className="flex items-center gap-3 mb-3 text-sm font-bold text-slate-600">
              Options <Segmented value={q.optionLayout === 'column' ? 'column' : 'row'} onChange={(v) => set('optionLayout', v)} options={[{ value: 'row', label: 'Side by side' }, { value: 'column', label: 'One per line' }]} />
            </div>
            <ItemList marks items={q.items || []} onChange={(v) => set('items', v)} numbering={layout.subNumbering} placeholder="Question…" addLabel="Question"
              newItem={() => ({ id: uid(), text: '', options: ['', '', ''], answer: null })}
              renderExtra={(it, patch) => <OptionsEditor options={it.options} onChange={(o) => patch({ options: o, answer: it.answer != null && it.answer >= o.length ? null : it.answer })} answer={it.answer} onAnswer={(a) => patch({ answer: a })} />} />
          </>
        )}

        {q.type === 'trueFalse' && (
          <>
            <div className="flex items-center gap-3 mb-3 text-sm font-bold text-slate-600 flex-wrap">
              On paper <Segmented value={q.tfStyle === 'words' ? 'words' : 'box'} onChange={(v) => set('tfStyle', v)} options={[{ value: 'box', label: 'Empty box' }, { value: 'words', label: `( ${UI.L.t.true} / ${UI.L.t.false} )` }]} />
            </div>
            <ItemList marks items={q.items || []} onChange={(v) => set('items', v)} placeholder="Statement…" addLabel="Statement"
              newItem={() => ({ id: uid(), text: '', answer: null })}
              renderExtra={UI.answers ? (it, patch) => (
                <div className="flex gap-2">
                  {[[true, 'Check', UI.L.t.true], [false, 'X', UI.L.t.false]].map(([v, ic, label]) => (
                    <button key={label} type="button" onClick={() => patch({ answer: it.answer === v ? null : v })}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-sm font-bold ${it.answer === v ? 'bg-amber-600 text-white border-amber-600' : 'bg-white border-slate-300 text-slate-600'}`}>
                      <Icon name={ic} size={16} />{label}
                    </button>
                  ))}
                </div>
              ) : undefined} />
          </>
        )}

        {q.type === 'whoSaid' && (
          <>
            <Hint>Type the quote. Add options to make it multiple-choice, or leave none for answer lines.</Hint>
            <div className="flex gap-2 mb-3" dir={UI.dir}>
              <TextInput value={q.saidLabels?.speaker ?? ''} onChange={(v) => set('saidLabels', { ...q.saidLabels, speaker: v })} placeholder={UI.L.t.speaker} className="text-base" />
              <TextInput value={q.saidLabels?.listener ?? ''} onChange={(v) => set('saidLabels', { ...q.saidLabels, listener: v })} placeholder={UI.L.t.listener} className="text-base" />
            </div>
            <ItemList items={q.items || []} onChange={(v) => set('items', v)} placeholder="Quote…" addLabel="Quote" multiline
              newItem={() => ({ id: uid(), text: '', options: [], answer: '' })}
              renderExtra={(it, patch) => (
                <>
                  <OptionsEditor options={it.options} onChange={(o) => patch({ options: o })} optional />
                  {UI.answers && <div className="mt-2"><TextInput answer value={it.answer || ''} onChange={(v) => patch({ answer: v })} placeholder="Answer: who said it, to whom" /></div>}
                </>
              )} />
          </>
        )}

        {q.type === 'wordList' && (
          <>
            <div className="flex items-center gap-3 mb-3 text-sm font-bold text-slate-600">
              Columns <Segmented value={parseInt(q.columns) || 2} onChange={(v) => set('columns', v)} options={[1, 2, 3, 4].map(c => ({ value: c, label: String(c) }))} />
            </div>
            <ItemList items={q.items || []} onChange={(v) => set('items', v)} placeholder="Word…" addLabel="Word"
              newItem={() => ({ id: uid(), text: '', answer: '' })}
              renderExtra={UI.answers ? (it, patch) => <TextInput answer value={it.answer || ''} onChange={(v) => patch({ answer: v })} placeholder="Answer" /> : undefined} />
          </>
        )}

        {q.type === 'textBlock' && (
          <>
            <Hint>Any text you like — a passage, poem, or your own question format. Line breaks are kept.</Hint>
            <AutoText value={q.content || ''} onChange={(v) => set('content', v)} minRows={4} />
            <div className="flex items-center gap-3 mt-3">
              <span className="text-sm font-bold text-slate-600">Answer lines after text</span>
              <Stepper value={q.lines} onChange={(v) => set('lines', v)} />
            </div>
          </>
        )}
        {q.type === 'table' && <TableEditor q={q} set={set} patch={(p, drop = []) => { const n = { ...q, ...p }; drop.forEach(k => delete n[k]); onChange(n); }} />}
        {q.type === 'image' && <ImageEditor q={q} set={set} />}
        {['textBlock', 'table', 'image'].includes(q.type) && UI.answers && (
          <div className="mt-3"><AutoText answer minRows={2} value={q.answer || ''} onChange={(v) => set('answer', v)} placeholder="Answer or marking points (for the answer key)" /></div>
        )}
      </div>
    </div>
  );
}

// One ayah in a Quran Ayat question: a clear card instead of the raw {{q …}} code.
function AyahItem({ it, i, layout, canRemove, update, remove }) {
  const UI = useUI();
  useQuran();
  const [words, setWords] = useState(false);
  const parts = parseRich(it.text || '');
  const tokens = parts.filter(p => p.token);
  const onlyAyah = tokens.length === 1 && parts.every(p => p.token || !p.text.trim());
  const p = tokens[0];
  const open = (mode) => UI.openQuran({ initial: p.token, mode, onDone: (tok) => update({ text: it.text.replace(p.raw, tok) }) });
  const btn = 'px-3 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5';
  return (
    <div className="bg-white p-2.5 rounded-2xl border border-slate-200">
      {onlyAyah && !words ? (
        <>
          <div className="flex items-start gap-2" dir="ltr">
            <span className="text-xs font-bold text-brand-800 bg-brand-50 rounded-lg px-2 py-1 inline-flex items-center gap-1"><Icon name="BookOpenText" size={13} />{tokenTitle(p.token)}</span>
            {p.token.words && <span className="text-xs font-bold text-sky-800 bg-sky-50 rounded-lg px-2 py-1">Part: {p.token.words.size} words</span>}
            {p.token.blanks.size > 0 && <span className="text-xs font-bold text-amber-800 bg-amber-50 rounded-lg px-2 py-1">{p.token.blanks.size} hidden</span>}
            <span className="flex-1" />
            {canRemove && <button type="button" aria-label="Remove this ayah" onClick={remove} className="w-8 h-8 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center"><Icon name="Trash2" size={16} /></button>}
          </div>
          <div className="flex gap-2 items-start mt-1.5" dir={UI.dir}>
            <Label i={i} style={layout.subNumbering} />
            <div className={`flex-1 quran-scope qf-${UI.quranFont} text-slate-900`} style={{ fontSize: 26 }}><QuranRun token={p.token} reveal /></div>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2" dir="ltr">
            <button type="button" onClick={() => open('blanks')} className={`${btn} border-amber-300 text-amber-800 bg-amber-50`}><Icon name="TextCursorInput" size={14} />Hide words</button>
            <button type="button" onClick={() => open('part')} className={`${btn} border-sky-300 text-sky-800 bg-sky-50`}><Icon name="Columns2" size={14} />Use a part</button>
            <button type="button" onClick={() => open()} className={`${btn} border-slate-300 text-slate-700`}><Icon name="Pencil" size={14} />Change ayah</button>
            <button type="button" onClick={() => setWords(true)} className={`${btn} border-slate-200 text-slate-500`}><Icon name="Plus" size={14} />Add your own words</button>
          </div>
        </>
      ) : (
        <div className="flex gap-1 items-start">
          <Label i={i} style={layout.subNumbering} />
          <AutoText value={it.text || ''} onChange={(v) => update({ text: v })} placeholder={UI.lang === 'en' ? 'Add ayat with the book button, and type any words you like…' : 'اضغط على زر المصحف لإضافة آية…'} />
          {canRemove && <RemoveBtn onClick={remove} />}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 mt-2" dir="ltr">
        <span className="text-sm font-bold text-slate-500">Answer lines</span>
        <Stepper value={it.lines} onChange={(v) => update({ lines: v })} />
        <ItemMarks value={it.marks} onChange={(v) => update({ marks: v })} />
      </div>
      {UI.answers && <div className="mt-2"><AutoText answer value={it.answer || ''} onChange={(v) => update({ answer: v })} placeholder="Answer or marking points (for the answer key)" minRows={2} /></div>}
    </div>
  );
}

// Quran Ayat: a list of ayat (or ayat with a question), each can hide words and carry answer lines.
function QuranEditor({ q, set, layout }) {
  const UI = useUI();
  const items = q.items || [];
  const update = (id, patch) => set('items', items.map(it => (it.id === id ? { ...it, ...patch } : it)));
  const addAyat = () => UI.openQuran({ onDone: (tok) => set('items', [...items.filter((it, i) => i < items.length - 1 || (it.text || '').trim()), { id: uid(), text: tok, lines: 0, answer: '' }]) });
  return (
    <>
      <Hint>Tap <b>Add ayat</b> and choose the surah and ayat. On each ayah card: <b>Hide words</b> makes a fill-in-the-blanks, <b>Use a part</b> prints only some of its words (for younger classes), <b>Change</b> picks a different ayah.</Hint>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 mb-3 text-sm font-bold text-slate-600">
        <span className="inline-flex items-center gap-2">Show <Segmented value={q.align === 'start' ? 'start' : 'center'} onChange={(v) => set('align', v)} options={[{ value: 'center', label: 'Centred' }, { value: 'start', label: 'Normal' }]} /></span>
        <Toggle checked={q.showLabels} onChange={(v) => set('showLabels', v)}>Number each ayat</Toggle>
      </div>
      <div className="space-y-2" dir={UI.dir}>
        {items.map((it, i) => (
          <AyahItem key={it.id} it={it} i={i} layout={layout} canRemove={items.length > 1}
            update={(patch) => update(it.id, patch)} remove={() => set('items', items.filter(x => x.id !== it.id))} />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={addAyat} className="mt-3 text-sm bg-brand-700 text-white px-4 py-2.5 rounded-xl font-bold inline-flex items-center gap-1.5"><Icon name="BookOpenText" size={16} />Add ayat</button>
        <AddBtn onClick={() => set('items', [...items, { id: uid(), text: '', lines: 0, answer: '' }])}>Empty line</AddBtn>
      </div>
    </>
  );
}

// Height of one "line" of a table row in the editor (px). On the paper a line is TABLE_LINE_EM.
const ROW_LINE_PX = 44;
const fmtPct = (w) => `${Math.round(w)}%`;
const fmtLines = (n) => (n > 0 ? `${n} ${n === 1 ? 'line' : 'lines'}` : 'Fits text');

// A Stepper for sizes: typing is kept as a draft and applied when the box is left (or with − / +),
// so typing "35" never applies "3" on the way.
function SizeStepper({ value, onCommit, ...rest }) {
  const [draft, setDraft] = useState(null);
  return <Stepper {...rest} value={draft ?? value} onChange={(v) => { if (typeof v === 'string') setDraft(v); else { setDraft(null); if (v !== value) onCommit(v); } }} />;
}

function TableEditor({ q, set, patch }) {
  const UI = useUI();
  const rows = q.rows || [['']];
  const cols = tableColCount(q);
  const sized = Array.isArray(q.colWidths) || Array.isArray(q.rowHeights);
  const savedWidths = tableColWidths(q, cols);
  const savedHeights = tableRowHeights(q, rows.length);
  // While a line is being dragged the sizes live here, and are saved once on release (one undo step).
  const [drag, setDrag] = useState(null);
  const [sizesOpen, setSizesOpen] = useState(false);
  const wrap = useRef(null);
  const widths = drag?.widths || savedWidths;
  const heights = drag?.heights || savedHeights;
  const rtl = UI.dir === 'rtl';

  const setRows = (r) => set('rows', r);
  const cell = (r, c, v) => setRows(rows.map((row, i) => (i === r ? Array.from({ length: cols }, (_, j) => (j === c ? v : row[j] || '')) : row)));
  // Adding or removing rows and columns keeps the sizes in step (only when the teacher has set sizes).
  const addRow = () => patch({ rows: [...rows, Array(cols).fill('')], ...(Array.isArray(q.rowHeights) ? { rowHeights: [...savedHeights, 0] } : {}) });
  const removeRow = () => patch({ rows: rows.slice(0, -1), ...(Array.isArray(q.rowHeights) ? { rowHeights: savedHeights.slice(0, -1) } : {}) });
  const addCol = () => patch({
    rows: rows.map(r => [...Array.from({ length: cols }, (_, j) => r[j] || ''), '']),
    ...(Array.isArray(q.colWidths) ? { colWidths: tableColWidths({ colWidths: [...savedWidths.map(w => (w * cols) / (cols + 1)), 100 / (cols + 1)] }, cols + 1).map(w => Math.round(w * 10) / 10) } : {}),
  });
  const removeCol = () => patch({
    rows: rows.map(r => r.slice(0, cols - 1)),
    ...(Array.isArray(q.colWidths) ? { colWidths: tableColWidths({ colWidths: savedWidths.slice(0, -1) }, cols - 1).map(w => Math.round(w * 10) / 10) } : {}),
  });
  const saveWidths = (w) => set('colWidths', w.map(x => Math.round(x * 10) / 10));
  const saveHeights = (h) => set('rowHeights', h);
  const evenOut = () => patch({}, ['colWidths', 'rowHeights']);

  // Dragging: pointer events work for a mouse, a pen and a finger alike.
  const startCol = (c) => (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag({ kind: 'col', index: c, x: e.clientX, width: wrap.current?.getBoundingClientRect().width || 1, start: savedWidths, widths: savedWidths });
  };
  const startRow = (r) => (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const td = e.currentTarget.closest('td');
    const px = td ? td.getBoundingClientRect().height : ROW_LINE_PX;
    setDrag({ kind: 'row', index: r, y: e.clientY, startPx: px, heights: savedHeights });
  };
  const onMove = (e) => {
    if (!drag) return;
    if (drag.kind === 'col') {
      const dx = (e.clientX - drag.x) * (rtl ? -1 : 1);
      setDrag({ ...drag, widths: moveColumnLine(drag.start, drag.index, (dx / drag.width) * 100) });
    } else {
      const lines = clampRowHeight((drag.startPx + e.clientY - drag.y) / ROW_LINE_PX);
      setDrag({ ...drag, heights: savedHeights.map((h, i) => (i === drag.index ? lines : h)) });
    }
  };
  const onUp = () => {
    if (!drag) return;
    if (drag.kind === 'col' && drag.widths.some((w, i) => Math.abs(w - savedWidths[i]) > 0.05)) saveWidths(drag.widths);
    if (drag.kind === 'row' && drag.heights[drag.index] !== savedHeights[drag.index]) saveHeights(drag.heights);
    setDrag(null);
  };
  // Keyboard on a focused line: arrows move it (for people who can't drag).
  const keyCol = (c) => (e) => {
    const step = { ArrowRight: rtl ? -2 : 2, ArrowLeft: rtl ? 2 : -2 }[e.key];
    if (step) { e.preventDefault(); saveWidths(moveColumnLine(savedWidths, c, step)); }
  };
  const keyRow = (r) => (e) => {
    const step = { ArrowDown: 0.5, ArrowUp: -0.5 }[e.key];
    if (step) { e.preventDefault(); saveHeights(savedHeights.map((h, i) => (i === r ? clampRowHeight((h || 1) + step) : h))); }
  };

  // On a phone the table scrolls sideways; even a very narrow column keeps about 60px to type in.
  let edge = 0;
  const lines = widths.slice(0, -1).map(w => (edge += w));
  const small = 'mt-3 text-sm px-3 py-2 rounded-xl border font-bold';
  return (
    <>
      <Hint>Type in any cell, or tap the <b>book button</b> in a cell to put an ayah in it. Leave cells empty for students to write in. <b>Drag the lines between cells</b> to make a column wider or a row taller, so each cell fits its question and answer.</Hint>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <AddBtn onClick={addRow}>Row</AddBtn>
        <AddBtn onClick={addCol}>Column</AddBtn>
        {rows.length > 1 && <button type="button" onClick={removeRow} className={`${small} text-red-600 border-red-200`}>− Row</button>}
        {cols > 1 && <button type="button" onClick={removeCol} className={`${small} text-red-600 border-red-200`}>− Column</button>}
        <button type="button" aria-expanded={sizesOpen} onClick={() => setSizesOpen(o => !o)} className={`${small} inline-flex items-center gap-1.5 ${sizesOpen ? 'bg-brand-50 text-brand-800 border-brand-300' : 'text-slate-700 border-slate-300'}`}><Icon name="Ruler" size={16} />Cell sizes</button>
      </div>
      <div className="mb-3"><Toggle checked={q.headerRow} onChange={(v) => set('headerRow', v)}>First row is a heading (shaded, bold)</Toggle></div>
      <div className="overflow-x-auto pb-2">
        <div ref={wrap} className="relative" dir={UI.dir} style={{ minWidth: Math.max(cols * 130, ...widths.map(w => 6000 / w)) }} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <table className="w-full border-collapse table-fixed" dir={UI.dir}>
            <colgroup>{widths.map((w, c) => <col key={c} style={{ width: `${w}%` }} />)}</colgroup>
            <tbody>
              {rows.map((row, r) => {
                const h = heights[r];
                return (
                  <tr key={r}>
                    {Array.from({ length: cols }, (_, c) => (
                      <td key={c} className={`relative border border-slate-300 p-0 align-top ${q.headerRow && r === 0 ? 'bg-slate-100' : 'bg-white'}`} style={h > 0 ? { height: h * ROW_LINE_PX } : undefined}>
                        <TableCell value={row[c] || ''} head={q.headerRow && r === 0} minHeight={h > 0 ? h * ROW_LINE_PX - 2 : undefined} onChange={(v) => cell(r, c, v)} />
                        {/* The bottom line of the row: drag it down for a taller row. */}
                        <div role="separator" aria-orientation="horizontal" aria-label={`Row ${r + 1} height`} aria-valuetext={fmtLines(h)} tabIndex={c === 0 ? 0 : -1}
                          onPointerDown={startRow(r)} onKeyDown={keyRow(r)} title="Drag to make this row taller or shorter"
                          className="table-row-handle absolute inset-x-0 -bottom-2 h-4 z-10 cursor-row-resize touch-none group outline-none">
                          <span className={`absolute inset-x-0 top-1/2 h-[3px] -mt-[1px] rounded bg-brand-500 ${drag?.kind === 'row' && drag.index === r ? 'opacity-100' : 'opacity-0 group-hover:opacity-60 group-focus-visible:opacity-100'}`} />
                        </div>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {/* The lines between columns: drag sideways to share width between the two columns. */}
          {lines.map((at, c) => (
            <div key={c} role="separator" aria-orientation="vertical" aria-label={`Width of columns ${c + 1} and ${c + 2}`} aria-valuetext={`${fmtPct(widths[c])} and ${fmtPct(widths[c + 1])}`} tabIndex={0}
              onPointerDown={startCol(c)} onKeyDown={keyCol(c)} title="Drag to make a column wider or narrower"
              className="table-col-handle absolute top-0 bottom-0 w-4 -ms-2 z-20 cursor-col-resize touch-none group outline-none"
              style={{ insetInlineStart: `${at}%` }}>
              <span className={`absolute inset-y-0 start-1/2 w-[3px] -ms-[1px] rounded bg-brand-500 ${drag?.kind === 'col' && drag.index === c ? 'opacity-100' : 'opacity-0 group-hover:opacity-60 group-focus-visible:opacity-100'}`} />
            </div>
          ))}
          {drag && (
            <div className="absolute top-1 left-1/2 -translate-x-1/2 z-30 bg-slate-900 text-white text-xs font-bold rounded-lg px-2 py-1 pointer-events-none whitespace-nowrap" dir="ltr">
              {drag.kind === 'col' ? `${fmtPct(drag.widths[drag.index])} · ${fmtPct(drag.widths[drag.index + 1])}` : fmtLines(drag.heights[drag.index])}
            </div>
          )}
        </div>
      </div>
      {sizesOpen && (
        <div className="mt-3 bg-slate-50 border border-slate-200 rounded-2xl p-3" dir="ltr">
          <div className="text-sm font-bold text-slate-700 mb-2">Column widths <span className="font-normal text-slate-500">(% of the table, {rtl ? 'column 1 is on the right' : 'column 1 is on the left'})</span></div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 mb-3">
            {savedWidths.map((w, c) => (
              <label key={c} className="flex items-center gap-2 text-sm font-bold text-slate-600">Col {c + 1}
                <SizeStepper value={Math.round(w)} step={5} min={TABLE_MIN_COL} onCommit={(n) => { if (cols > 1) saveWidths(setColumnWidth(savedWidths, c, n)); }} />
              </label>
            ))}
          </div>
          <div className="text-sm font-bold text-slate-700 mb-2">Row heights <span className="font-normal text-slate-500">(lines of space; 0 = fits its text)</span></div>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {savedHeights.map((h, r) => (
              <label key={r} className="flex items-center gap-2 text-sm font-bold text-slate-600">Row {r + 1}
                <SizeStepper value={h} step={0.5} decimals onCommit={(n) => saveHeights(savedHeights.map((x, i) => (i === r ? clampRowHeight(h === 0 && n > 0 ? Math.max(n, 1.5) : n) : x)))} />
              </label>
            ))}
          </div>
          {sized && <button type="button" onClick={evenOut} className="mt-3 text-sm px-3 py-2 rounded-xl border font-bold text-slate-700 border-slate-300 bg-white inline-flex items-center gap-1.5"><Icon name="RotateCcw" size={15} />Make all even again</button>}
        </div>
      )}
    </>
  );
}

// One table cell: plain text with a book button, or — when it holds an ayah — the ayah itself with Change / ✕.
function TableCell({ value, head, minHeight, onChange }) {
  const UI = useUI();
  useQuran();
  const [edit, setEdit] = useState(false);
  const parts = parseRich(value);
  const tokens = parts.filter(p => p.token);
  const icon = 'w-7 h-7 rounded-lg flex items-center justify-center';
  if (tokens.length && !edit) {
    const extra = parts.filter(p => !p.token).map(p => p.text).join(' ').trim();
    return (
      <div className="p-1.5">
        <div className={`quran-scope qf-${UI.quranFont} text-slate-900 leading-relaxed`} style={{ fontSize: 20 }} dir="rtl">
          {parts.map((p, i) => (p.token ? <QuranRun key={i} token={p.token} reveal /> : <span key={i} className={UI.font}>{p.text}</span>))}
        </div>
        <div className="flex items-center gap-1 mt-1" dir="ltr">
          <button type="button" onClick={() => UI.openQuran({ initial: tokens[0].token, onDone: (tok) => onChange(value.replace(tokens[0].raw, tok)) })} className="px-2 h-7 rounded-lg text-xs font-bold text-brand-700 bg-brand-50 hover:bg-brand-100 inline-flex items-center gap-1"><Icon name="Pencil" size={12} />Change</button>
          <button type="button" title={extra ? 'Edit the words in this cell' : 'Add words to this cell'} aria-label="Edit cell text" onClick={() => setEdit(true)} className={`${icon} text-slate-500 hover:bg-slate-100`}><Icon name="Type" size={14} /></button>
          <span className="flex-1" />
          <button type="button" aria-label="Empty this cell" onClick={() => onChange('')} className={`${icon} text-slate-400 hover:text-red-600 hover:bg-red-50`}><Icon name="X" size={14} /></button>
        </div>
      </div>
    );
  }
  return (
    <div className="relative">
      <textarea rows={1} value={value} onChange={(e) => onChange(e.target.value)} onBlur={() => setEdit(false)} autoFocus={edit} dir={UI.dir} style={minHeight ? { minHeight } : undefined}
        className={`w-full resize-none px-2 py-2 pe-9 ${UI.font} text-lg outline-none focus:bg-brand-50 bg-transparent ${head ? 'font-bold' : ''}`} />
      <button type="button" aria-label="Put an ayah in this cell" title="Put an ayah in this cell" onMouseDown={(e) => e.preventDefault()}
        onClick={() => UI.openQuran({ onDone: (tok) => { setEdit(false); onChange(value.trim() ? `${value.trim()} ${tok}` : tok); } })}
        className={`absolute end-1 top-1.5 ${icon} text-brand-600 hover:bg-brand-50`}><Icon name="BookOpenText" size={16} /></button>
    </div>
  );
}

function ImageEditor({ q, set }) {
  const [busy, setBusy] = useState(false);
  const onFile = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setBusy(true);
    try { set('src', await resizeImage(file, 1000, 'image/jpeg')); }
    catch { alert('Could not read that picture. Please try a JPG or PNG.'); }
    setBusy(false);
  };
  return (
    <>
      <label className="flex items-center justify-center gap-2 border-2 border-dashed border-brand-300 rounded-xl p-4 text-brand-700 font-bold cursor-pointer hover:bg-brand-50">
        <input type="file" accept="image/*" onChange={onFile} className="hidden" />
        <Icon name={busy ? 'Loader2' : 'Image'} size={20} />
        {busy ? 'Loading…' : q.src ? 'Change picture' : 'Choose a picture or take a photo'}
      </label>
      {q.src && (
        <div className="mt-3">
          <img src={q.src} alt="" className="max-h-48 mx-auto border rounded" />
          <div className="flex items-center gap-3 mt-3">
            <span className="text-sm font-bold text-slate-600 whitespace-nowrap">Size on paper</span>
            <input type="range" min="20" max="100" step="5" value={q.width || 60} onChange={(e) => set('width', +e.target.value)} className="flex-1 accent-brand-600" />
            <span className="text-sm w-12">{q.width || 60}%</span>
          </div>
          <label className="block mt-3 mb-1 text-sm font-bold text-slate-600">Caption (optional)</label>
          <AutoText value={q.caption || ''} onChange={(v) => set('caption', v)} />
        </div>
      )}
      <div className="flex items-center gap-3 mt-3">
        <span className="text-sm font-bold text-slate-600">Answer lines below</span>
        <Stepper value={q.lines} onChange={(v) => set('lines', v)} />
      </div>
    </>
  );
}
