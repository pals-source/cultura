import { useLiveQuery } from 'dexie-react-hooks';
import Title from '../components/Title';
import { statusOptions } from '../lib/status';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AskSection from '../components/AskSection';
import { CollectionPicker } from '../components/Collections';
import ContentForm from '../components/ContentForm';
import { Chips, confirmDelete, Field, numOrUndef, Progress } from '../components/ui';
import {
  addQuote, addSeason, deleteContent, deleteEdition, deleteSeason, epLabel, nextEpisode, saveEdition,
  setStatus, sortEpisodes, spoilerBoundary, unwatchEpisode, updateContent, watchEpisode, watchSeason,
} from '../db/content';
import { db } from '../db/db';
import { BOOK_FORMATS, CONTENT_TYPES, STATUSES, type BookFormat, type Content, type Status } from '../db/types';
import { formatDate } from '../lib/text';

export default function ContentDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const c = useLiveQuery(() => db.contents.get(id), [id]);
  const [editing, setEditing] = useState(false);

  if (c === undefined) return <p className="muted">Yükleniyor…</p>;
  if (c === null) return <p>İçerik bulunamadı. <Link to="/arsiv">Arşive dön</Link></p>;

  async function remove() {
    if (!confirmDelete(`“${c!.title}”`)) return;
    await deleteContent(c!.id);
    nav('/arsiv');
  }

  return (
    <section className="stack">
      <Link to="/arsiv" className="back">‹ Arşiv</Link>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end' }}>
        {c.coverUrl && <img className="cover" src={c.coverUrl} alt="" />}
        <div>
        <div className="row small"><span className="badge">{CONTENT_TYPES[c.type]}</span>
          {c.rating ? <span className="badge gold">★ {c.rating}/10</span> : <span className="badge">Puansız</span>}</div>
        <Title c={c} as="h1" className="" />
        {c.creator && <p className="muted" style={{ margin: 0 }}>{c.creator}{c.year ? ` · ${c.year}` : ''}</p>}
        </div>
      </div>

      <div className="card">
        <Chips value={c.status} options={statusOptions(c.type)} onChange={(s) => s && setStatus(c.id, s as Status)} />
        {c.type !== 'series' && c.type !== 'book' && <ProgressEditor c={c} />}
        {(c.type === 'series' || c.type === 'book') && (
          <><Progress value={c.progress} /><p className="small muted" style={{ margin: '6px 0 0' }}>%{c.progress}</p></>
        )}
      </div>

      {c.type === 'book' && <BookSection c={c} />}
      {c.type === 'series' && <SeriesSection c={c} />}
      <AskSection c={c} />
      <CollectionPicker contentId={c.id} />

      <div className="card">
        <dl className="meta">
          {c.genre && <><dt>Tür</dt><dd>{c.genre}</dd></>}
          {c.platform && <><dt>Platform</dt><dd>{c.platform}{c.platformCheckedAt && <span className="muted small"> · {formatDate(c.platformCheckedAt)} itibarıyla</span>}</dd></>}
          {c.cast && <><dt>Oyuncular</dt><dd>{c.cast}</dd></>}
          {c.duration && <><dt>Süre</dt><dd>{c.duration} dk</dd></>}
          {c.startDate && <><dt>Başlangıç</dt><dd>{formatDate(c.startDate)}</dd></>}
          {c.endDate && <><dt>{c.type === 'film' ? 'İzleme' : 'Bitiş'}</dt><dd>{formatDate(c.endDate)}</dd></>}
          {c.url && <><dt>Bağlantı</dt><dd><a href={c.url} target="_blank" rel="noreferrer">Aç ↗</a></dd></>}
          <dt>Eklendi</dt><dd>{formatDate(c.createdAt)}</dd>
        </dl>
        {c.notes && <p style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>{c.notes}</p>}
      </div>

      <div className="row">
        <button className="btn" onClick={() => setEditing(true)}>Düzenle</button>
        <button className="btn danger" onClick={remove}>Sil</button>
      </div>
      {editing && <ContentForm initial={c} onClose={() => setEditing(false)} />}
    </section>
  );
}

function ProgressEditor({ c }: { c: Content }) {
  return (
    <div style={{ marginTop: 10 }}>
      <div className="spread small"><span>İlerleme</span><b>%{c.progress}</b></div>
      <input type="range" min={0} max={100} step={5} value={c.progress} aria-label="İlerleme"
        disabled={c.status === 'completed'}
        onChange={(e) => updateContent(c.id, { progress: Number(e.target.value) })}
        style={{ padding: 0, minHeight: 32, border: 0, background: 'transparent' }} />
    </div>
  );
}

/* ---------------- Kitap ---------------- */

