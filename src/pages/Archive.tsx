import { useLiveQuery } from 'dexie-react-hooks';
import Title from '../components/Title';
import { useMemo, useState } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router-dom';
import AddSearch from '../components/AddSearch';
import { ManageCollections } from '../components/Collections';
import { Chips, Progress } from '../components/ui';
import { db } from '../db/db';
import { BOOK_FORMATS, CONTENT_TYPES, STATUSES, type BookFormat, type ContentType, type Status } from '../db/types';
import { formatDate, matches } from '../lib/text';
import { useAirInfo } from '../lib/airInfo';
import { statusLabel, verbs } from '../lib/status';
import type { Content } from '../db/types';
import ContentDetail from './ContentDetail';

export default function Archive() {
  return (
    <Routes>
      <Route index element={<ArchiveList />} />
      <Route path=":id" element={<ContentDetail />} />
    </Routes>
  );
}

function readPref<T>(k: string, d: T): T {
  try { return (JSON.parse(sessionStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; }
}
function writePref(k: string, v: unknown) {
  try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ }
}

function ArchiveList() {
  const nav = useNavigate();
  const [q, setQ] = useState(() => readPref('a.q', ''));
  const [type, setType] = useState<ContentType | ''>(() => readPref('a.type', ''));
  const [status, setStatus] = useState<Filter>(() => readPref('a.status', ''));
  const [format, setFormat] = useState<BookFormat | ''>(() => readPref('a.format', ''));
  const [adding, setAdding] = useState(false);
  const [col, setCol] = useState<string>(() => readPref('a.col', ''));
  const [managing, setManaging] = useState(false);
  const collections = useLiveQuery(() => db.collections.orderBy('name').toArray(), []) ?? [];
  const colItems = useLiveQuery(() => db.collectionItems.where('collectionId').equals(col || '-').toArray(), [col]);
  const inCol = useMemo(() => new Set((colItems ?? []).map((i) => i.contentId)), [colItems]);

  const contents = useLiveQuery(() => db.contents.orderBy('updatedAt').reverse().toArray(), []);
  const editions = useLiveQuery(() => db.editions.toArray(), []);

  const airInfo = useAirInfo(contents);

  const formatsBy = useMemo(() => {
    const m = new Map<string, Set<BookFormat>>();
    for (const e of editions ?? []) {
      if (!m.has(e.contentId)) m.set(e.contentId, new Set());
      m.get(e.contentId)!.add(e.format);
    }
    return m;
  }, [editions]);

  let items = (contents ?? []).filter(
    (c) =>
      (!type || c.type === type) &&
      matchFilter(c, status, airInfo.get(c.id)) &&
      (!col || inCol.has(c.id)) &&
      (!format || (c.type === 'book' && formatsBy.get(c.id)?.has(format))) &&
      matches(q, c.title, c.originalTitle, c.creator, c.genre, c.platform, c.cast, c.notes),
  );

  if (status === 'soon') items = [...items].sort((a, b) => (airInfo.get(a.id)?.soon?.date ?? '').localeCompare(airInfo.get(b.id)?.soon?.date ?? ''));

  const upd = <T,>(k: string, fn: (v: T) => void) => (v: T) => { writePref(k, v); fn(v); };

  return (
    <section>
      <h1>Arşiv</h1>
      <input className="search" type="search" placeholder="Başlık, yazar, yönetmen, not ara…" value={q}
        onChange={(e) => upd('a.q', setQ)(e.target.value)} aria-label="Ara" />
      <Chips value={type} options={CONTENT_TYPES} onChange={upd('a.type', (v: ContentType | '') => { setType(v); if (v !== 'book') setFormat(''); if (v && v !== 'series' && (status === 'new' || status === 'soon')) { writePref('a.status', ''); setStatus(''); } })} all="Tümü" />
      <Chips value={status} options={filterLabels(type)} onChange={upd('a.status', setStatus)} all="Her durum" />
      {collections.length > 0 && (
        <div className="chips">
          <button className={'chip' + (!col ? ' on' : '')} onClick={() => upd('a.col', setCol)('')}>Tüm koleksiyonlar</button>
          {collections.map((c) => (
            <button key={c.id} className={'chip' + (col === c.id ? ' on' : '')} onClick={() => upd('a.col', setCol)(col === c.id ? '' : c.id)}>▣ {c.name}</button>
          ))}
          <button className="chip" onClick={() => setManaging(true)} aria-label="Koleksiyonları düzenle">✎</button>
        </div>
      )}
      {managing && <ManageCollections onClose={() => setManaging(false)} />}
      {type === 'book' && <Chips value={format} options={BOOK_FORMATS} onChange={upd('a.format', setFormat)} all="Her format" />}

      {contents === undefined ? null : contents.length === 0 ? (
        <div className="card empty">
          Arşivin boş. Sağ alttaki <b>+</b> ile ilk kitabını, filmini ya da diziyi ekle.
        </div>
      ) : items.length === 0 ? (
        <p className="empty">Bu filtreyle eşleşen içerik yok.</p>
      ) : (
        <div className="list">
          <p className="muted small" style={{ margin: 0 }}>{items.length} içerik</p>
          {items.map((c) => (
            <Link key={c.id} to={c.id} className="card item" style={{ display: 'flex', gap: 12 }}>
              {c.coverUrl && <img className="thumb" src={c.coverUrl} alt="" loading="lazy" />}
              <div style={{ flex: 1, minWidth: 0 }}>
              <div className="spread">
                <Title c={c} />
                {c.rating ? <span className="badge gold">★ {c.rating}</span> : null}
              </div>
              <div className="row small muted" style={{ marginTop: 4 }}>
                <span className="badge">{CONTENT_TYPES[c.type]}</span>
                <span className="badge">{statusLabel(c)}</span>
                {airInfo.get(c.id)?.newEp && <span className="badge new">Yeni: {airInfo.get(c.id)!.newEp}</span>}
                {airInfo.get(c.id)?.soon && <span className="badge gold">{airInfo.get(c.id)!.soon!.label} · {formatDate(airInfo.get(c.id)!.soon!.date)}</span>}
                {c.creator && <span>{c.creator}</span>}
                {c.year && <span>· {c.year}</span>}
              </div>
              {c.status === 'in_progress' && <Progress value={c.progress} />}
              </div>
            </Link>
          ))}
        </div>
      )}
      <button className="fab" aria-label="Yeni içerik ekle" onClick={() => setAdding(true)}>+</button>
      {adding && <AddSearch initialType={type || undefined} onClose={() => setAdding(false)} />}
    </section>
  );
}

type Filter = '' | Status | 'new' | 'soon';
function filterLabels(t: ContentType | ''): Record<Exclude<Filter, ''>, string> {
  const v = verbs(t);
  const base = { in_progress: v.in_progress, completed: v.completed, planned: v.planned, dropped: STATUSES.dropped };
  if (t && t !== 'series') return base as Record<Exclude<Filter, ''>, string>;
  return { in_progress: v.in_progress, new: 'Yeni bölüm çıktı', soon: 'Yakında', completed: v.completed, planned: v.planned, dropped: STATUSES.dropped };
}

function matchFilter(c: Content, f: Filter, air?: { newEp?: string; soon?: unknown }) {
  if (!f) return true;
  if (f === 'new') return !!air?.newEp;
  if (f === 'soon') return !!air?.soon;
  return c.status === f;
}
