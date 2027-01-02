import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AskSection from '../components/AskSection';
import { CollectionPicker } from '../components/Collections';
import ContentForm from '../components/ContentForm';
import Icon from '../components/Icon';
import { ImdbLine } from '../components/Imdb';
import { findOwned, fromHit, SuggestionSheet } from '../components/Suggest';
import Platforms from '../components/Platforms';
import { confirmDelete, Field, More, numOrUndef, Poster, Progress, Section, Sheet, Tile, TopBar, useStuck } from '../components/ui';
import {
  addQuote, addSeason, deleteContent, deleteEdition, deleteSeason, epLabel, isAired, nextEpisode, saveEdition,
  setStatus, sortEpisodes, spoilerBoundary, unwatchEpisode, updateContent, watchEpisode, watchSeason,
} from '../db/content';
import { db } from '../db/db';
import { BOOK_FORMATS, CONTENT_TYPES, type BookFormat, type Content, type Status } from '../db/types';
import { localDate } from '../lib/discover';
import { getExtras, getSeasonInfo, type Extras } from '../lib/extras';
import { statusOptions } from '../lib/status';
import { formatMinutes } from '../lib/talks';
import { displayTitle, formatDate } from '../lib/text';
import type { EpisodeInfo, MediaHit } from '../lib/tmdb';

