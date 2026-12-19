import { useEffect, useMemo, useState } from 'react'
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { db } from '../firebase'
import Icon from './Icon'

const ago = (t) => {
  const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
  if (!isFinite(s) || !t) return '—';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
};
const when = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const time = (x) => new Date(x || 0).getTime() || 0;
const LABEL = {
  open: 'Opened the app', app_installed: 'Installed the app', notification_permission: 'Notifications', sign_out: 'Signed out',
  lisan_convert: 'Converted English → Lisan', lisan_typing: 'Typed English → Lisan', converter_open: 'Opened the English → LSD converter',
  converter_copy: 'Copied from the converter', word_added: 'Added a word to the dictionary',
  paper_created: 'Made a new paper', paper_edited: 'Worked on a paper', paper_last_edit: 'Last edit to a paper',
  paper_copied: 'Copied a paper', paper_trashed: 'Moved a paper to the trash', paper_restored: 'Restored a paper', paper_deleted: 'Deleted a paper for good',
  pdf_download: 'Downloaded a PDF', word_download: 'Downloaded a Word file', print: 'Printed', paper_shared: 'Shared a copy of a paper', template_shared: 'Shared a template',
  template_saved: 'Saved a template', invite_created: 'Invited colleagues to a paper', paper_joined: 'Joined a paper', paper_left: 'Left a paper',
  shared_paper_opened: 'Opened a shared paper', school_saved: 'Saved their school name & logo', feedback_sent: 'Sent feedback',
};
const PAGE = 1000;   // events loaded at a time
const FEED = 100;    // rows shown in the activity list at a time
const LISAN = ['lisan_convert', 'lisan_typing', 'converter_copy'];
// Typing events arrive every 20 seconds while a teacher types; they have their own section below.
const NOISY = new Set(['lisan_typing']);
const DENIED = 'Publish the latest firestore.rules in the Firebase console (Firestore Database → Rules) to see activity.';

const detail = (e) => {
  const d = e.data || {};
  if (e.type === 'notification_permission') return `: ${d.result}`;
  if (e.type === 'word_added') return `: ${d.en} → ${d.lisan}`;
  if (e.type === 'school_saved') return d.name ? `: ${d.name}${d.logo ? ' (with logo)' : ''}` : d.logo ? ': logo only' : '';
  if (e.type === 'feedback_sent') return d.kind ? ` (${d.kind})` : '';
  if (d.title) return `: ${d.title}${(e.type === 'pdf_download' || e.type === 'word_download') && d.mode === 'key' ? ' (answer key)' : ''}`;
  return '';
};

// Everything the tab shows, worked out from the raw data (kept apart from React so it can be tested).
export function buildActivity({ presence = [], events = [], papers = [], users = [], now = Date.now() }) {
  const live = (x) => now - time(x.lastSeen);
  const online = presence.filter(p => live(p) < 150000);
  const use = events.filter(e => LISAN.includes(e.type));
  const top = {};
  events.filter(e => e.type === 'lisan_typing').forEach(e => (e.data?.words || []).forEach(([en]) => { top[en] = (top[en] || 0) + 1; }));

  // Every paper's latest edit, read from the papers themselves, so no teacher's paper work is missing.
  const paperEdits = papers.filter(p => p.lastEdited).map(p => ({
    id: `paper-${p.id}`, type: 'paper_last_edit', at: p.lastEdited,
    userId: p.lastEditedBy?.uid || p.userId, name: p.lastEditedBy?.name || p.authorName || '',
    data: { title: [p.header?.examName, p.header?.className].filter(Boolean).join(' — ') || 'Untitled' },
  }));

  // One row per teacher, from every place a teacher can show up.
  const t = new Map();
  const row = (id) => {
    if (!id) return null;
    if (!t.has(id)) t.set(id, { id, name: '', email: '', last: 0, lastWhat: '', opens: 0, made: 0, pdfs: 0, prints: 0, lisan: 0, papers: 0, installed: false, online: false });
    return t.get(id);
  };
  const seen = (r, at, what) => { const ms = time(at); if (ms > r.last) { r.last = ms; r.lastWhat = what; } };
  users.forEach(u => { const r = row(u.id); r.name ||= u.displayName || u.name || ''; r.email ||= u.email || ''; seen(r, u.lastSeen, 'Opened the app'); });
  presence.forEach(p => { const r = row(p.id); r.name ||= p.name || ''; r.email ||= p.email || ''; r.installed = !!p.installed; r.online = live(p) < 150000; seen(r, p.lastSeen, 'Using the app'); });
  papers.forEach(p => { const r = row(p.userId); if (!r) return; if (!p.deletedAt) r.papers++; r.name ||= p.authorName || ''; });
  paperEdits.forEach(e => { const r = row(e.userId); if (r) { r.name ||= e.name; seen(r, e.at, `${LABEL[e.type]}: ${e.data.title}`); } });
  events.forEach(e => {
    const r = row(e.userId); if (!r) return;
    r.name ||= e.name || ''; r.email ||= e.email || '';
    if (e.type === 'open') r.opens++;
    if (e.type === 'paper_created') r.made++;
    if (e.type === 'pdf_download') r.pdfs++;
    if (e.type === 'print') r.prints++;
    if (LISAN.includes(e.type)) r.lisan++;
    seen(r, e.at, `${LABEL[e.type] || e.type}${detail(e)}`);
  });
  const teachers = [...t.values()].sort((a, b) => b.last - a.last);
  const nameOf = Object.fromEntries(teachers.map(r => [r.id, r.name || r.email]));

  // The feed: logged events (minus typing bursts) plus each paper's latest edit, newest first.
  const feed = [...events.filter(e => !NOISY.has(e.type)), ...paperEdits]
    .map(e => ({ ...e, who: e.name || e.email || nameOf[e.userId] || 'Someone' }))
    .sort((a, b) => time(b.at) - time(a.at));
  return {
    online, use, top: Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 40),
    useUsers: new Set(use.map(e => e.userId)).size,
    opened: events.filter(e => e.type === 'converter_open').length,
    today: events.filter(e => e.type === 'open' && now - time(e.at) < 86400000).length,
    activeToday: teachers.filter(r => now - r.last < 86400000).length,
    active7: teachers.filter(r => now - r.last < 7 * 86400000).length,
    installed: presence.filter(p => p.installed).length,
    notif: presence.filter(p => p.notifications === 'granted').length,
    blocked: presence.filter(p => p.notifications === 'denied').length,
    notAsked: presence.filter(p => p.installed && p.notifications === 'default').length,
    teachers, feed, oldest: events.length ? events[events.length - 1].at : null,
  };
}

