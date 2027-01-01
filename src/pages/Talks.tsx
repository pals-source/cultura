import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import FromPost from '../components/FromPost';
import Icon from '../components/Icon';
import { ArchiveSwitch, Cover, TALKS, TALKS_LABEL, TalkTile } from '../components/Talk';
import { Chips, IconButton, PageHeader, Sheet } from '../components/ui';
import { usePosts } from '../components/Works';
import { follow, freshEpisodes, getFollows, hideEpisode, refreshFollows, searchPodcasts, summarize, unfollow, type Channel, type Episode, type PodcastHit } from '../lib/follows';
import { urlOf } from '../lib/post';
import { getScans } from '../lib/posts';
import { useSyncState } from '../components/SyncCard';
import { formatMinutes, isTalk, matchTalk, topicsOf } from '../lib/talks';
import { formatDate } from '../lib/text';

type View = 'ozetler' | 'yeniler' | 'takip';
const KINDS = { youtube: 'YouTube', podcast: 'Podcast' };

/** Arşiv'in Özetler bölümü: YouTube ve podcast özetleri; alt sayfalarında takip edilenlerin yeni bölümleri ve takip listesi. */
export default function Talks() {
  const [q, setQ] = useSearchParams();
  const view = (['yeniler', 'takip'].includes(q.get('g') ?? '') ? q.get('g') : 'ozetler') as View;
  const set = (k: string, v: string) => setQ((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  const kind = (q.get('tur') ?? '') as keyof typeof KINDS | '';
  const topic = q.get('konu') ?? '';
  const posts = usePosts();
  const scans = useLiveQuery(getScans, []);
  const follows = useLiveQuery(getFollows, []);
  const sync = useSyncState();
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const talks = useMemo(() => posts?.filter(isTalk) ?? [], [posts]);
  const fresh = useMemo(() => freshEpisodes(follows, posts), [follows, posts]);
  const inKind = talks.filter((p) => !kind || p.source === kind);
  const topics = topicsOf(inKind);
  const shown = inKind.filter((p) => (!topic || p.topic === topic) && matchTalk(text, p));

  async function refresh(force: boolean) {
    setBusy(true); setErr('');
    try { await refreshFollows(force); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  useEffect(() => { void refresh(false); }, [sync.status === 'off']); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {view === 'ozetler' ? <>
        <PageHeader title="Arşiv" actions={<IconButton icon="plus" label="Video ya da podcast ekle" onClick={() => setAdding(true)} />} />
        <ArchiveSwitch value="ozet" />
      </> : <PageHeader title={view === 'yeniler' ? 'Yeni bölümler' : 'Takip ettiklerin'} back={{ to: TALKS, label: TALKS_LABEL }} />}
      {err && view !== 'ozetler' && <p className="error" role="alert" style={{ marginBottom: 12 }}>{err}</p>}
      {view === 'ozetler' ? (
        <>
          <label className="searchfield" style={{ marginBottom: 14 }}><Icon name="search" size={19} />
            <input type="search" placeholder="Özetlerde ara" value={text} onChange={(e) => setText(e.target.value)} aria-label="Özetlerde ara" /></label>
          <div className="group" style={{ marginBottom: 18 }}>
            <Link to={`${TALKS}?g=yeniler`} className="grow"><span className="row-main"><span>Yeni bölümler</span></span>{fresh.length > 0 && <span className="badge new">{fresh.length}</span>}<span className="row-chev"><Icon name="chevron" size={16} /></span></Link>
            <Link to={`${TALKS}?g=takip`} className="grow"><span className="row-main"><span>Takip ettiklerin</span></span>{!!follows?.channels.length && <span className="muted">{follows.channels.length}</span>}<span className="row-chev"><Icon name="chevron" size={16} /></span></Link>
          </div>
          <Chips value={kind} options={KINDS} all="Tümü" onChange={(v) => { set('tur', v); set('konu', ''); }} />
          {topics.length > 1 && <div className="chips" role="group" aria-label="Konu" style={{ marginBottom: 18 }}>{topics.map(([t, n]) => (
            <button key={t} type="button" className={'chip soft' + (t === topic ? ' on' : '')} aria-pressed={t === topic} onClick={() => set('konu', t === topic ? '' : t)}>{t} <small>{n}</small></button>))}</div>}
          <div className="talks">{shown.map((p) => <TalkTile key={p.id} p={p} scan={scans?.get(p.id)} />)}</div>
          {posts && !talks.length && <Empty onAdd={() => setAdding(true)} />}
          {talks.length > 0 && !shown.length && <p className="muted">Eşleşen özet yok.</p>}
        </>
      ) : view === 'yeniler' ? <Fresh list={fresh} channels={follows?.channels ?? []} busy={busy} onRefresh={() => refresh(true)} onError={setErr} />
        : <Following channels={follows?.channels} episodes={follows?.episodes ?? []} off={sync.status === 'off'} onError={setErr} />}
      {adding && <FromPost talk onClose={() => setAdding(false)} />}
    </>
  );
}

const Empty = ({ onAdd }: { onAdd: () => void }) => (
  <div className="card empty-state"><h2>Henüz özet yok</h2><p>Bir YouTube videosu ya da podcast bölümünün bağlantısını ekle; özetini, bölümlerini ve püf noktalarını çıkarayım.</p>
    <button className="btn primary" onClick={onAdd}><Icon name="plus" size={18} />Bağlantı ekle</button></div>
);

function EpisodeRow({ e, channel, onHide, onError }: { e: Episode; channel?: Channel; onHide?: () => void; onError: (m: string) => void }) {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try { nav(`${TALKS}/${encodeURIComponent(await summarize(e, channel))}`); } catch (x) { onError((x as Error).message); setBusy(false); }
  }
  return (
    <div className="ep">
      <a href={e.url} target="_blank" rel="noreferrer" aria-label={`${e.title}, aç`}><Cover src={e.thumb} podcast={channel?.platform === 'podcast'} /></a>
      <div className="ep-main">
        <b>{e.title}</b>
        <span className="small muted">{[channel?.title, e.at && formatDate(e.at), e.minutes && formatMinutes(e.minutes)].filter(Boolean).join(' · ')}</span>
        <div className="row"><button className="btn mini" disabled={busy} onClick={go}><Icon name="spark" size={16} />Özetle</button>
          {onHide && <button className="link small" onClick={onHide}>Gizle</button>}</div>
      </div>
    </div>
  );
}

function Fresh({ list, channels, busy, onRefresh, onError }: { list: Episode[]; channels: Channel[]; busy: boolean; onRefresh: () => void; onError: (m: string) => void }) {
  const of = new Map(channels.map((c) => [c.id, c]));
  return (
    <>
      <div className="eps">{list.map((e) => <EpisodeRow key={e.id} e={e} channel={of.get(e.channel)} onError={onError} onHide={() => hideEpisode(e.id).catch((x: Error) => onError(x.message))} />)}</div>
      {!list.length && <p className="muted">{channels.length ? 'Yeni bölüm yok.' : 'Takip ettiklerin sayfasından kanal ya da podcast ekle; yeni bölümleri burada görünür.'}</p>}
      {channels.length > 0 && <button className="btn block" style={{ marginTop: 16 }} disabled={busy} onClick={onRefresh}>{busy ? <span className="spin" /> : <Icon name="refresh" size={20} />}{busy ? 'Bakılıyor…' : 'Yeni bölümlere bak'}</button>}
    </>
  );
}

function Following({ channels, episodes, off, onError }: { channels?: Channel[]; episodes: Episode[]; off: boolean; onError: (m: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Channel | null>(null);
  if (off) return <p className="muted">Takip için cihazlar arası senkronun bağlı olması gerekiyor.</p>;
  return (
    <>
      {!!channels?.length && <div className="group">{channels.map((c) => (
        <button key={c.id} type="button" className="grow" onClick={() => setOpen(c)}>
          <span className="ch-art"><Cover src={c.thumb} podcast={c.platform === 'podcast'} /></span>
          <span className="row-main"><span>{c.title}</span><span className="row-sub">{KINDS[c.platform]}</span></span>
          <span className="row-chev"><Icon name="chevron" size={16} /></span>
        </button>))}</div>}
      {channels?.length === 0 && <p className="muted">Henüz takip ettiğin kanal ya da podcast yok.</p>}
      <button className="btn primary block" style={{ marginTop: 16 }} onClick={() => setAdding(true)}><Icon name="plus" size={20} />Kanal ya da podcast takip et</button>
      <p className="group-note">Takip listesi Kaydet ile ortaktır; birinde yaptığın değişiklik ötekinde de görünür.</p>
      {adding && <FollowSheet onClose={() => setAdding(false)} />}
      {open && (
        <Sheet title={open.title} onClose={() => setOpen(null)} className="tall">
          <div className="eps">{episodes.filter((e) => e.channel === open.id).slice(0, 30).map((e) => <EpisodeRow key={e.id} e={e} channel={open} onError={onError} />)}</div>
          <button className="btn danger block" style={{ marginTop: 16 }} onClick={() => { if (window.confirm(`${open.title} takipten çıkarılsın mı? Kaydet’te de çıkar; özetlerin silinmez.`)) { unfollow(open.id).catch((x: Error) => onError(x.message)); setOpen(null); } }}>Takipten çıkar</button>
        </Sheet>
      )}
    </>
  );
}

function FollowSheet({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PodcastHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const link = !!urlOf(q) || q.trim().startsWith('@');
  async function run(fn: () => Promise<unknown>) { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }
  return (
    <Sheet title="Takip et" onClose={onClose} className="tall">
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(async () => { if (link) { await follow(q.trim()); onClose(); } else setHits(await searchPodcasts(q.trim())); }); }}>
        <p className="muted" style={{ margin: 0 }}>YouTube kanalının ya da bir videosunun bağlantısını yapıştır. Podcast için adını yazıp araman yeterli.</p>
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Kanal bağlantısı ya da podcast adı" placeholder="Bağlantı ya da podcast adı" />
        <button className="btn primary block" disabled={busy || q.trim().length < 2}>{busy ? <span className="spin" /> : link ? 'Takip et' : 'Podcast ara'}</button>
        {err && <p className="error" role="alert">{err}</p>}
        {hits?.length === 0 && <p className="muted">Podcast bulunamadı.</p>}
      </form>
      {!!hits?.length && <div className="group" style={{ marginTop: 16 }}>{hits.map((h) => (
        <button key={h.id} type="button" className="grow" disabled={busy} onClick={() => run(async () => { await follow(h.id); onClose(); })}>
          <span className="ch-art"><Cover src={h.thumb} podcast /></span><span className="row-main"><span>{h.title}</span>{h.author && <span className="row-sub">{h.author}</span>}</span><Icon name="plus" size={20} />
        </button>))}</div>}
    </Sheet>
  );
}
