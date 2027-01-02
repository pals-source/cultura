import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdd } from '../components/add';
import Icon from '../components/Icon';
import { ImdbBadge } from '../components/Imdb';
import Platforms from '../components/Platforms';
import { useDueCount } from '../components/Review';
import { SuggestionSheet } from '../components/Suggest';
import { useSyncState } from '../components/SyncCard';
import { PageHeader, Poster, Progress, Row, Section, Tile } from '../components/ui';
import { epLabel, nextEpisode, watchEpisode } from '../db/content';
import { db } from '../db/db';
import type { Content, Episode } from '../db/types';
import { useAirInfo } from '../lib/airInfo';
import { dayTitle, getDiscover, type Discover } from '../lib/discover';
import { getSavedState, savedBroken } from '../lib/posts';
import { daysUntil, money, upcomingRenewal } from '../lib/money';
import { displayTitle, epText, formatDate, shortDate, today as localDay } from '../lib/text';
import { getTrends, type Suggestion, type TrendGroup } from '../lib/trends';
import { FeatureShelf } from './Discover';

export default function Home() {
  const add = useAdd();
  const sync = useSyncState();
  const saved = useLiveQuery(getSavedState, []);
  const dueCards = useDueCount();
  const [disc, setDisc] = useState<Discover | null>(null);
  const [social, setSocial] = useState<TrendGroup | null>(null);
  const [open, setOpen] = useState<{ s: Suggestion; source: TrendGroup['source'] } | null>(null);
  const data = useLiveQuery(async () => {
    const [contents, subs, events, episodes, editions, lastBackup, knowledgeCount] = await Promise.all([
      db.contents.toArray(), db.subscriptions.toArray(), db.watchEvents.toArray(), db.episodes.toArray(), db.editions.toArray(),
      db.settings.get('lastBackup'), db.knowledge.count(),
    ]);
    return { contents, subs, events, episodes, editions, lastBackup: lastBackup?.value as string | undefined, knowledgeCount };
  }, []);
  const air = useAirInfo(data?.contents);
  const newEpCount = data ? data.contents.filter((c) => air.get(c.id)?.newEp).length : 0;
  useEffect(() => {
    const n = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    const total = newEpCount + dueCards;
    if (total) n.setAppBadge?.(total).catch(() => {}); else n.clearAppBadge?.().catch(() => {});
  }, [newEpCount, dueCards]);
  useEffect(() => {
    getDiscover().then(setDisc).catch(() => {});
    // Her gün başka bir listeyi öne çıkar
    getTrends().then((t) => setSocial(t.groups[new Date().getDate() % t.groups.length] ?? null)).catch(() => {});
  }, []);
  if (!data) return null;

  const { contents } = data;
  const now = contents.filter((c) => c.status === 'in_progress').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 8);
  const planned = contents.filter((c) => c.status === 'planned').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 14);
  const soon = contents.filter((c) => air.get(c.id)?.soon && daysUntil(air.get(c.id)!.soon!.date) <= 14)
    .sort((a, b) => air.get(a.id)!.soon!.date.localeCompare(air.get(b.id)!.soon!.date)).slice(0, 4);
  const renewals = data.subs.filter((s) => s.status === 'active' && s.cadence !== 'free')
    .map((s) => ({ s, date: upcomingRenewal(s) }))
    .filter((x): x is { s: typeof x.s; date: string } => !!x.date && daysUntil(x.date) <= 7)
    .sort((a, b) => a.date.localeCompare(b.date));
  const backupAge = data.lastBackup ? daysUntil(localDay(), new Date(data.lastBackup)) : null;
  const empty = contents.length === 0 && data.subs.length === 0 && data.knowledgeCount === 0;
  const ev = disc?.events[0];
  const when = (d: string) => (daysUntil(d) === 0 ? 'Bugün' : daysUntil(d) === 1 ? 'Yarın' : shortDate(d));
  const coming = [
    ...soon.map((c) => { const a = air.get(c.id)!.soon!; return { date: a.date, row: <Row key={c.id} icon="play" tone="blue" title={displayTitle(c).main} sub={epText(a.season, a.episode)} end={when(a.date)} to={`/arsiv/${c.id}`} /> }; }),
    ...renewals.map(({ s, date }) => ({ date, row: <Row key={s.id} icon="card" tone="gray" title={`${s.name} yenileniyor`} sub={s.amount !== null ? money(s.amount, s.currency) : undefined} end={when(date)} to="/uyelikler" /> })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const today = new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <>
      <PageHeader title="Bugün" eyebrow={today} />

      {sync.error && (
        <div className="card notice" role="alert">
          <h3>Senkron durdu</h3>
          <p>{sync.error}</p>
          <p className="muted small">Yaptıkların bu cihazda duruyor, diğer cihazlarına geçmiyor.{sync.at ? ` Son eşitleme: ${formatDate(sync.at)}.` : ''}</p>
          <Link className="btn" to="/ayarlar/senkron">Ayarlar'da düzelt</Link>
        </div>
      )}

      {!sync.error && sync.status !== 'off' && savedBroken(saved) && (
        <div className="card notice" role="alert">
          <h3>Kaydet bağlantısı çalışmıyor</h3>
          <p>{saved!.error}</p>
          <p className="muted small">Kaydet ile Cultura arasında yeni gönderiler geçmiyor.{saved!.at ? ` Son eşitleme: ${formatDate(localDay(new Date(saved!.at)))}.` : ''}</p>
          <Link className="btn" to="/ayarlar/senkron">Ayarlar'da bak</Link>
        </div>
      )}

      {empty ? (
        <div className="card empty-state">
          <h2>Cultura'ya hoş geldin</h2>
          <p>Şu an okuduğun ya da izlediğin bir şeyi ekleyerek başla.</p>
          <button className="btn primary" onClick={() => add()}><Icon name="search" size={18} />Ara ve ekle</button>
        </div>
      ) : now.length > 0 ? (
        <Section title="Kaldığın yerden">
          <div className={'shelf' + (now.length === 1 ? ' single' : '')}>
            {now.map((c) => <NowCard key={c.id} c={c} newEp={air.get(c.id)?.newEp}
              episodes={data.episodes.filter((e) => e.contentId === c.id)} watched={new Set(data.events.filter((w) => w.contentId === c.id).map((w) => w.episodeId))}
              pages={data.editions.find((e) => e.contentId === c.id && e.pagesTotal)} />)}
          </div>
        </Section>
      ) : (
        <div className="card empty-state">
          <h2>Sırada ne var?</h2>
          <p>Şu an devam eden bir şey yok. Listenden birine başla ya da yeni bir şey keşfet.</p>
          <Link className="btn primary" to="/kesfet">Keşfet'e göz at</Link>
        </div>
      )}

      {(dueCards > 0 || coming.length > 0) && (
        <Section title="Yaklaşanlar" to="/takvim" more="Takvim">
          <div className="group">
            {dueCards > 0 && <Row icon="bulb" tone="orange" title={`${dueCards} bilgi kartı seni bekliyor`} sub="Birkaç dakikalık tekrar" to="/bilgi?kartlar" />}
            {coming.map((x) => x.row)}
          </div>
        </Section>
      )}

      {planned.length > 0 && (
        <Section title="Listende bekleyenler" to="/arsiv?durum=planned">
          <div className="shelf">{planned.map((c) => <Tile key={c.id} c={c} to={`/arsiv/${c.id}`} />)}</div>
        </Section>
      )}

      {social && (
        <Section title={social.title} sub={`Sosyal medyadan · ${social.place}`} to="/kesfet" more="Keşfet">
          <FeatureShelf group={social} contents={contents} onOpen={(s) => setOpen({ s, source: social.source })} />
        </Section>
      )}

      {ev && (
        <Section title="Tarihte bugün" to="/kesfet" more="Devamı">
          <div className="learn"><div className="learn-year">{ev.year}</div><p>{ev.text}</p><p className="source">{dayTitle(new Date())} · Vikipedi</p></div>
        </Section>
      )}

      {!empty && sync.status === 'off' && (backupAge === null || backupAge > 14) && (
        <p className="group-note">{backupAge === null ? 'Henüz yedek almadın.' : `Son yedeğin ${backupAge} gün önce.`} Veriler yalnızca bu cihazda duruyor. <Link to="/ayarlar/yedek">Yedekle</Link></p>
      )}

      {open && <SuggestionSheet s={open.s} source={open.source} onClose={() => setOpen(null)} />}
    </>
  );
}

