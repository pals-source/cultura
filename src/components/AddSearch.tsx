import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../db/db';
import { createFromBook, createFromMedia } from '../db/quickAdd';
import { CONTENT_TYPES, STATUSES, type ContentType } from '../db/types';
import { cleanIsbn, searchBooks, type BookHit } from '../lib/books';
import { matches } from '../lib/text';
import { getMediaDetails, getTmdbKey, searchMedia, type MediaHit } from '../lib/tmdb';
import ContentForm from './ContentForm';
import Scanner from './Scanner';
import Title from './Title';

type Filter = '' | 'book' | 'film' | 'series';
const FILTERS: Record<Exclude<Filter, ''>, string> = { book: 'Kitap', film: 'Film', series: 'Dizi' };

interface Result { key: string; type: ContentType; title: string; local?: string; sub: string; img?: string; book?: BookHit; media?: MediaHit }

/** Tam ekran ekleme: arama çubuğu doğrudan açılır, yazdıkça kitap + film + dizi sonuçları gelir. */
export default function AddSearch({ initialType, onClose }: { initialType?: ContentType; onClose: () => void }) {
  const nav = useNavigate();
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>(initialType === 'book' || initialType === 'film' || initialType === 'series' ? initialType : '');
  const [results, setResults] = useState<Result[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [hasTmdb, setHasTmdb] = useState(true);
  const [manual, setManual] = useState<{ type: ContentType; title: string } | null>(
    initialType && !['book', 'film', 'series'].includes(initialType) ? { type: initialType, title: '' } : null,
  );
  const [scan, setScan] = useState(false);
  const local = useLiveQuery(() => db.contents.toArray(), []) ?? [];

  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); input.current?.focus(); getTmdbKey().then((k) => setHasTmdb(!!k)); }, []);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) { setResults(null); setErrors([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setBusy(true);
      const wantBooks = filter === '' || filter === 'book';
      const wantMedia = (filter === '' || filter === 'film' || filter === 'series') && hasTmdb && !cleanIsbn(query);
      const [b, m] = await Promise.allSettled([
        wantBooks ? searchBooks(query, ctrl.signal) : Promise.resolve([]),
        wantMedia ? searchMedia(query, filter === 'film' ? 'movie' : filter === 'series' ? 'tv' : undefined) : Promise.resolve([]),
      ]);
      if (ctrl.signal.aborted) return;
      const errs: string[] = [];
      if (b.status === 'rejected') errs.push(`Kitap araması: ${(b.reason as Error).message}`);
      if (m.status === 'rejected') errs.push(`Film/dizi araması: ${(m.reason as Error).message}`);
      const media: Result[] = (m.status === 'fulfilled' ? m.value : []).map((h) => ({
        key: `m${h.kind}${h.tmdbId}`, type: h.kind === 'tv' ? 'series' : 'film', title: h.originalTitle ?? h.title,
        local: h.originalTitle ? h.title : undefined,
        sub: [h.kind === 'tv' ? 'Dizi' : 'Film', h.year].filter(Boolean).join(' · '), img: h.poster, media: h,
      }));
      const books: Result[] = (b.status === 'fulfilled' ? b.value : []).map((h, i) => ({
        key: `b${h.isbn ?? i}${h.title}`, type: 'book', title: h.title,
        sub: ['Kitap', h.authors.join(', '), h.year, h.pages && `${h.pages} s.`].filter(Boolean).join(' · '), img: h.cover, book: h,
      }));
      // Karışık listede film/dizi ve kitapları sırayla harmanla
      const mixed: Result[] = [];
      for (let i = 0; i < Math.max(media.length, books.length); i++) {
        if (media[i]) mixed.push(media[i]);
        if (books[i]) mixed.push(books[i]);
      }
      setResults(filter === '' ? mixed : [...media, ...books]);
      setErrors(errs);
      setBusy(false);
    }, 350);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, filter, hasTmdb]);

  async function add(r: Result) {
    setAdding(r.key);
    try {
      let id: string;
      if (r.book) id = await createFromBook(r.book);
      else {
        const d = await getMediaDetails(r.media!.kind, r.media!.tmdbId);
        id = await createFromMedia(d, r.media!.kind === 'tv' ? 'series' : d.isDocumentary ? 'documentary' : 'film');
      }
      onClose();
      nav(`/arsiv/${id}`);
    } catch (e) {
      setErrors([(e as Error).message]);
      setAdding(null);
    }
  }

  const inArchive = q.trim().length >= 2 ? local.filter((c) => matches(q, c.title, c.originalTitle, c.creator)).slice(0, 3) : [];

  return (
    <dialog ref={ref} className="sheet add" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="add-head">
        <div className="add-bar">
          <span aria-hidden>⌕</span>
          <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search"
            placeholder="Kitap, film ya da dizi ara…" aria-label="Eklemek için ara" autoFocus autoComplete="off" />
          {busy && <span className="spin" aria-label="Aranıyor" />}
        </div>
        <button className="btn ghost" onClick={onClose}>Vazgeç</button>
      </div>
      <div className="add-body">
        <div className="chips">
          <button className={'chip' + (filter === '' ? ' on' : '')} onClick={() => setFilter('')}>Tümü</button>
          {(Object.keys(FILTERS) as Exclude<Filter, ''>[]).map((k) => (
            <button key={k} className={'chip' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>{FILTERS[k]}</button>
          ))}
          <button className="chip" onClick={() => setScan(true)}>▥ Barkod</button>
          <button className="chip" onClick={() => setManual({ type: 'documentary', title: q.trim() })}>Belgesel</button>
          <button className="chip" onClick={() => setManual({ type: 'article', title: q.trim() })}>Makale</button>
          <button className="chip" onClick={() => setManual({ type: 'podcast', title: q.trim() })}>Podcast</button>
        </div>

        {!hasTmdb && filter !== 'book' && (
          <p className="small muted">Film ve dizi araması için <Link to="/ayarlar" onClick={onClose}>Ayarlar</Link>'dan TMDB anahtarını gir.</p>
        )}

        {inArchive.length > 0 && (
          <div className="add-section">
            <div className="small muted">Arşivinde</div>
            {inArchive.map((c) => (
              <Link key={c.id} to={`/arsiv/${c.id}`} onClick={onClose} className="hit" style={{ textDecoration: 'none' }}>
                {c.coverUrl ? <img src={c.coverUrl} alt="" /> : <span className="cover-ph" />}
                <span><b><Title c={c} className="" /></b><span className="small muted" style={{ display: 'block' }}>{CONTENT_TYPES[c.type]} · {STATUSES[c.status]}</span></span>
              </Link>
            ))}
          </div>
        )}

        {errors.map((e) => <p key={e} className="small" style={{ color: 'var(--danger)' }}>{e}</p>)}

        {results && (
          <div className="add-section">
            {results.length === 0 && !busy && <p className="muted">Sonuç bulunamadı.</p>}
            {results.map((r) => (
              <button key={r.key} className="hit" onClick={() => add(r)} disabled={!!adding}>
                {r.img ? <img src={r.img} alt="" loading="lazy" /> : <span className="cover-ph" />}
                <span style={{ flex: 1 }}>
                  <b>{r.title}</b>
                  {r.local && <span className="subtitle">{r.local}</span>}
                  <span className="small muted" style={{ display: 'block' }}>{r.sub}</span>
                </span>
                <span className="add-plus" aria-hidden>{adding === r.key ? '…' : '+'}</span>
              </button>
            ))}
          </div>
        )}

        {q.trim() && (
          <button className="btn" style={{ width: '100%', marginTop: 10 }}
            onClick={() => setManual({ type: filter || 'book', title: q.trim() })}>
            “{q.trim()}” adıyla elle ekle
          </button>
        )}
        {!q.trim() && <p className="small muted">Başlık, yazar ya da ISBN yaz. Sonuca dokununca arşivine eklenir; durumunu sonra seçersin.</p>}
      </div>

      {scan && <Scanner onClose={() => setScan(false)} onResult={(isbn) => { setScan(false); setFilter('book'); setQ(isbn); }} />}
      {manual && (
        <ContentForm defaultType={manual.type} initialTitle={manual.title}
          onClose={() => { setManual(null); if (initialType && !['book', 'film', 'series'].includes(initialType)) onClose(); }}
          onSaved={(id) => { onClose(); nav(`/arsiv/${id}`); }} />
      )}
    </dialog>
  );
}