export default function ContentDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const c = useLiveQuery(async () => (await db.contents.get(id)) ?? null, [id]);
  const [editing, setEditing] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [extras, setExtras] = useState<Extras | null>(null);
  const [open, setOpen] = useState<MediaHit | null>(null);
  const all = useLiveQuery(() => db.contents.toArray(), []);
  const [h1, stuck] = useStuck();
  const menu = useRef<HTMLDetailsElement>(null);

  const tmdbId = c?.externalIds?.tmdb;
  useEffect(() => {
    let live = true;
    setExtras(null);
    if (c) getExtras(c).then((e) => { if (live) setExtras(e); }).catch(() => {});
    return () => { live = false; };
  }, [c?.id, tmdbId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const off = (e: MouseEvent) => { if (menu.current?.open && !menu.current.contains(e.target as Node)) menu.current.open = false; };
    document.addEventListener('click', off);
    return () => document.removeEventListener('click', off);
  }, []);

  if (c === undefined) return null;
  if (c === null) return <div className="empty-state" style={{ paddingTop: 120 }}><h2>İçerik bulunamadı</h2><Link className="btn" to="/arsiv">Arşive dön</Link></div>;

  async function remove() {
    if (!confirmDelete(`“${c!.title}”`)) return;
    await deleteContent(c!.id);
    nav('/arsiv');
  }
  const t = displayTitle(c);
  const similar = (extras?.similar ?? []).filter((h) => !findOwned(all, fromHit(h)));
  const facts = [CONTENT_TYPES[c.type], c.year, c.genre?.split(',')[0], c.duration && c.type !== 'series' ? `${c.duration} dk` : ''].filter(Boolean).join(' · ');

  return (
    <>
      <TopBar title={t.main} stuck={stuck} back={{ to: '/arsiv', label: 'Geri' }} actions={
          <details className="menu" ref={menu}>
            <summary className="icon-btn" aria-label="Diğer işlemler"><Icon name="more" /></summary>
            <div className="menu-pop" onClick={() => { if (menu.current) menu.current.open = false; }}>
              <button onClick={() => setEditing(true)}>Düzenle<Icon name="pencil" size={18} /></button>
              <button onClick={() => setCollecting(true)}>Koleksiyona ekle<Icon name="library" size={18} /></button>
              <button style={{ color: 'var(--danger)' }} onClick={remove}>Sil<Icon name="trash" size={18} /></button>
            </div>
          </details>
      } />

      <div className="hero">
        <div className="hero-bg" aria-hidden>{extras?.backdrop ? <img src={extras.backdrop} alt="" /> : c.coverUrl ? <img className="soft" src={c.coverUrl} alt="" /> : null}</div>
        <Poster src={c.coverUrl} title={t.main} type={c.type} />
        <div>
          <h1 ref={h1}>{t.main}{t.sub && <span className="subtitle">{t.sub}</span>}</h1>
          {c.creator && <p className="hero-meta" style={{ color: 'var(--text)' }}>{c.creator}</p>}
          <p className="hero-meta">{facts}</p>
          <ImdbLine tmdbId={tmdbId} />
          {!reads(c) && <Platforms tmdbId={tmdbId} saved={c.platform} />}
          <div className="hero-act">
            <PrimaryAction c={c} />
            <div className="quick">
              <label className="q">{statusOptions(c.type)[c.status]}<small>Durum</small>
                <select value={c.status} aria-label="Durum" onChange={(e) => setStatus(c.id, e.target.value as Status)}>
                  {Object.entries(statusOptions(c.type)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select></label>
              <label className="q">{c.rating ? `★ ${c.rating}` : '☆'}<small>{c.rating ? 'Puanın' : 'Puan ver'}</small>
                <select value={c.rating ?? ''} aria-label="Puan" onChange={(e) => updateContent(c.id, { rating: numOrUndef(e.target.value) })}>
                  <option value="">Puansız</option>
                  {Array.from({ length: 10 }, (_, i) => 10 - i).map((n) => <option key={n} value={n}>{n}</option>)}
                </select></label>
              {c.status === 'completed' && <label className="q">{c.endDate ? formatDate(c.endDate) : 'Tarih ekle'}<small>{reads(c) ? 'Bitiş' : c.type === 'podcast' ? 'Dinleme' : 'İzleme'}</small>
                <input type="date" value={c.endDate ?? ''} max={localDate()} aria-label="Bitiş tarihi" onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* tarayıcı kendi açar */ } }}
                  onChange={(e) => updateContent(c.id, { endDate: e.target.value || undefined })} /></label>}
            </div>
          </div>
        </div>
      </div>

      <div className="cols">
        <div>
          {extras?.overview && (
            <Section title="Konusu">
              <div className="card"><More text={extras.overview} />
                {extras.source && <p className="source">Kaynak: <a href={extras.source.url} target="_blank" rel="noreferrer">{extras.source.name}</a></p>}</div>
            </Section>
          )}
          <AskSection key={c.id} c={c} />
          {c.type === 'series' && <SeriesSection c={c} />}
          {c.type === 'book' && <BookSection c={c} />}
        </div>
        <div>
          <Section title="Bilgiler">
            <div className="card">
              <dl className="meta">
                {c.genre && <><dt>Tür</dt><dd>{c.genre}</dd></>}
                {c.platform && <><dt>Platform</dt><dd>{c.platform}{c.platformCheckedAt && <span className="muted small" style={{ display: 'block' }}>{formatDate(c.platformCheckedAt)} itibarıyla</span>}</dd></>}
                {c.cast && <><dt>Oyuncular</dt><dd>{c.cast}</dd></>}
                {c.duration && <><dt>Süre</dt><dd>{c.duration} dk</dd></>}
                {c.startDate && <><dt>Başlangıç</dt><dd>{formatDate(c.startDate)}</dd></>}
                {c.endDate && <><dt>{c.type === 'film' ? 'İzleme' : 'Bitiş'}</dt><dd>{formatDate(c.endDate)}</dd></>}
                {c.url && <><dt>Bağlantı</dt><dd><a href={c.url} target="_blank" rel="noreferrer">Aç</a></dd></>}
                <dt>Eklendi</dt><dd>{formatDate(c.createdAt)}</dd>
              </dl>
            </div>
          </Section>
          <Section title="Notların">
            <div className="card">{c.notes ? <More text={c.notes} lines={8} /> : <p className="muted" style={{ margin: 0 }}>Henüz not yok.</p>}
              <button className="link" onClick={() => setEditing(true)}>{c.notes ? 'Notu düzenle' : 'Not yaz'}</button></div>
          </Section>
        </div>
      </div>

      {similar.length > 0 && (
        <Section title="Bunu sevdiysen" sub="TMDB kullanıcılarının önerileri">
          <div className="shelf">{similar.map((h) => <Tile key={h.tmdbId} c={{ title: h.title, originalTitle: h.originalTitle, coverUrl: h.poster, type: h.kind === 'tv' ? 'series' : 'film' }} note={h.year} onClick={() => setOpen(h)} />)}</div>
        </Section>
      )}

      {open && <SuggestionSheet s={fromHit(open)} onClose={() => setOpen(null)} />}
      {collecting && <Sheet title="Koleksiyonlar" onClose={() => setCollecting(false)}><CollectionPicker contentId={c.id} /></Sheet>}
      {editing && <ContentForm initial={c} onClose={() => setEditing(false)} />}
    </>
  );
}

const reads = (c: Content) => c.type === 'book' || c.type === 'article';