function NowCard({ c, episodes, watched, newEp, pages }: { c: Content; episodes: Episode[]; watched: Set<string>; newEp?: string; pages?: { pagesRead?: number; pagesTotal?: number } }) {
  const t = displayTitle(c);
  const next = c.type === 'series' ? nextEpisode(episodes, watched) : undefined;
  const aired = next && (!c.airing?.lastAired || next.season < c.airing.lastAired.season || (next.season === c.airing.lastAired.season && next.number <= c.airing.lastAired.episode));
  const where = next ? `Sırada ${next.season}. sezon ${next.number}. bölüm` : pages?.pagesTotal ? `${pages.pagesRead ?? 0} / ${pages.pagesTotal} sayfa` : `%${c.progress}`;
  return (
    <Link to={`/arsiv/${c.id}`} className="now">
      <span className="art"><Poster src={c.coverUrl} title={t.main} type={c.type} /><ImdbBadge tmdbId={c.externalIds?.tmdb} /></span>
      <span className="now-body">
        <span className="now-title">{t.main}</span>
        {t.sub && <span className="tile-sub thin">{t.sub}</span>}
        <span className="tile-sub">{where}</span>
        {newEp && next && epLabel(next) === newEp && <span className="now-new"><span className="badge new">Yeni bölüm</span></span>}
        <Progress value={c.progress} />
        <span className="now-foot">
          {next && aired ? <button className="btn mini" onClick={(e) => { e.preventDefault(); watchEpisode(c.id, next.id, c.duration); }}><Icon name="check" size={16} />İzledim</button>
            : <span className="link" style={{ padding: 0 }}>{next ? 'Yeni bölüm bekleniyor' : c.type === 'book' || c.type === 'article' ? 'Kaldığın yeri güncelle' : 'Devam et'}</span>}
          {c.type !== 'book' && c.type !== 'article' && <Platforms tmdbId={c.externalIds?.tmdb} saved={c.platform} />}
        </span>
      </span>
    </Link>
  );
}