// Live view for the admin: who is online, every teacher's latest activity, the full activity feed,
// and how the English → Lisan tools and the dictionary are used.
// papers and users come from the admin panel (it reads them already), so paper work shows even for
// teachers whose app never logged events (older versions, the classic app).
export default function ActivityTab({ papers = [], users = [], search = '' }) {
  const [presence, setPresence] = useState([]);
  const [events, setEvents] = useState([]);
  const [dict, setDict] = useState([]);
  const [error, setError] = useState('');
  const [pageSize, setPageSize] = useState(PAGE);
  const [feedSize, setFeedSize] = useState(FEED);
  const [teacher, setTeacher] = useState(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const fail = (e) => setError(e?.code === 'permission-denied' ? DENIED : 'Could not load activity.');
    const a = onSnapshot(collection(db, 'presence'), (s) => setPresence(s.docs.map(d => ({ id: d.id, ...d.data() }))), fail);
    const c = onSnapshot(collection(db, 'lisanWords'), (s) => setDict(s.docs.map(d => ({ id: d.id, ...d.data() })).sort((x, y) => (y.updatedAt || '').localeCompare(x.updatedAt || ''))), () => {});
    const t = setInterval(() => tick(n => n + 1), 30000);
    return () => { a(); c(); clearInterval(t); };
  }, []);
  useEffect(() => {
    const fail = (e) => setError(e?.code === 'permission-denied' ? DENIED : 'Could not load activity.');
    return onSnapshot(query(collection(db, 'events'), orderBy('ts', 'desc'), limit(pageSize)), (s) => setEvents(s.docs.map(d => ({ id: d.id, ...d.data() }))), fail);
  }, [pageSize]);

  const v = useMemo(() => buildActivity({ presence, events, papers, users }), [presence, events, papers, users]);

  if (error) return <p className="text-red-600 font-bold p-3">{error}</p>;
  const q = search.trim().toLowerCase();
  const matches = (...xs) => !q || xs.some(x => String(x || '').toLowerCase().includes(q));
  const teachers = v.teachers.filter(r => matches(r.name, r.email));
  const picked = teacher ? v.teachers.find(r => r.id === teacher) : null;
  const feed = v.feed.filter(e => (picked ? e.userId === picked.id : matches(e.who, e.email, e.data?.title)));
  const who = (x) => x.name || x.email || 'Someone';
  const full = events.length >= pageSize;
  return (
    <div className="p-2 space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        {[['Online now', v.online.length], ['Active today', v.activeToday], ['Active this week', v.active7], ['Teachers', v.teachers.length], ['Opens today', v.today], ['Installed app', v.installed], ['Notifications on', v.notif], ['Blocked / not asked', `${v.blocked} / ${v.notAsked}`]].map(([l, n]) => (
          <div key={l} className="bg-slate-50 rounded-2xl p-3"><div className="text-2xl font-extrabold text-slate-900">{n}</div><div className="text-xs font-bold text-slate-500">{l}</div></div>))}
      </div>

      <section>
        <h3 className="font-extrabold text-slate-900 mb-1 inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-green-500" />Online now</h3>
        {v.online.length === 0 && <p className="text-sm text-slate-500">Nobody right now.</p>}
        {v.online.map(p => <div key={p.id} className="text-sm py-1">{who(p)} <span className="text-slate-400">· {p.installed ? 'installed app' : 'browser'}</span></div>)}
      </section>

      <section>
        <h3 className="font-extrabold text-slate-900 mb-1">Teachers <span className="text-sm font-bold text-slate-500">· {teachers.length} · tap one to see only their activity</span></h3>
        <div className="max-h-96 overflow-y-auto border border-slate-100 rounded-2xl">
          {teachers.map(r => (
            <button key={r.id} onClick={() => { setTeacher(teacher === r.id ? null : r.id); setFeedSize(FEED); }} className={`w-full text-start px-3 py-2 border-b border-slate-100 last:border-0 hover:bg-slate-50 ${teacher === r.id ? 'bg-brand-50' : ''}`}>
              <div className="flex justify-between gap-2 text-sm">
                <span className="font-bold text-slate-900 truncate">{r.online && <span className="inline-block w-2 h-2 rounded-full bg-green-500 me-1.5" />}{r.name || r.email || 'Unknown teacher'}</span>
                <span className="text-slate-500 shrink-0">{r.last ? ago(r.last) : '—'}</span>
              </div>
              <div className="text-xs text-slate-500 truncate" dir="auto">{r.lastWhat || 'No activity recorded'}</div>
              <div className="text-xs text-slate-400">{r.papers} papers · {r.made} made · {r.pdfs} PDFs · {r.prints} prints · {r.opens} opens · {r.lisan} Lisan uses{r.installed ? ' · installed app' : ''}</div>
            </button>))}
        </div>
      </section>

      <section>
        <h3 className="font-extrabold text-slate-900 mb-1 flex flex-wrap items-center gap-2">
          {picked ? <>Activity of {picked.name || picked.email || 'this teacher'} <button onClick={() => setTeacher(null)} className="text-sm font-bold text-brand-700">Show everyone</button></> : 'Recent activity'}
        </h3>
        <p className="text-xs text-slate-500 mb-1">Counts and this list cover the latest {events.length} events{v.oldest ? `, back to ${when(v.oldest)}` : ''}, plus each paper’s last edit.</p>
        {feed.length === 0 && <p className="text-sm text-slate-500">Nothing recorded yet.</p>}
        {feed.slice(0, feedSize).map(e => (
          <div key={e.id} className="text-sm py-1 flex justify-between gap-2 border-b border-slate-50 last:border-0"><span className="truncate" dir="auto">{picked ? '' : `${e.who} — `}{LABEL[e.type] || e.type}{detail(e)}</span><span className="text-slate-500 shrink-0">{when(e.at)}</span></div>))}
        <div className="flex flex-wrap gap-2 mt-2">
          {feed.length > feedSize && <button onClick={() => setFeedSize(n => n + FEED)} className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-300 text-slate-700">Show more</button>}
          {full && <button onClick={() => setPageSize(n => n + PAGE)} className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-300 text-slate-700">Load older activity</button>}
        </div>
      </section>

      <section>
        <h3 className="font-extrabold text-slate-900 mb-1 inline-flex items-center gap-1.5"><Icon name="Languages" />English → Lisan <span className="text-sm font-bold text-slate-500">· {v.use.length} uses by {v.useUsers} teachers · converter opened {v.opened}×</span></h3>
        {v.top.length > 0 && (
          <div className="mb-3">
            <div className="text-xs font-bold text-slate-500 mb-1">Most converted words while typing</div>
            <div className="flex flex-wrap gap-1.5">{v.top.map(([w, n]) => <span key={w} className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 text-sm font-bold">{w}{n > 1 && ` ×${n}`}</span>)}</div>
          </div>)}
        {v.use.filter(e => !picked || e.userId === picked.id).slice(0, 40).map(e => (
          <div key={e.id} className="text-sm py-1.5 border-b border-slate-100 last:border-0">
            <div className="text-xs text-slate-500">{who(e)} · {when(e.at)} · {LABEL[e.type]}</div>
            {e.type === 'lisan_typing'
              ? <div dir="auto" className="text-slate-800">{(e.data?.words || []).map(([en, li]) => `${en} → ${li}`).join('   ·   ')}</div>
              : <><div dir="auto" className="text-slate-700 truncate">{e.data?.from}</div><div dir="auto" className="font-bold text-slate-900 truncate">{e.data?.to}</div></>}
          </div>))}
      </section>

      <section>
        <h3 className="font-extrabold text-slate-900 mb-1">Words teachers added to the dictionary <span className="text-sm font-bold text-slate-500">· {dict.length}</span></h3>
        {dict.length === 0 && <p className="text-sm text-slate-500">None yet.</p>}
        {dict.slice(0, 80).map(x => (
          <div key={x.id} className="text-sm py-1 flex justify-between gap-2"><span><b>{x.id}</b> → <span dir="auto" className="font-bold">{x.lisan}</span> <span className="text-slate-500">· {x.byName || 'a teacher'}</span></span><span className="text-slate-500 shrink-0">{x.updatedAt ? when(x.updatedAt) : ''}</span></div>))}
      </section>
    </div>
  );
}