function BookSection({ c }: { c: Content }) {
  const editions = useLiveQuery(() => db.editions.where('contentId').equals(c.id).toArray(), [c.id]) ?? [];
  const quotes = useLiveQuery(() => db.quotes.where('contentId').equals(c.id).reverse().sortBy('createdAt'), [c.id]) ?? [];
  const [adding, setAdding] = useState(false);
  const [quote, setQuote] = useState({ text: '', location: '' });

  return (
    <>
      <div className="card">
        <div className="spread"><h2 style={{ margin: 0 }}>Kopyalar</h2>
          <button className="btn" onClick={() => setAdding(!adding)}>{adding ? 'Kapat' : '+ Kopya'}</button></div>
        {editions.length === 0 && !adding && <p className="muted small">Fiziksel, Kindle ya da dijital kopya ekleyerek sayfa takibi yap.</p>}
        {editions.map((e) => <EditionRow key={e.id} e={e} />)}
        {adding && <EditionForm contentId={c.id} onDone={() => setAdding(false)} />}
      </div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Alıntılar</h2>
        <form className="stack" onSubmit={async (ev: FormEvent) => {
          ev.preventDefault();
          if (!quote.text.trim()) return;
          await addQuote(c.id, quote.text, quote.location.trim() || undefined);
          setQuote({ text: '', location: '' });
        }}>
          <textarea placeholder="Alıntı" value={quote.text} onChange={(e) => setQuote({ ...quote, text: e.target.value })} />
          <div className="row">
            <input style={{ flex: 1, width: 'auto' }} placeholder="Sayfa / konum" value={quote.location}
              onChange={(e) => setQuote({ ...quote, location: e.target.value })} />
            <button className="btn primary">Ekle</button>
          </div>
        </form>
        {quotes.map((q) => (
          <blockquote key={q.id} className="quote">
            <div style={{ whiteSpace: 'pre-wrap' }}>{q.text}</div>
            <div className="spread small muted"><span>{q.location}</span>
              <button className="btn ghost small" onClick={() => confirmDelete('Alıntı') && db.quotes.delete(q.id)}>Sil</button></div>
          </blockquote>
        ))}
      </div>
    </>
  );
}

function EditionRow({ e }: { e: import('../db/types').BookEdition }) {
  const [pages, setPages] = useState(e.pagesRead?.toString() ?? '');
  const pct = e.pagesTotal ? Math.round(((e.pagesRead ?? 0) / e.pagesTotal) * 100) : undefined;
  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginTop: 10 }}>
      <div className="spread">
        <b>{BOOK_FORMATS[e.format]}</b>
        <button className="btn ghost small danger" onClick={() => confirmDelete('Kopya') && deleteEdition(e.id)}>Sil</button>
      </div>
      <div className="small muted">
        {[e.isbn && `ISBN ${e.isbn}`, e.shelf && `Raf: ${e.shelf}`].filter(Boolean).join(' · ')}
      </div>
      {e.pagesTotal ? (
        <form className="row" style={{ marginTop: 6 }}
          onSubmit={(ev) => { ev.preventDefault(); saveEdition({ ...e, pagesRead: Math.min(numOrUndef(pages) ?? 0, e.pagesTotal!) }); }}>
          <input style={{ width: 90 }} inputMode="numeric" value={pages} onChange={(ev) => setPages(ev.target.value)} aria-label="Okunan sayfa" />
          <span className="muted">/ {e.pagesTotal} sayfa {pct !== undefined && `(%${pct})`}</span>
          <button className="btn">Güncelle</button>
        </form>
      ) : null}
    </div>
  );
}

