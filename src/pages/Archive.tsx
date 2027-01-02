import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { useAdd } from '../components/add';
import Icon from '../components/Icon';
import { ArchiveSwitch } from '../components/Talk';
import Duplicates from '../components/Duplicates';
import { ManageCollections } from '../components/Collections';
import { Chips, IconButton, PageHeader, Tile } from '../components/ui';
import { db } from '../db/db';
import { BOOK_FORMATS, CONTENT_TYPES, STATUSES, type BookFormat, type ContentType, type Status } from '../db/types';
import { matches, shortDate } from '../lib/text';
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
  const add = useAdd();
  const params = new URLSearchParams(useLocation().search);
  const wanted = params.get('durum');
  const list = params.get('liste');
  const [q, setQ] = useState(() => (list ? '' : readPref('a.q', '')));
  const [type, setType] = useState<ContentType | ''>(() => (list ? '' : readPref('a.type', '')));
  const [status, setStatus] = useState<Filter>(() => (wanted === 'planned' ? 'planned' : list ? '' : readPref('a.status', '')));
  const [format, setFormat] = useState<BookFormat | ''>(() => (list ? '' : readPref('a.format', '')));
  const [col, setCol] = useState<string>(() => list ?? readPref('a.col', ''));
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

  const none = contents !== undefined && contents.length === 0;
  const clear = () => { upd('a.q', setQ)(''); upd('a.type', setType)(''); upd('a.status', setStatus)(''); upd('a.format', setFormat)(''); upd('a.col', setCol)(''); };

  return (
    <>
      <PageHeader title="Arşiv" actions={<IconButton icon="plus" label="Yeni içerik ekle" onClick={() => add(type || undefined)} />} />
      <ArchiveSwitch value="icerik" />
      {!none && <>
        <label className="searchfield" style={{ marginBottom: 14 }}><Icon name="search" size={19} />
          <input type="search" placeholder="Arşivinde ara" value={q} onChange={(e) => upd('a.q', setQ)(e.target.value)} aria-label="Arşivinde ara" /></label>
        <Chips value={type} options={CONTENT_TYPES} onChange={upd('a.type', (v: ContentType | '') => { setType(v); if (v !== 'book') upd('a.format', setFormat)(''); if (v && v !== 'series' && (status === 'new' || status === 'soon')) upd('a.status', setStatus)(''); })} all="Tümü" />
        <div className={'row filters' + (type === 'book' ? ' many' : '')}>
          <select className={'pill-select' + (status ? ' set' : '')} value={status} onChange={(e) => upd('a.status', setStatus)(e.target.value as Filter)} aria-label="Durum">
            <option value="">Her durum</option>
            {Object.entries(filterLabels(type)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {collections.length > 0 && (
            <select className={'pill-select' + (col ? ' set' : '')} value={col} onChange={(e) => (e.target.value === '*' ? setManaging(true) : upd('a.col', setCol)(e.target.value))} aria-label="Koleksiyon">
              <option value="">Koleksiyonlar</option>
              {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value="*">Düzenle…</option>
            </select>
          )}
          {type === 'book' && (
            <select className={'pill-select' + (format ? ' set' : '')} value={format} onChange={(e) => upd('a.format', setFormat)(e.target.value as BookFormat | '')} aria-label="Format">
              <option value="">Her format</option>
              {Object.entries(BOOK_FORMATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          )}
          <span className="muted small" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>{items.length} içerik</span>
        </div>
      </>}
      {contents && <Duplicates contents={contents} />}
      {managing && <ManageCollections onClose={() => setManaging(false)} />}

      {contents === undefined ? null : none ? (
        <div className="card empty-state"><h2>Arşivin boş</h2><p>Kitap, film ve dizilerini ekledikçe kapaklarıyla burada dizilir.</p>
          <button className="btn primary" onClick={() => add()}><Icon name="search" size={18} />Ara ve ekle</button></div>
      ) : items.length === 0 ? (
        <div className="empty-state"><h2>Sonuç yok</h2><p>Bu arama ve süzgeçle eşleşen içerik bulunamadı.</p>
          {q.trim() && <button className="btn primary" style={{ marginBottom: 10 }} onClick={() => add(type === 'book' || type === 'film' || type === 'series' ? type : undefined, q.trim())}><Icon name="search" size={18} />“{q.trim()}” ara ve ekle</button>}
          <button className="btn" onClick={clear}>Süzgeçleri temizle</button></div>
      ) : (
        <div className="wall">
          {items.map((c) => {
            const a = airInfo.get(c.id);
            return <Tile key={c.id} c={c} to={`/arsiv/${c.id}`} progress={c.status === 'in_progress' ? c.progress : undefined}
              note={status === 'soon' && a?.soon ? `${shortDate(a.soon.date)} · ${a.soon.episode}. bölüm` : a?.newEp ? <span style={{ color: 'var(--primary)', fontWeight: 600 }}>Yeni bölüm</span> : c.rating ? `★ ${c.rating} · ${statusLabel(c)}` : statusLabel(c)} />;
          })}
        </div>
      )}
    </>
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
