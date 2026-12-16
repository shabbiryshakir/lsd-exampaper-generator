import { useEffect, useMemo, useState } from 'react'
import { collection, getDocs } from 'firebase/firestore'
import { db } from '../firebase'
import Icon from './Icon'
import ActivityTab from './ActivityTab'
import { fromCloud, normalizeHeader, savedSchoolOf, LEGACY_SCHOOL_INFO } from '../lib/paper'
const SIGNATURE_NAME = 'M Shabbir Shakir'
import { exportDictionary } from '../lib/dictionary'
import { loadFeedback, setFeedbackStatus, removeFeedback, FEEDBACK_KINDS, replyEmail, gmailCompose, copyEmail, markReplied, notificationsOn, askForNotifications } from '../lib/feedback'

// Emails that see the admin panel. Firestore rules (firestore.rules → isAdmin) must list the same emails.
export const ADMIN_EMAILS = ['shabbiryshakir@gmail.com'];
export const isAdmin = (user) => !!user?.email && ADMIN_EMAILS.includes(user.email.toLowerCase());

const bytesOf = (data) => { try { return new Blob([JSON.stringify(data)]).size; } catch { return 0; } };
const fmtSize = (b) => b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
const fmtDate = (d) => d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const dayMs = 86400000;

// Read-only overview of every teacher and paper (same as the admin panel on the live site).
export default function AdminPanel({ onOpenPaper, onFeedbackCount, startTab = 'users' }) {
  const [data, setData] = useState(null);
  const [notifOn, setNotifOn] = useState(notificationsOn());
  const [replying, setReplying] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(startTab);
  const [fb, setFb] = useState({ list: null, error: '' });
  const [fbFilter, setFbFilter] = useState('new');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);

  const load = async () => {
    setError(''); setData(null);
    try {
      const [ps, us] = await Promise.all([getDocs(collection(db, 'papers')), getDocs(collection(db, 'users'))]);
      const papers = ps.docs.map(d => { const raw = d.data(); return { ...fromCloud({ id: d.id, ...raw }), _bytes: bytesOf(raw) }; })
        .sort((a, b) => new Date(b.lastEdited || 0) - new Date(a.lastEdited || 0));
      const users = us.docs.map(d => { const raw = d.data(); return { id: d.id, ...raw, _bytes: bytesOf(raw) }; });
      setData({ papers, users });
    } catch (e) {
      console.error('Admin fetch error:', e);
      setError(e?.code === 'permission-denied'
        ? 'Firestore rules do not allow admin access yet. Publish the latest firestore.rules in the Firebase console (Firestore Database → Rules).'
        : 'Could not load. Please check your internet connection.');
    }
  };
  const loadFb = async () => {
    try {
      const list = await loadFeedback();
      setFb({ list, error: '' });
      onFeedbackCount?.(list.filter(x => x.status === 'new').length);
    } catch (e) {
      console.error('Feedback fetch error:', e);
      setFb({ list: [], error: e?.code === 'permission-denied' ? 'Firestore rules do not allow feedback yet. Publish the latest firestore.rules in the Firebase console (Firestore Database → Rules).' : 'Could not load feedback.' });
    }
  };
  useEffect(() => { load(); loadFb(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const markFb = async (item, status) => { try { await setFeedbackStatus(item.id, status); loadFb(); } catch { alert('Could not update. Please try again.'); } };
  const deleteFb = async (item) => { if (!window.confirm('Delete this message for good?')) return; try { await removeFeedback(item.id); loadFb(); } catch { alert('Could not delete. Please try again.'); } };

  const view = useMemo(() => {
    if (!data) return null;
    const now = Date.now();
    const byUser = new Map();
    const userFor = (id) => {
      if (!byUser.has(id)) byUser.set(id, { id, name: '', email: '', papers: [], bytes: 0, last: 0, school: '', schoolSettings: null });
      return byUser.get(id);
    };
    data.users.forEach(u => {
      const r = userFor(u.id);
      r.name = u.displayName || u.name || ''; r.email = u.email || ''; r.bytes += u._bytes;
      // The school is saved as schoolSettings.nameAr (+ logo); teachers who never saved one have none.
      r.schoolSettings = savedSchoolOf(u);
      r.school = r.schoolSettings?.nameAr || '';
      r.last = Math.max(r.last, new Date(u.lastSeen || 0).getTime() || 0);
    });
    data.papers.forEach(p => {
      const r = userFor(p.userId || 'unknown');
      r.papers.push(p); r.bytes += p._bytes;
      if (!r.name) r.name = p.memberInfo?.[p.userId]?.name || p.authorName || '';
      r.last = Math.max(r.last, new Date(p.lastEdited || 0).getTime() || 0);
    });
    const users = [...byUser.values()].sort((a, b) => b.last - a.last);
    // Which school name and logo each teacher prints with.
    const schoolNames = {};
    let ownSchool = 0, legacy = 0, unset = 0, logos = 0;
    users.forEach(u => {
      const s = u.schoolSettings;
      if (s?.logo) logos++;
      if (!s || (!s.nameAr.trim() && !s.logo)) { unset++; return; }
      if (s.nameAr.trim() === LEGACY_SCHOOL_INFO.nameAr) legacy++; else ownSchool++;
      const k = s.nameAr.trim() || '(logo only)';
      schoolNames[k] = (schoolNames[k] || 0) + 1;
    });
    const live = data.papers.filter(p => !p.deletedAt);
    const count = (fn) => Object.entries(live.reduce((m, p) => { const k = fn(p); if (k) m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
    return {
      users, live,
      schools: { ownSchool, legacy, unset, logos, names: Object.entries(schoolNames).sort((a, b) => b[1] - a[1]) },
      totalBytes: users.reduce((s, u) => s + u.bytes, 0),
      active7: users.filter(u => now - u.last < 7 * dayMs).length,
      new7: live.filter(p => now - new Date(p.createdAt || p.lastEdited || 0).getTime() < 7 * dayMs).length,
      trashed: data.papers.length - live.length,
      shared: live.filter(p => (p.members || []).length > 1).length,
      classes: count(p => normalizeHeader(p.header).className).slice(0, 6),
      langs: count(p => p.layout?.language || 'lsd'),
    };
  }, [data]);

  const newCount = (fb.list || []).filter(x => x.status === 'new').length;
  const q = search.trim().toLowerCase();
  const match = (...xs) => !q || xs.some(x => String(x || '').toLowerCase().includes(q));

  if (error) return <Box><p className="text-red-600 font-bold mb-3">{error}</p><button onClick={load} className="font-bold text-brand-700">Try again</button></Box>;
  if (!view) return <Box><div className="flex items-center gap-2 text-slate-500"><Icon name="Loader2" />Loading everything…</div></Box>;

  const paperRow = (p) => {
    const h = normalizeHeader(p.header);
    const owner = view.users.find(u => u.id === p.userId);
    return (
      <button key={p.id} onClick={() => onOpenPaper(p, owner)} className="w-full text-start flex items-center gap-3 p-3 rounded-2xl hover:bg-slate-50 border-b border-slate-100 last:border-0">
        <Icon name="FileText" className="text-brand-600" />
        <div className="flex-1 min-w-0">
          <div className="font-bold text-slate-900 truncate" dir="auto">{h.examName || 'Untitled'} — {h.className}</div>
          <div className="text-xs text-slate-500 truncate">{owner?.name || p.authorName || 'Unknown'} · {fmtDate(p.lastEdited)} · {fmtSize(p._bytes)}{p.deletedAt ? ' · in trash' : ''}{(p.members || []).length > 1 ? ` · ${p.members.length} teachers` : ''}</div>
        </div>
        <Icon name="Eye" size={18} className="text-slate-400" />
      </button>
    );
  };

  return (
    <main className="max-w-5xl mx-auto px-4 pt-6">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-extrabold text-slate-900 inline-flex items-center gap-2"><Icon name="ShieldCheck" className="text-brand-700" />Admin</h1>
        <button onClick={() => { load(); loadFb(); }} className="text-sm font-bold text-brand-700 inline-flex items-center gap-1"><Icon name="RotateCcw" size={16} />Refresh</button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <Stat label="Teachers" value={view.users.length} hint={`${view.active7} active this week`} />
        <Stat label="Papers" value={view.live.length} hint={`${view.new7} new this week`} />
        <Stat label="Storage used" value={fmtSize(view.totalBytes)} hint="Firestore, all data" />
        <Stat label="Shared papers" value={view.shared} hint={`${view.trashed} in trash`} />
      </div>
      <div className="grid sm:grid-cols-3 gap-3 mb-5">
        <Box title="School name & logo">
          <div className="text-sm space-y-0.5 mb-2">
            <div><b>{view.schools.ownSchool}</b> teachers set their own school</div>
            <div><b>{view.schools.legacy}</b> saved Panjataniyah</div>
            <div><b>{view.schools.unset}</b> never set one (they print Panjataniyah)</div>
            <div><b>{view.schools.logos}</b> added a logo</div>
          </div>
          {view.schools.names.slice(0, 6).map(([k, n]) => <Bar key={k} label={k} n={n} max={view.schools.names[0][1]} />)}
        </Box>
        <Box title="Top classes">{view.classes.map(([k, n]) => <Bar key={k} label={k} n={n} max={view.classes[0][1]} />)}</Box>
        <Box title="Languages">{view.langs.map(([k, n]) => <Bar key={k} label={k === 'lsd' ? 'Lisan ud Dawat' : k === 'en' ? 'English' : k} n={n} max={view.langs[0][1]} />)}</Box>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="flex bg-slate-100 p-1 rounded-xl">
          {[['activity', 'Activity'], ['feedback', 'Feedback'], ['users', 'Teachers'], ['papers', 'All papers'], ['dictionary', 'Dictionary']].map(([k, l]) => <button key={k} onClick={() => { setTab(k); setSelected(null); }} className={`px-4 py-1.5 rounded-lg text-sm font-bold inline-flex items-center gap-1.5 ${tab === k ? 'bg-white shadow-sm text-brand-700' : 'text-slate-500'}`}>{l}{k === 'feedback' && newCount > 0 && <span className="bg-amber-500 text-white text-[11px] leading-none rounded-full px-1.5 py-1">{newCount}</span>}</button>)}
        </div>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search" className="flex-1 min-w-[10rem] border border-slate-200 rounded-xl px-3 py-2 text-sm focus:border-brand-500 focus:outline-none" />
      </div>

      <div className="bg-white rounded-3xl border border-slate-200 p-2 mb-10">
        {tab === 'activity' && <ActivityTab papers={data.papers} users={data.users} search={search} />}
        {tab === 'dictionary' && (
          <div className="p-3">
            <p className="text-slate-700 mb-3">All English → LSD spellings: the built-in words plus every fix teachers saved in the converter. <b>JSON</b> is a plain <code>{'{ "english": "lisan" }'}</code> list, the same shape as <code>WORDS</code> in IzanVite’s <code>lib/lisan-draft.ts</code>. <b>CSV</b> opens in Excel / Sheets and shows who added each word.</p>
            <div className="flex flex-wrap gap-2">
              {[['json', 'Download JSON'], ['csv', 'Download CSV']].map(([f, l]) => <button key={f} type="button" onClick={async () => { const n = await exportDictionary(f); alert(`${n} words downloaded.`); }} className="px-4 py-2.5 rounded-xl bg-brand-700 text-white text-sm font-bold inline-flex items-center gap-1.5"><Icon name="Download" size={16} />{l}</button>)}
            </div>
          </div>
        )}
        {tab === 'feedback' && (
          <div className="p-2">
            {fb.error && <p className="text-red-600 font-bold p-2">{fb.error}</p>}
            {!notifOn && <div className="flex flex-wrap items-center gap-2 mb-3 bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-900"><Icon name="Bell" size={18} /><span className="flex-1 min-w-[12rem]">Get a notification on this device when a teacher sends a message.</span><button onClick={async () => setNotifOn(await askForNotifications())} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 text-white">Turn on notifications</button></div>}
            <div className="flex gap-2 mb-3">
              {[['new', `New (${newCount})`], ['done', 'Done'], ['all', 'All']].map(([k, l]) => <button key={k} onClick={() => setFbFilter(k)} className={`px-3 py-1.5 rounded-lg text-xs font-bold ${fbFilter === k ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}>{l}</button>)}
            </div>
            {!fb.list && <div className="flex items-center gap-2 text-slate-500 p-3"><Icon name="Loader2" />Loading…</div>}
            {fb.list && fb.list.filter(x => (fbFilter === 'all' || (fbFilter === 'new') === (x.status === 'new')) && match(x.message, x.name, x.email)).map(x => {
              const kind = FEEDBACK_KINDS.find(k => k.id === x.kind);
              return (
                <div key={x.id} className="border-b border-slate-100 last:border-0 py-3 px-1">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-500 mb-1">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full ${x.kind === 'problem' ? 'bg-red-50 text-red-700' : x.kind === 'idea' ? 'bg-amber-50 text-amber-700' : 'bg-brand-50 text-brand-700'}`}><Icon name={kind?.icon || 'Mail'} size={12} />{kind?.label || x.kind}</span>
                    <span className="truncate">{x.name || 'Teacher'} · {x.email}</span>
                    <span className="ms-auto shrink-0">{x.createdAt ? new Date(x.createdAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</span>
                  </div>
                  <p className="text-slate-900 whitespace-pre-wrap break-words" dir="auto">{x.message}</p>
                  {x.diag && <details className="mt-1 text-xs text-slate-500"><summary className="cursor-pointer font-bold">Technical details</summary><pre className="whitespace-pre-wrap break-words mt-1 bg-slate-50 rounded-lg p-2">{Object.entries(x.diag).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre></details>}
                  <div className="flex flex-wrap gap-2 mt-2">
                    {x.email && <button onClick={() => setReplying(replying?.id === x.id ? null : { id: x.id, text: '' })} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-brand-700 text-white inline-flex items-center gap-1"><Icon name="Mail" size={13} />Reply</button>}
                    {x.repliedAt && <span className="px-2 py-1.5 text-xs font-bold text-brand-700 inline-flex items-center gap-1"><Icon name="Check" size={13} />Replied {new Date(x.repliedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>}
                    <button onClick={() => markFb(x, x.status === 'new' ? 'done' : 'new')} className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-300 text-slate-700">{x.status === 'new' ? 'Mark as done' : 'Move back to new'}</button>
                    <button onClick={() => deleteFb(x)} className="px-3 py-1.5 rounded-lg text-xs font-bold text-red-600 border border-red-200">Delete</button>
                  </div>
                  {replying?.id === x.id && <ReplyBox item={x} draft={replying.text} setDraft={(t) => setReplying({ id: x.id, text: t })} onSent={() => { setReplying(null); markReplied(x.id).then(loadFb).catch(() => {}); }} />}
                </div>
              );
            })}
            {fb.list && !fb.error && fb.list.filter(x => fbFilter === 'all' || (fbFilter === 'new') === (x.status === 'new')).length === 0 && <p className="text-slate-500 text-center py-8"><Icon name="Inbox" size={28} className="mx-auto mb-2 text-slate-300" />{fbFilter === 'new' ? 'No new messages. All caught up!' : 'Nothing here.'}</p>}
          </div>
        )}
        {tab === 'papers' && view.live.concat(data.papers.filter(p => p.deletedAt))
          .filter(p => { const h = normalizeHeader(p.header); return match(h.examName, h.className, p.authorName); }).map(paperRow)}
        {tab === 'users' && !selected && view.users.filter(u => match(u.name, u.email, u.school)).map(u => (
          <button key={u.id} onClick={() => setSelected(u.id)} className="w-full text-start flex items-center gap-3 p-3 rounded-2xl hover:bg-slate-50 border-b border-slate-100 last:border-0">
            <Icon name="UserRound" className="text-slate-400" />
            <div className="flex-1 min-w-0">
              <div className="font-bold text-slate-900 truncate">{u.name || 'Unknown teacher'}</div>
              <div className="text-xs text-slate-500 truncate" dir="auto">{[u.email, u.school || (u.schoolSettings?.logo ? 'logo only' : 'no school set (prints Panjataniyah)'), u.schoolSettings?.logo && u.school ? 'logo' : ''].filter(Boolean).join(' · ') || u.id}</div>
            </div>
            <div className="text-end text-xs text-slate-500 shrink-0">
              <div className="font-bold text-slate-800 text-sm">{u.papers.filter(p => !p.deletedAt).length} papers</div>
              <div>{fmtSize(u.bytes)} · {u.last ? fmtDate(u.last) : '—'}</div>
            </div>
          </button>
        ))}
        {tab === 'users' && selected && (() => {
          const u = view.users.find(x => x.id === selected);
          return (
            <>
              <button onClick={() => setSelected(null)} className="p-3 text-sm font-bold text-brand-700 inline-flex items-center gap-1"><Icon name="ArrowLeft" size={16} />All teachers</button>
              <div className="px-3 pb-2"><div className="font-bold text-lg">{u.name || 'Unknown teacher'}</div><div className="text-sm text-slate-500">{u.email} · {fmtSize(u.bytes)}</div></div>
              {u.papers.length ? u.papers.map(paperRow) : <p className="p-3 text-slate-500">No papers yet.</p>}
            </>
          );
        })()}
      </div>
    </main>
  );
}

function Stat({ label, value, hint }) {
  return <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-xs font-bold text-slate-500">{label}</div><div className="text-2xl font-extrabold text-slate-900 mt-1">{value}</div><div className="text-xs text-slate-500 mt-0.5">{hint}</div></div>;
}
function Box({ title, children }) {
  return <div className="bg-white rounded-2xl border border-slate-200 p-4">{title && <div className="text-xs font-bold text-slate-500 mb-2">{title}</div>}{children}</div>;
}
function Bar({ label, n, max }) {
  return (
    <div className="flex items-center gap-2 text-sm py-1">
      <span className="w-28 truncate" dir="auto">{label}</span>
      <span className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden"><span className="block h-full bg-brand-600 rounded-full" style={{ width: `${(n / max) * 100}%` }} /></span>
      <span className="w-8 text-end font-bold">{n}</span>
    </div>
  );
}

// Write a reply, see it in the app's email design, then copy it and paste it into Gmail.
function ReplyBox({ item, draft, setDraft, onSent }) {
  const mail = replyEmail(item, draft.trim() || '…');
  const [step, setStep] = useState('write');
  const send = async () => {
    const how = await copyEmail(replyEmail(item, draft.trim()));
    window.open(gmailCompose(item.email, mail.subject), '_blank', 'noopener');
    setStep(how === 'html' ? 'paste' : how === 'text' ? 'paste-text' : 'manual');
  };
  return (
    <div className="mt-3 border-2 border-brand-200 rounded-2xl p-3 bg-brand-50/40">
      {step === 'write' ? (
        <>
          <label className="block text-xs font-bold text-slate-600 mb-1">Your reply to {item.name || item.email} (greeting, quote and signature “{SIGNATURE_NAME}” are added for you)</label>
          <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} dir="auto" placeholder="Write your answer here…" className="w-full border border-slate-300 rounded-xl p-2.5 text-sm focus:border-brand-500 focus:outline-none bg-white" />
          <div className="text-xs font-bold text-slate-500 mt-2 mb-1">Preview</div>
          <iframe title="Email preview" srcDoc={mail.html} className="w-full h-80 rounded-xl border border-slate-200 bg-white" />
          <button type="button" disabled={!draft.trim()} onClick={send} className="mt-2 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-brand-700 disabled:opacity-40 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5"><Icon name="Send" size={15} />Copy email &amp; open Gmail</button>
        </>
      ) : (
        <div className="text-sm text-slate-800 space-y-2">
          <p className="font-bold text-brand-800 inline-flex items-center gap-1.5"><Icon name="Check" size={16} />Gmail is open with the address and subject filled in.</p>
          {step === 'manual'
            ? <p>Copying was blocked by the browser. Select the preview above, copy it, and paste it into the message.</p>
            : <p>Click in the message box in Gmail and <b>paste</b> (Ctrl+V, ⌘V, or long-press → Paste). {step === 'paste' ? 'The designed email appears — then press Send.' : 'This browser could only copy plain text.'}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={onSent} className="px-3 py-2 rounded-xl bg-brand-700 text-white text-xs font-bold">I sent it — mark as replied</button>
            <button type="button" onClick={() => setStep('write')} className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold">Back</button>
          </div>
        </div>
      )}
    </div>
  );
}