function EditionForm({ contentId, onDone }: { contentId: string; onDone: () => void }) {
  const [f, setF] = useState({ format: 'physical' as BookFormat, isbn: '', shelf: '', pagesTotal: '', pagesRead: '' });
  return (
    <form className="form" style={{ marginTop: 10 }} onSubmit={async (e) => {
      e.preventDefault();
      await saveEdition({
        contentId, format: f.format, isbn: f.isbn.trim() || undefined, shelf: f.shelf.trim() || undefined,
        pagesTotal: numOrUndef(f.pagesTotal), pagesRead: numOrUndef(f.pagesRead),
      });
      onDone();
    }}>
      <Field label="Format">
        <select value={f.format} onChange={(e) => setF({ ...f, format: e.target.value as BookFormat })}>
          {Object.entries(BOOK_FORMATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      <Field label="ISBN"><input value={f.isbn} onChange={(e) => setF({ ...f, isbn: e.target.value })} /></Field>
      <Field label="Toplam sayfa"><input inputMode="numeric" value={f.pagesTotal} onChange={(e) => setF({ ...f, pagesTotal: e.target.value })} /></Field>
      <Field label="Okunan sayfa"><input inputMode="numeric" value={f.pagesRead} onChange={(e) => setF({ ...f, pagesRead: e.target.value })} /></Field>
      <Field label="Raf / konum" wide><input value={f.shelf} onChange={(e) => setF({ ...f, shelf: e.target.value })} /></Field>
      <div className="field wide"><button className="btn primary">Kopyayı kaydet</button></div>
    </form>
  );
}

/* ---------------- Dizi ---------------- */

function SeriesSection({ c }: { c: Content }) {
  const eps = useLiveQuery(() => db.episodes.where('contentId').equals(c.id).toArray(), [c.id]) ?? [];
  const events = useLiveQuery(() => db.watchEvents.where('contentId').equals(c.id).toArray(), [c.id]) ?? [];
  const [rewatch, setRewatch] = useState(false);
  const [season, setSeason] = useState({ n: '', count: '' });

  const counts = new Map<string, number>();
  for (const w of events) counts.set(w.episodeId, (counts.get(w.episodeId) ?? 0) + 1);
  const watched = new Set(counts.keys());
  const sorted = sortEpisodes(eps);
  const seasons = [...new Set(sorted.map((e) => e.season))];
  const boundary = spoilerBoundary(eps, watched);
  const next = nextEpisode(eps, watched);
  const lastEvent = [...events].sort((a, b) => b.date.localeCompare(a.date))[0];
  const lastEp = lastEvent && eps.find((e) => e.id === lastEvent.episodeId);

  async function tap(epId: string) {
    if (!watched.has(epId) || rewatch) return watchEpisode(c.id, epId, c.duration);
    const n = counts.get(epId) ?? 0;
    if (window.confirm(n > 1 ? `Bu bölümün ${n} izleme kaydı silinsin mi?` : 'İzlenmedi olarak işaretlensin mi?'))
      await unwatchEpisode(c.id, epId);
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Bölümler</h2>
      {eps.length > 0 && (
        <div className="small" style={{ marginBottom: 10 }}>
          {lastEp && <div>Son izlenen: <b>{epLabel(lastEp)}</b> <span className="muted">({formatDate(lastEvent.date)})</span></div>}
          {next ? (
            <div className="row" style={{ marginTop: 6 }}>
              <span>Sıradaki: <b>{epLabel(next)}</b></span>
              <button className="btn primary" onClick={() => watchEpisode(c.id, next.id, c.duration)}>İzledim ✓</button>
            </div>
          ) : <div>Tüm bölümler izlendi.</div>}
          {c.airing?.next && (
            <div style={{ marginTop: 6 }}>
              Yakında: <b>{epLabel({ season: c.airing.next.season, number: c.airing.next.episode })}</b> · {formatDate(c.airing.next.date)}
            </div>
          )}
          {c.airing?.status && !c.airing.next && (
            <div className="muted" style={{ marginTop: 6 }}>
              {c.airing.status === 'Ended' ? 'Dizi sona erdi.' : c.airing.status === 'Canceled' ? 'Dizi iptal edildi.' : 'Yeni bölüm tarihi henüz açıklanmadı.'}
            </div>
          )}
          <div className="muted" style={{ marginTop: 6 }}>
            Spoiler sınırı: {boundary ? `${epLabel(boundary)} dahil` : 'henüz izlenen bölüm yok'}
          </div>
        </div>
      )}
      {seasons.map((s) => (
        <div key={s} style={{ marginBottom: 14 }}>
          <div className="spread" style={{ marginBottom: 6 }}>
            <b>{s}. Sezon</b>
            <span className="row">
              <button className="btn ghost small" onClick={() => watchSeason(c.id, s)}>Tümünü izledim</button>
              <button className="btn ghost small danger" onClick={() => confirmDelete(`${s}. sezon ve izleme kayıtları`) && deleteSeason(c.id, s)}>Sil</button>
            </span>
          </div>
          <div className="episodes">
            {sorted.filter((e) => e.season === s).map((e) => (
              <button key={e.id} className={'ep' + (watched.has(e.id) ? ' on' : '')} onClick={() => tap(e.id)}
                aria-pressed={watched.has(e.id)} aria-label={`${epLabel(e)}${watched.has(e.id) ? ', izlendi' : ''}`}>
                {e.number}
                {(counts.get(e.id) ?? 0) > 1 && <span className="rw">×{counts.get(e.id)}</span>}
              </button>
            ))}
          </div>
        </div>
      ))}
      {eps.length > 0 && (
        <label className="row small" style={{ marginBottom: 12, flexWrap: "nowrap", alignItems: "flex-start" }}>
          <input type="checkbox" checked={rewatch} onChange={(e) => setRewatch(e.target.checked)} style={{ width: 20, minHeight: 20 }} />
          Tekrar izleme modu (dokunduğun bölüme yeni izleme kaydı ekler)
        </label>
      )}
      <form className="row" onSubmit={async (e) => {
        e.preventDefault();
        const n = numOrUndef(season.n) ?? (seasons.length ? Math.max(...seasons) + 1 : 1);
        const count = numOrUndef(season.count);
        if (!count || count < 1 || count > 200) return;
        await addSeason(c.id, n, count);
        setSeason({ n: '', count: '' });
      }}>
        <input style={{ width: 90 }} inputMode="numeric" placeholder={`Sezon ${seasons.length ? Math.max(...seasons) + 1 : 1}`}
          value={season.n} onChange={(e) => setSeason({ ...season, n: e.target.value })} aria-label="Sezon numarası" />
        <input style={{ width: 110 }} inputMode="numeric" placeholder="Bölüm sayısı" value={season.count}
          onChange={(e) => setSeason({ ...season, count: e.target.value })} aria-label="Bölüm sayısı" />
        <button className="btn">+ Sezon ekle</button>
      </form>
    </div>
  );
}