/** Sayfanın tek ana düğmesi: bu içerikte sıradaki doğal adım. */
function PrimaryAction({ c }: { c: Content }) {
  const eps = useLiveQuery(() => db.episodes.where('contentId').equals(c.id).toArray(), [c.id]);
  const events = useLiveQuery(() => db.watchEvents.where('contentId').equals(c.id).toArray(), [c.id]);
  const editions = useLiveQuery(() => db.editions.where('contentId').equals(c.id).toArray(), [c.id]);
  const [paging, setPaging] = useState(false);
  if (!eps || !events || !editions) return <div style={{ height: 50 }} />;
  const reading = reads(c);
  const doneLabel = reading ? 'Bitirdim' : c.type === 'podcast' ? 'Dinledim' : 'İzledim';
  const finish = () => setStatus(c.id, 'completed');
  const start = () => updateContent(c.id, { status: 'in_progress', startDate: c.startDate ?? localDate() });

  if (c.type === 'series' && eps.length) {
    const next = nextEpisode(eps, new Set(events.map((w) => w.episodeId)));
    if (!next) return <><p className="muted" style={{ margin: 0 }}>Tüm bölümleri izledin.</p>
      {c.status === 'in_progress' && <button className="btn primary block" onClick={finish}><Icon name="check" size={20} />Diziyi bitirdim</button>}</>;
    if (!isAired(c.airing, next)) return <p className="muted" style={{ margin: 0 }}>Yayınlananların hepsini izledin.{c.airing?.next ? ` Yeni bölüm ${formatDate(c.airing.next.date)} tarihinde.` : ''}</p>;
    return <><button className="btn primary block" onClick={() => watchEpisode(c.id, next.id, c.duration)}><Icon name="check" size={20} />{next.season}. sezon {next.number}. bölümü izledim</button>
      {c.progress > 0 && <Progress value={c.progress} />}</>;
  }
  if (c.status === 'completed') return null;
  const ed = editions.find((e) => e.pagesTotal);
  if (c.status !== 'in_progress') return reading || c.type === 'series' || c.type === 'podcast'
    ? <button className="btn primary block" onClick={start}><Icon name="play" size={18} fill />{reading ? 'Okumaya başladım' : 'Başladım'}</button>
    : <button className="btn primary block" onClick={finish}><Icon name="check" size={20} />İzledim</button>;
  return (
    <>
      {ed ? <button className="btn primary block" onClick={() => setPaging(true)}>{ed.pagesRead ?? 0} / {ed.pagesTotal} sayfa · Güncelle</button>
        : <button className="btn primary block" onClick={finish}><Icon name="check" size={20} />{doneLabel}</button>}
      <Progress value={c.progress} />
      {!ed && c.type !== 'series' && <ProgressEditor c={c} />}
      {paging && ed && <PageSheet e={ed} onFinish={finish} onClose={() => setPaging(false)} />}
    </>
  );
}

function PageSheet({ e, onFinish, onClose }: { e: import('../db/types').BookEdition; onFinish: () => void; onClose: () => void }) {
  const [p, setP] = useState(String(e.pagesRead ?? 0));
  const n = Math.max(0, Math.min(numOrUndef(p) || 0, e.pagesTotal!));
  return (
    <Sheet title="Kaçıncı sayfadasın?" onClose={onClose}>
      <form className="stack" onSubmit={async (ev) => { ev.preventDefault(); await saveEdition({ ...e, pagesRead: n }); onClose(); }}>
        <input inputMode="numeric" value={p} onChange={(ev) => setP(ev.target.value)} onFocus={(ev) => ev.target.select()} autoFocus aria-label="Okunan sayfa"
          style={{ fontSize: '2.5rem', fontWeight: 700, textAlign: 'center', letterSpacing: '-.02em' }} />
        <input type="range" min={0} max={e.pagesTotal} value={n} onChange={(ev) => setP(ev.target.value)} aria-label="Sayfa" style={{ padding: 0, background: 'none' }} />
        <p className="muted" style={{ textAlign: 'center', margin: 0 }}>{e.pagesTotal} sayfanın %{Math.round((n / e.pagesTotal!) * 100)}'i</p>
        <button className="btn primary block">Kaydet</button>
        <button type="button" className="btn block" onClick={async () => { await saveEdition({ ...e, pagesRead: e.pagesTotal }); onFinish(); onClose(); }}>Kitabı bitirdim</button>
      </form>
    </Sheet>
  );
}

function ProgressEditor({ c }: { c: Content }) {
  return <input type="range" min={0} max={100} step={5} value={c.progress} aria-label={`İlerleme, yüzde ${c.progress}`}
    onChange={(e) => updateContent(c.id, { progress: Number(e.target.value) })} style={{ padding: 0, minHeight: 32, background: 'transparent' }} />;
}

