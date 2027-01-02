import { useState, type FormEvent } from 'react';
import { addSeason, createContent, fillWatched, saveEdition, updateContent } from '../db/content';
import type { MediaDetails } from '../lib/tmdb';
import { today } from '../lib/text';
import MediaLookup from './MediaLookup';
import { db } from '../db/db';
import { findSame } from '../db/duplicates';
import { statusLabel, statusOptions } from '../lib/status';
import type { BookHit } from '../lib/books';
import BookLookup from './BookLookup';
import { BOOK_FORMATS, CONTENT_TYPES, type BookFormat, type Content, type ContentType, type Status } from '../db/types';
import { Field, numOrUndef, Sheet } from './ui';

const CREATOR_LABEL: Record<ContentType, string> = {
  book: 'Yazar', film: 'Yönetmen', series: 'Yaratıcı', documentary: 'Yönetmen', article: 'Yazar', podcast: 'Sunucu',
};
const VIDEO: ContentType[] = ['film', 'series', 'documentary'];

export default function ContentForm({
  initial, defaultType, initialTitle, onClose, onSaved,
}: { initial?: Content; defaultType?: ContentType; initialTitle?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const [f, setF] = useState(() => ({
    type: initial?.type ?? defaultType ?? 'book',
    title: initial?.title ?? initialTitle ?? '',
    creator: initial?.creator ?? '',
    year: initial?.year?.toString() ?? '',
    genre: initial?.genre ?? '',
    platform: initial?.platform ?? '',
    cast: initial?.cast ?? '',
    status: initial?.status ?? 'planned',
    progress: initial?.progress?.toString() ?? '0',
    rating: initial?.rating?.toString() ?? '',
    duration: initial?.duration?.toString() ?? '',
    startDate: initial?.startDate ?? '',
    endDate: initial?.endDate ?? '',
    url: initial?.url ?? '',
    notes: initial?.notes ?? '',
    coverUrl: initial?.coverUrl ?? '',
    originalTitle: initial?.originalTitle ?? '',
  }));
  const [media, setMedia] = useState<MediaDetails | null>(null);

  function pickMedia(d: MediaDetails) {
    setF((p) => ({
      ...p,
      type: d.seasons.length && p.type !== 'documentary' ? 'series' : d.isDocumentary ? 'documentary' : p.type,
      title: d.title,
      creator: d.creator ?? p.creator,
      year: d.year?.toString() ?? p.year,
      genre: d.genre ?? p.genre,
      cast: d.cast ?? p.cast,
      duration: d.duration?.toString() ?? p.duration,
      platform: d.providers.slice(0, 2).join(', ') || p.platform,
      coverUrl: d.poster ?? p.coverUrl,
      originalTitle: d.originalTitle ?? '',
    }));
    setMedia(d);
  }

  const [book, setBook] = useState<{ isbn?: string; pages?: number; format: BookFormat } | null>(null);

  function pickBook(h: BookHit) {
    setF((p) => ({
      ...p,
      title: h.title,
      creator: h.authors.join(', ') || p.creator,
      year: h.year?.toString() ?? p.year,
      genre: h.genre ?? p.genre,
      coverUrl: h.cover ?? p.coverUrl,
    }));
    setBook({ isbn: h.isbn, pages: h.pages, format: book?.format ?? 'physical' });
  }
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const t = f.type as ContentType;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.title.trim()) return;
    const data = {
      type: t,
      title: f.title,
      creator: f.creator.trim() || undefined,
      year: numOrUndef(f.year),
      genre: f.genre.trim() || undefined,
      platform: f.platform.trim() || undefined,
      cast: f.cast.trim() || undefined,
      status: f.status as Status,
      progress: numOrUndef(f.progress) ?? 0,
      rating: numOrUndef(f.rating),
      duration: numOrUndef(f.duration),
      startDate: f.startDate || undefined,
      endDate: f.endDate || undefined,
      url: f.url.trim() || undefined,
      notes: f.notes.trim() || undefined,
      coverUrl: f.coverUrl.trim() || undefined,
      originalTitle: f.originalTitle.trim() || undefined,
      ...(media ? { externalIds: { ...initial?.externalIds, tmdb: media.tmdbId }, platformCheckedAt: today() } : {}),
    };
    if (!initial) {
      const same = findSame(await db.contents.toArray(), data);
      if (same && !window.confirm(`“${same.title}” arşivinde zaten var (${statusLabel(same)}). Yine de ikinci kez eklensin mi?`)) return;
    }
    let id = initial?.id;
    if (id) await updateContent(id, data);
    else id = await createContent(data);
    if (media && media.seasons.length && t === 'series') {
      const have = await db.episodes.where('contentId').equals(id).count();
      if (!have) for (const s of media.seasons) await addSeason(id, s.season, s.episodes);
    }
    if (t === 'series' && data.status === 'completed' && initial?.status !== 'completed') await fillWatched(id);
    if (t === 'book' && book && (book.isbn || book.pages)) {
      const existing = await db.editions.where('contentId').equals(id).toArray();
      if (!existing.some((e) => e.format === book.format || (book.isbn && e.isbn === book.isbn)))
        await saveEdition({ contentId: id, format: book.format, isbn: book.isbn, pagesTotal: book.pages, pagesRead: 0 });
    }
    onSaved?.(id);
    onClose();
  }

  return (
    <Sheet title={initial ? 'Düzenle' : 'Yeni içerik'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {initial && (t === 'book' || VIDEO.includes(t)) && (
          <details className="field wide">
            <summary className="small">Bilgileri internetten doldur</summary>
            {t === 'book' && <BookLookup onPick={pickBook} />}
            {VIDEO.includes(t) && <MediaLookup kind={t === 'film' ? 'movie' : t === 'series' ? 'tv' : undefined} onPick={pickMedia} onManual={(title) => setF((p) => ({ ...p, title }))} />}
          </details>
        )}
        {media && (
          <p className="field wide small" style={{ margin: 0 }}>
            {media.seasons.length > 0 && t === 'series' && `${media.seasons.length} sezon, ${media.seasons.reduce((a, s) => a + s.episodes, 0)} bölüm eklenecek. `}
            {media.providers.length ? `Türkiye'de: ${media.providers.join(', ')}.` : 'Türkiye için yayın platformu bilgisi yok.'}
          </p>
        )}
        {t === 'book' && book && (
          <div className="field wide row small" style={{ alignItems: 'center' }}>
            {f.coverUrl && <img className="thumb" src={f.coverUrl} alt="" />}
            <span style={{ flex: 1 }}>
              {[book.isbn && `ISBN ${book.isbn}`, book.pages && `${book.pages} sayfa`].filter(Boolean).join(' · ') || 'Bilgiler dolduruldu'}
              {' '}bir kopya olarak eklenecek:
            </span>
            <select style={{ width: 'auto' }} value={book.format} onChange={(e) => setBook({ ...book, format: e.target.value as BookFormat })} aria-label="Kopya formatı">
              {Object.entries(BOOK_FORMATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        )}
        <Field label="Tür">
          <select value={f.type} onChange={set('type')}>
            {Object.entries(CONTENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Durum">
          <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Status, endDate: e.target.value === 'completed' && !f.endDate ? today() : f.endDate })}>
            {Object.entries(statusOptions(t)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label={VIDEO.includes(t) ? "Türkçe adı / başlık" : "Başlık"} wide>
          <input value={f.title} onChange={set('title')} required autoFocus={!initial && !initialTitle} placeholder="Örn. Kürk Mantolu Madonna" />
        </Field>
        {VIDEO.includes(t) && <Field label="Özgün adı (yabancı yapımlarda)" wide><input value={f.originalTitle} onChange={set('originalTitle')} /></Field>}
        <Field label={CREATOR_LABEL[t]}><input value={f.creator} onChange={set('creator')} /></Field>
        <Field label="Yıl"><input inputMode="numeric" value={f.year} onChange={set('year')} /></Field>
        <Field label="Tür / Kategori"><input value={f.genre} onChange={set('genre')} placeholder="Roman, dram…" /></Field>
        {VIDEO.includes(t) || t === 'podcast' ? (
          <Field label="Platform"><input value={f.platform} onChange={set('platform')} placeholder="Netflix, Spotify…" list="platforms" /></Field>
        ) : <span />}
        {VIDEO.includes(t) && (
          <Field label="Oyuncular" wide><input value={f.cast} onChange={set('cast')} /></Field>
        )}
        <Field label="İlerleme (%)">
          <input type="number" min={0} max={100} value={f.status === 'completed' ? '100' : f.progress}
            disabled={f.status === 'completed' || t === 'series'} onChange={set('progress')} />
        </Field>
        <Field label="Puan (1–10)">
          <select value={f.rating} onChange={set('rating')}>
            <option value="">Puansız</option>
            {Array.from({ length: 10 }, (_, i) => 10 - i).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
        {t !== 'book' && t !== 'article' && (
          <Field label="Süre (dakika)"><input inputMode="numeric" value={f.duration} onChange={set('duration')} /></Field>
        )}
        <Field label="Bağlantı"><input type="url" value={f.url} onChange={set('url')} placeholder="https://" /></Field>
        <Field label="Başlangıç"><input type="date" value={f.startDate} onChange={set('startDate')} /></Field>
        <Field label={t === 'film' ? 'İzleme tarihi' : 'Bitiş'}><input type="date" value={f.endDate} onChange={set('endDate')} /></Field>
        <Field label="Kapak görseli (bağlantı)" wide><input type="url" value={f.coverUrl} onChange={set('coverUrl')} placeholder="https://" /></Field>
        <Field label="Notlar" wide><textarea value={f.notes} onChange={set('notes')} /></Field>
        <datalist id="platforms">
          {['Netflix', 'HBO Max', 'Disney+', 'Apple TV+', 'TOD', 'YouTube', 'PuhuTV', 'Amazon Prime', 'Spotify', 'Sinema', 'TV']
            .map((p) => <option key={p} value={p} />)}
        </datalist>
        <div className="field wide row">
          <button className="btn primary" type="submit">Kaydet</button>
          <button className="btn" type="button" onClick={onClose}>Vazgeç</button>
        </div>
      </form>
    </Sheet>
  );
}
