import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import DiscoverCard from '../components/DiscoverCard';
import FromPost, { PostRow } from '../components/FromPost';
import { usePosts, useWorks } from '../components/Works';
import { findOwned, fromHit, SuggestionSheet, useResolved } from '../components/Suggest';
import { IconButton, PageHeader, Poster, Row, Section, Segmented, Tile } from '../components/ui';
import { db } from '../db/db';
import type { Content } from '../db/types';
import { PostCard } from './Suggestions';
import { getExtras } from '../lib/extras';
import { aiReady } from '../lib/server';
import { formatDate } from '../lib/text';
import { getWeekly, type MediaHit } from '../lib/tmdb';
import { getTrends, refreshTrends, type SuggestType, type Suggestion, type TrendGroup, type Trends } from '../lib/trends';

type Filter = 'all' | SuggestType;
type Open = { s: Suggestion; source?: TrendGroup['source'] };

export default function Discover() {
  const [filter, setFilter] = useState<Filter>('all');
  const [trends, setTrends] = useState<Trends | null>(null);
  const [weekly, setWeekly] = useState<MediaHit[]>([]);
  const [open, setOpen] = useState<Open | null>(null);
  const [post, setPost] = useState(false);
  const [ai, setAi] = useState(false);
  const [msg, setMsg] = useState('');
  const contents = useLiveQuery(() => db.contents.toArray(), []);
  const picks = usePicks(contents);

  useEffect(() => {
    let live = true;
    getTrends().then((t) => live && setTrends(t));
    getWeekly().then((w) => live && setWeekly(w));
    aiReady().then(async (ok) => {
      if (!live) return;
      setAi(ok);
      if (ok) { const t = await refreshTrends().catch(() => null); if (live && t) setTrends(t); }
    }).catch(() => {});
    return () => { live = false; };
  }, []);

  async function refresh() {
    setMsg('Liste yenileniyor…');
    try { const t = await refreshTrends(true); if (t) setTrends(t); setMsg(''); } catch (e) { setMsg((e as Error).message); }
  }

  const show = (t: SuggestType) => filter === 'all' || filter === t;
  const week = weekly.filter((h) => show(h.kind === 'tv' ? 'series' : 'film'));

  return (
    <>
      <PageHeader title="Keşfet" actions={ai && <IconButton icon="refresh" label="Sosyal medya listesini yenile" onClick={refresh} />} />
      <Segmented label="Tür" value={filter} onChange={setFilter} options={{ all: 'Tümü', film: 'Film', series: 'Dizi', book: 'Kitap' }} />
      <div className="group">
        <PostRow onClick={() => setPost(true)} />
      </div>
      <Saved show={show} filter={filter} contents={contents} onOpen={(s) => setOpen({ s })} />
      <Lists show={show} />
      {msg && <p className="group-note" role="status">{msg}</p>}

      {trends?.groups.filter((g) => g.items.some((i) => show(i.type))).map((g) => (
        <Section key={g.id} title={g.title} sub={<>{g.place} · <a href={g.source.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>{g.source.name}</a></>}>
          <FeatureShelf group={g} contents={contents} onOpen={(s) => setOpen({ s, source: g.source })} />
        </Section>
      ))}
      {trends && <p className="group-note" style={{ marginLeft: 0 }}>Sosyal medya listesi {formatDate(trends.at.slice(0, 10))} tarihli.{ai ? ' Haftada bir kendiliğinden yenilenir.' : ''}</p>}

      {picks.filter((p) => p.items.some((h) => show(h.kind === 'tv' ? 'series' : 'film'))).map((p) => (
        <Section key={p.from.id} title={`${p.from.title} sevdiysen`} sub="TMDB kullanıcılarının önerileri">
          <div className="shelf">{p.items.map((h) => <HitTile key={h.tmdbId} h={h} onClick={() => setOpen({ s: fromHit(h) })} />)}</div>
        </Section>
      ))}

      {week.length > 0 && (
        <Section title="Bu hafta ilgi görenler" sub="TMDB'de en çok bakılan film ve diziler">
          <div className="shelf">{week.map((h) => <HitTile key={h.kind + h.tmdbId} h={h} onClick={() => setOpen({ s: fromHit(h) })} />)}</div>
        </Section>
      )}

      {filter === 'all' && <Section title="Genel kültür"><DiscoverCard /></Section>}

      {open && <SuggestionSheet s={open.s} source={open.source} onClose={() => setOpen(null)} />}
      {post && <FromPost onClose={() => setPost(false)} />}
    </>
  );
}

/** Birden çok yapım öneren gönderiler, kendi başlıklarıyla. */
function Lists({ show }: { show: (t: SuggestType) => boolean }) {
  const posts = usePosts()?.filter((p) => (p.items?.filter((i) => show(i.type)).length ?? 0) > 1).slice(0, 10);
  if (!posts?.length) return null;
  return (
    <Section title="Listeler" sub="Videolardan ve gönderilerden çıkan listeler" to="/kesfet/oneriler?g=gonderiler">
      <div className="shelf post-shelf">{posts.map((p) => <PostCard key={p.id} p={p} />)}</div>
    </Section>
  );
}

/** Gönderilerinde geçen, henüz arşivine eklemediğin yapımlar. */
function Saved({ show, filter, contents, onOpen }: { show: (t: SuggestType) => boolean; filter: Filter; contents?: Content[]; onOpen: (s: Suggestion) => void }) {
  const all = useWorks();
  const works = useMemo(() => (contents ? (all ?? []).filter((w) => show(w.s.type) && !findOwned(contents, w.s)).slice(0, 20) : []), [all, contents, filter]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useResolved(works.map((w) => w.s), true);
  if (!all?.length) return null;
  const n = all.filter((w) => show(w.s.type)).length;
  return (
    <Section title="Önerilerin" sub={`Gönderilerinden ${n} ${filter === 'all' ? 'yapım' : { film: 'film', series: 'dizi', book: 'kitap' }[filter]}`} to={`/kesfet/oneriler${filter === 'all' ? '' : `?tur=${filter}`}`}>
      {items.length ? <div className="shelf">{items.map((s, i) => (
        <Tile key={`${s.type}${s.title}${s.year ?? ''}`} c={{ title: s.local ?? s.title, originalTitle: s.title, coverUrl: s.poster, type: s.type }}
          note={works[i].posts.length > 1 ? `${works[i].posts.length} gönderide geçti` : s.creator ?? s.year} onClick={() => onOpen(s)} />
      ))}</div> : <p className="muted" style={{ margin: 0 }}>{n ? 'Hepsi arşivinde.' : 'Bu türde öneri yok.'}</p>}
    </Section>
  );
}

function HitTile({ h, onClick }: { h: MediaHit; onClick: () => void }) {
  return <Tile c={{ title: h.title, originalTitle: h.originalTitle, coverUrl: h.poster, type: h.kind === 'tv' ? 'series' : 'film' }} note={h.year} onClick={onClick} />;
}

export function FeatureShelf({ group, contents, onOpen }: { group: TrendGroup; contents?: Content[]; onOpen: (s: Suggestion) => void }) {
  const items = useResolved(group.items);
  return (
    <div className="shelf">
      {items.map((s) => (
        <button key={s.title} className="feature" onClick={() => onOpen(s)}>
          <span className="feature-top">
            <Poster src={s.poster} title={s.title} />
            <span style={{ minWidth: 0 }}>
              <span className="now-title">{s.title}</span>
              {(s.creator || s.year) && <span className="tile-sub">{[s.creator, s.year].filter(Boolean).join(' · ')}</span>}
              {findOwned(contents, s) && <span className="badge new" style={{ marginTop: 6 }}>Arşivinde</span>}
            </span>
          </span>
          {s.why && <span className="feature-why" style={{ marginTop: 12 }}>{s.why}</span>}
        </button>
      ))}
    </div>
  );
}

/** Beğenilen ya da izlenmekte olan son yapımlardan yola çıkan öneriler; arşivde olanlar elenir. */
function usePicks(contents?: Content[]) {
  const [raw, setRaw] = useState<{ from: Content; items: MediaHit[] }[]>([]);
  const seeds = useMemo(() => (contents ?? []).filter((c) => c.externalIds?.tmdb && c.status !== 'dropped' && c.status !== 'planned' && (c.rating ?? 7) >= 7)
    .sort((a, b) => (b.rating ?? 7) - (a.rating ?? 7) || b.updatedAt.localeCompare(a.updatedAt)).slice(0, 3), [contents]);
  const key = seeds.map((c) => c.id).join();
  useEffect(() => {
    let live = true;
    Promise.all(seeds.map(async (from) => ({ from, items: (await getExtras(from).catch(() => null))?.similar ?? [] }))).then((r) => { if (live) setRaw(r); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return raw.map((p) => ({ ...p, items: p.items.filter((h) => !findOwned(contents, fromHit(h))) })).filter((p) => p.items.length > 2);
}