/* ---------------- Kitap ---------------- */

function BookSection({ c }: { c: Content }) {
  const editions = useLiveQuery(() => db.editions.where('contentId').equals(c.id).toArray(), [c.id]) ?? [];
  const quotes = useLiveQuery(() => db.quotes.where('contentId').equals(c.id).reverse().sortBy('createdAt'), [c.id]) ?? [];
  const [adding, setAdding] = useState(false);
  const [quote, setQuote] = useState({ text: '', location: '' });

  return (
    <>
      <Section title="Alıntılar">
      <div className="card">
        <form className="stack" onSubmit={async (ev: FormEvent) => {
          ev.preventDefault();
          if (!quote.text.trim()) return;
          await addQuote(c.id, quote.text, quote.location.trim() || undefined);
          setQuote({ text: '', location: '' });
        }}>
          <textarea style={{ minHeight: 72 }} placeholder="Altını çizdiğin cümle" aria-label="Alıntı" value={quote.text} onChange={(e) => setQuote({ ...quote, text: e.target.value })} />
          {quote.text.trim() && <div className="row">
            <input style={{ flex: 1, width: 'auto' }} placeholder="Sayfa" aria-label="Sayfa ya da konum" value={quote.location}
              onChange={(e) => setQuote({ ...quote, location: e.target.value })} />
            <button className="btn primary">Kaydet</button>
          </div>}
        </form>
        {quotes.map((q) => (
          <blockquote key={q.id} className="quote">
            <div style={{ whiteSpace: 'pre-wrap' }}>{q.text}</div>
            <div className="spread small muted"><span>{q.location}</span>
              <button className="btn ghost mini danger" onClick={() => confirmDelete('Alıntı') && db.quotes.delete(q.id)}>Sil</button></div>
          </blockquote>
        ))}
      </div>
      </Section>
      <Section title="Kopyaların">
      <div className="card">
        {editions.length === 0 && !adding && <p className="muted small">Fiziksel, Kindle ya da dijital kopya ekleyerek sayfa takibi yap.</p>}
        {editions.map((e) => <EditionRow key={e.id} e={e} />)}
        {adding && <EditionForm contentId={c.id} onDone={() => setAdding(false)} />}
        <button className="link" onClick={() => setAdding(!adding)}>{adding ? 'Vazgeç' : 'Kopya ekle'}</button>
      </div>
      </Section>
    </>
  );
}

