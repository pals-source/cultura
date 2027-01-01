import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import FromPost from '../components/FromPost';
import Icon from '../components/Icon';
import { SuggestionSheet, useResolved } from '../components/Suggest';
import { Chips, PageHeader, Poster, Segmented } from '../components/ui';
import { usePosts, useWorks, WorkRow } from '../components/Works';
import { db } from '../db/db';
import type { Content, Post } from '../db/types';
import { getScans, postTitle, SOURCES, type Scan } from '../lib/posts';
import { isTalk } from '../lib/talks';
import type { Suggestion, SuggestType } from '../lib/trends';

type View = 'yapimlar' | 'gonderiler';
const KINDS: Record<SuggestType, string> = { film: 'Film', series: 'Dizi', book: 'Kitap' };

/** Keşfet > Öneriler: gönderilerden çıkan yapımlar ve gönderilerin kendisi. */
export default function Suggestions() {
  const [q, setQ] = useSearchParams();
  const view: View = q.get('g') === 'gonderiler' ? 'gonderiler' : 'yapimlar';
  const kind = (q.get('tur') ?? '') as SuggestType | '';
  const set = (k: string, v: string) => setQ((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  // Yapım geçmeyen video ve podcast özetleri kendi bölümünde durur
  const posts = usePosts()?.filter((p) => !isTalk(p) || !p.items || p.items.length);
  const scans = useLiveQuery(getScans, []);
  const contents = useLiveQuery(() => db.contents.toArray(), []);
  const [adding, setAdding] = useState(false);

  return (
    <>
      <PageHeader title="Öneriler" back={{ to: '/kesfet', label: 'Keşfet' }} />
      <Segmented label="Görünüm" value={view} onChange={(v) => set('g', v === 'gonderiler' ? v : '')} options={{ yapimlar: 'Yapımlar', gonderiler: 'Gönderiler' }} />
      {view === 'yapimlar' ? <Works kind={kind} setKind={(k) => set('tur', k)} contents={contents} /> : (
        <>
          <button className="btn primary block" onClick={() => setAdding(true)}><Icon name="plus" size={20} />Gönderi ekle</button>
          <div className="posts">{posts?.map((p) => <PostCard key={p.id} p={p} scan={scans?.get(p.id)} />)}</div>
          {posts?.length === 0 && <p className="muted">Beğendiğin bir YouTube ya da Instagram gönderisini ekle; içindeki film, dizi ve kitapları çıkarayım.</p>}
        </>
      )}
      {adding && <FromPost onClose={() => setAdding(false)} />}
    </>
  );
}

function Works({ kind, setKind, contents }: { kind: SuggestType | ''; setKind: (k: SuggestType | '') => void; contents?: Content[] }) {
  const works = useWorks()?.filter((w) => !kind || w.s.type === kind);
  const items = useResolved(works?.map((w) => w.s) ?? [], true);
  const [open, setOpen] = useState<Suggestion | null>(null);
  const [err, setErr] = useState('');
  return (
    <>
      <Chips value={kind} options={KINDS} all="Tümü" onChange={setKind} />
      {err && <p className="error" role="alert">{err}</p>}
      {works?.length === 0 && <p className="muted">{kind ? 'Bu türde öneri yok.' : 'Gönderi ekledikçe içindeki yapımlar burada birikir.'}</p>}
      <div className="hits" style={{ marginTop: 0 }}>
        {items.map((s, i) => {
          const { posts } = works![i];
          return <WorkRow key={`${s.type}${s.title}${s.year ?? ''}${s.creator ?? ''}`} s={s} contents={contents} onOpen={() => setOpen(s)} onError={setErr}
            extra={posts.length > 1 ? <span className="badge new" style={{ marginTop: 5 }}>{posts.length} gönderide geçti</span> : <span className="small muted one-line">{postTitle(posts[0])}</span>} />;
        })}
      </div>
      {open && <SuggestionSheet s={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export function Thumb({ p, className = 'thumb' }: { p: Post; className?: string }) {
  const [bad, setBad] = useState(false);
  return (
    <span className={className}>
      {p.thumb && !bad ? <img src={p.thumb} alt="" loading="lazy" onError={() => setBad(true)} /> : <span className={`thumb-none ${p.source}`}><Icon name={p.source === 'podcast' ? 'headphones' : p.source === 'youtube' ? 'play' : p.source === 'instagram' ? 'photo' : 'text'} size={30} /></span>}
      {p.source !== 'other' && <span className="thumb-src">{SOURCES[p.source]}</span>}
    </span>
  );
}

export function PostCard({ p, scan }: { p: Post; scan?: Scan }) {
  return (
    <Link to={`/kesfet/oneriler/${encodeURIComponent(p.id)}`} className="post">
      <Thumb p={p} />
      <span className="post-main">
        <b>{postTitle(p)}</b>
        <span className="post-foot">
          {scan && !scan.error ? <><span className="spin" />İnceleniyor…</>
            : p.items ? <>{p.items.length > 0 && <span className="minis" aria-hidden>{p.items.slice(0, 3).map((s) => <Poster key={s.type + s.title} src={s.poster} title={s.title} />)}</span>}{p.items.length ? `${p.items.length} öneri` : p.source === 'podcast' || p.source === 'youtube' ? 'Özet' : 'Öneri bulunamadı'}</>
            : scan?.error ? <span className="need"><Icon name={p.source === 'instagram' ? 'photo' : 'refresh'} size={16} />{p.source === 'instagram' ? 'Ekran görüntüsü bekliyor' : 'Yeniden denenmeli'}</span>
            : 'Henüz incelenmedi'}
        </span>
      </span>
    </Link>
  );
}
