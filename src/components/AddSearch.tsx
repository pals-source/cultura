import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../db/db';
import { urlOf } from '../lib/post';
import { createFromBook, createFromMedia } from '../db/quickAdd';
import { CONTENT_TYPES, STATUSES, type ContentType } from '../db/types';
import { cleanIsbn, searchBooks, type BookHit } from '../lib/books';
import { matches } from '../lib/text';
import { getMediaDetails, getTmdbKey, searchMedia, type MediaHit } from '../lib/tmdb';
import ContentForm from './ContentForm';
import FromPost, { PostRow } from './FromPost';
import Icon from './Icon';
import Scanner from './Scanner';
import Title from './Title';
import { Poster, Row } from './ui';

type Filter = '' | 'book' | 'film' | 'series';
const FILTERS: Record<Exclude<Filter, ''>, string> = { book: 'Kitap', film: 'Film', series: 'Dizi' };

interface Result { key: string; type: ContentType; title: string; local?: string; sub: string; img?: string; book?: BookHit; media?: MediaHit }

/** Tam ekran ekleme: arama çubuğu doğrudan açılır, yazdıkça kitap + film + dizi sonuçları gelir. */
export default function AddSearch({ initialType, initialQuery = '', onClose }: { initialType?: ContentType; initialQuery?: string; onClose: () => void }) {
  const nav = useNavigate();
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState(initialQuery);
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
  const [post, setPost] = useState<string | null>(null);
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
    <dialog ref={ref} className="sheet tall" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="sheet-head" style={{ paddingLeft: 16, touchAction: 'auto' }}>
        <label className="searchfield" style={{ flex: 1 }}>
          <Icon name="search" size={19} />
          <input ref={input} type="search" value={q} onChange={(e) => { const v = e.target.value; if (urlOf(v)) { setQ(''); setPost(v.trim()); } else setQ(v); }} enterKeyHint="search"
            placeholder="Kitap, film ya da dizi" aria-label="Eklemek için ara" autoFocus autoComplete="off" />
          {busy && <span className="spin" role="status" aria-label="Aranıyor" />}
        </label>
        <button className="link" onClick={onClose}>Vazgeç</button>
      </div>
      <div className="sheet-body">
        <div className="chips">
          <button className={'chip' + (filter === '' ? ' on' : '')} onClick={() => setFilter('')}>Tümü</button>
          {(Object.keys(FILTERS) as Exclude<Filter, ''>[]).map((k) => (
            <button key={k} className={'chip' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>{FILTERS[k]}</button>
          ))}
        </div>

        {!hasTmdb && filter !== 'book' && (
          <p className="small" style={{ color: 'var(--danger)' }}>Bu cihazda film ve dizi aranamıyor, yalnızca kitaplar çıkar. <Link to="/ayarlar/film-dizi" onClick={onClose}>TMDB anahtarını gir</Link></p>
        )}

        {inArchive.length > 0 && (
          <div className="hits">
            <h3>Arşivinde</h3>
            {inArchive.map((c) => (
              <Link key={c.id} to={`/arsiv/${c.id}`} onClick={onClose} className="hit" style={{ textDecoration: 'none' }}>
                <Poster src={c.coverUrl} title={c.title} />
                <span><b><Title c={c} className="" /></b><span className="small muted" style={{ display: 'block' }}>{CONTENT_TYPES[c.type]} · {STATUSES[c.status]}</span></span>
              </Link>
            ))}
          </div>
        )}

        {errors.map((e) => <p key={e} className="small" style={{ color: 'var(--danger)' }}>{e}</p>)}

        {results && (
          <div className="hits">
            {results.length === 0 && !busy && <p className="muted">Sonuç bulunamadı.</p>}
            {results.map((r) => (
              <button key={r.key} className="hit" onClick={() => add(r)} disabled={!!adding}>
                <Poster src={r.img} title={r.title} />
                <span style={{ flex: 1 }}>
                  <b>{r.title}</b>
                  {r.local && <span className="subtitle">{r.local}</span>}
                  <span className="small muted" style={{ display: 'block' }}>{r.sub}</span>
                </span>
                <span className="add-plus" aria-hidden>{adding === r.key ? <span className="spin" /> : <Icon name="plus" size={18} />}</span>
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
        {!q.trim() && (
          <div className="group">
            <PostRow onClick={() => setPost('')} />
            <Row icon="barcode" tone="gray" title="Barkod tara" sub="Kitabın arkasındaki ISBN" onClick={() => setScan(true)} />
            <Row icon="pencil" tone="blue" title="Belgesel ekle" onClick={() => setManual({ type: 'documentary', title: '' })} />
            <Row icon="text" tone="orange" title="Makale ekle" onClick={() => setManual({ type: 'article', title: '' })} />
            <Row icon="headphones" tone="red" title="Podcast ekle" onClick={() => setManual({ type: 'podcast', title: '' })} />
          </div>
        )}
      </div>

      {post !== null && <FromPost initial={post} onClose={() => setPost(null)} onSaved={onClose} />}
      {scan && <Scanner onClose={() => setScan(false)} onResult={(isbn) => { setScan(false); setFilter('book'); setQ(isbn); }} />}
      {manual && (
        <ContentForm defaultType={manual.type} initialTitle={manual.title}
          onClose={() => { setManual(null); if (initialType && !['book', 'film', 'series'].includes(initialType)) onClose(); }}
          onSaved={(id) => { onClose(); nav(`/arsiv/${id}`); }} />
      )}
    </dialog>
  );
}