function EditionRow({ e }: { e: import('../db/types').BookEdition }) {
  const [pages, setPages] = useState(e.pagesRead?.toString() ?? '');
  const pct = e.pagesTotal ? Math.round(((e.pagesRead ?? 0) / e.pagesTotal) * 100) : undefined;
  return (
    <div className="edition">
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
  const eps = useLiveQuery(() => db.episodes.where('contentId').equals(c.id).toArray(), [c.id]);
  const events = useLiveQuery(() => db.watchEvents.where('contentId').equals(c.id).toArray(), [c.id]);
  const [rewatch, setRewatch] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [info, setInfo] = useState<{ season: number; map: Map<number, EpisodeInfo> } | null>(null);
  const [full, setFull] = useState(false);
  const [peek, setPeek] = useState<Set<string>>(new Set());
  const [form, setForm] = useState({ n: '', count: '' });

  const counts = new Map<string, number>();
  for (const w of events ?? []) counts.set(w.episodeId, (counts.get(w.episodeId) ?? 0) + 1);
  const watched = new Set(counts.keys());
  const sorted = sortEpisodes(eps ?? []);
  const seasons = [...new Set(sorted.map((e) => e.season))];
  const next = nextEpisode(sorted, watched);
  const boundary = spoilerBoundary(sorted, watched);
  const season = picked !== null && seasons.includes(picked) ? picked : next?.season ?? seasons[seasons.length - 1];

  useEffect(() => {
    if (season === undefined) return;
    let live = true;
    getSeasonInfo(c, season).then((l) => { if (live) setInfo({ season, map: new Map(l.map((e) => [e.number, e])) }); });
    return () => { live = false; };
  }, [c.id, c.externalIds?.tmdb, season]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!eps || !events) return null;
  const list = sorted.filter((e) => e.season === season);
  // Uzun sezonda sıradaki bölümün çevresini göster
  const at = Math.max(0, list.findIndex((e) => e.id === next?.id));
  const from = Math.max(0, Math.min(at - 1, list.length - 6));
  const shown = full || list.length <= 8 ? list : list.slice(from, from + 6);

  async function tap(epId: string) {
    if (!watched.has(epId) || rewatch) return watchEpisode(c.id, epId, c.duration);
    const n = counts.get(epId) ?? 0;
    if (n > 1 && !window.confirm(`Bu bölümün ${n} izleme kaydı silinsin mi?`)) return;
    await unwatchEpisode(c.id, epId);
  }

  return (
    <Section title="Bölümler" sub={boundary ? `${boundary.season}. sezon ${boundary.number}. bölüme kadar izledin` : undefined}>
      {seasons.length > 1 && (
        <select className="pill-select set" style={{ marginBottom: 12 }} value={season} onChange={(e) => { setPicked(Number(e.target.value)); setFull(false); }} aria-label="Sezon">
          {seasons.map((s) => <option key={s} value={s}>{s}. sezon</option>)}
        </select>
      )}
      {list.length > 0 && (
        <div className="group eps">
          {shown.map((e) => {
            const i = info?.season === season ? info.map.get(e.number) : undefined;
            const on = watched.has(e.id);
            const n = counts.get(e.id) ?? 0;
            const canSee = on || peek.has(e.id);
            return (
              <div key={e.id} className={'ep' + (e.id === next?.id ? ' next' : '')}>
                <button className={'ep-check' + (on ? ' on' : '')} aria-pressed={on} aria-label={`${epLabel(e)} izlendi`} onClick={() => tap(e.id)}><i><Icon name="check" size={16} /></i></button>
                <div className="ep-main">
                  <div className="ep-name">{e.number}. {i?.name ?? 'Bölüm'}{n > 1 && <span className="muted small"> ×{n}</span>}</div>
                  {(i?.date || i?.minutes) && <div className="small muted">{[
                    i.date && (isAired(c.airing, e) ? formatDate(i.date) : `${formatDate(i.date)} tarihinde yayınlanacak`),
                    i.minutes && formatMinutes(i.minutes),
                  ].filter(Boolean).join(' · ')}</div>}
                  {i?.overview && (canSee ? <p className="small muted" style={{ margin: '4px 0 0' }}>{i.overview}</p>
                    : <button className="link" style={{ padding: '4px 0', fontSize: '.875rem' }} onClick={() => setPeek(new Set(peek).add(e.id))}>Özeti göster (izlemedin)</button>)}
                </div>
              </div>
            );
          })}
          {shown.length < list.length && <button className="grow" style={{ borderTop: '.5px solid var(--border)', color: 'var(--primary)' }} onClick={() => setFull(true)}>Sezonun {list.length} bölümünü göster</button>}
        </div>
      )}
      <details className="card" style={{ marginTop: 12 }} open={list.length === 0}>
        <summary>Sezon seçenekleri</summary>
        <div className="stack" style={{ marginTop: 14 }}>
          {list.length > 0 && <>
            <label className="row" style={{ flexWrap: 'nowrap' }}><input type="checkbox" checked={rewatch} onChange={(e) => setRewatch(e.target.checked)} />Yeniden izliyorum; dokunduğum bölüme yeni kayıt ekle</label>
            <div className="row">
              <button className="btn" onClick={() => watchSeason(c.id, season)}>{season}. sezonun tümünü izledim</button>
              <button className="btn danger" onClick={() => confirmDelete(`${season}. sezon ve izleme kayıtları`) && deleteSeason(c.id, season)}>Sezonu sil</button>
            </div>
          </>}
          <form className="row" onSubmit={async (e) => {
            e.preventDefault();
            const n = numOrUndef(form.n) ?? (seasons.length ? Math.max(...seasons) + 1 : 1);
            const count = numOrUndef(form.count);
            if (!count || count < 1 || count > 200) return;
            await addSeason(c.id, n, count);
            setForm({ n: '', count: '' });
          }}>
            <input style={{ width: 110 }} inputMode="numeric" placeholder={`${seasons.length ? Math.max(...seasons) + 1 : 1}. sezon`}
              value={form.n} onChange={(e) => setForm({ ...form, n: e.target.value })} aria-label="Sezon numarası" />
            <input style={{ width: 140 }} inputMode="numeric" placeholder="Bölüm sayısı" value={form.count}
              onChange={(e) => setForm({ ...form, count: e.target.value })} aria-label="Bölüm sayısı" />
            <button className="btn">Sezon ekle</button>
          </form>
        </div>
      </details>
    </Section>
  );
}
