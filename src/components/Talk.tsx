import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Post, TalkDetail } from '../db/types';
import { postTitle, type Scan } from '../lib/posts';
import { freshEpisodes, getFollows } from '../lib/follows';
import { chapterUrl, formatMinutes } from '../lib/talks';
import Icon from './Icon';
import { usePosts } from './Works';

export const TALKS = '/ozetler';
export const TALKS_LABEL = 'Özetler';

/** Sekmedeki sayı: özetlenmeyi bekleyen yeni bölümler. */
export function FreshBadge() {
  const posts = usePosts();
  const follows = useLiveQuery(getFollows, []);
  const n = useMemo(() => freshEpisodes(follows, posts).length, [follows, posts]);
  return n ? <span className="nav-badge" aria-label={`${n} yeni bölüm`}>{n}</span> : null;
}

/** Kare kapak; YouTube'un geniş kapağı ortalanır. */
export function Cover({ src, podcast, children }: { src?: string; podcast?: boolean; children?: React.ReactNode }) {
  const [bad, setBad] = useState('');
  return (
    <span className="talk-art">
      {src && bad !== src ? <img src={src} alt="" loading="lazy" onError={() => setBad(src)} /> : <span className={`thumb-none ${podcast ? 'podcast' : 'youtube'}`}><Icon name={podcast ? 'headphones' : 'play'} size={34} /></span>}
      {children}
    </span>
  );
}

export function TalkTile({ p, scan }: { p: Post; scan?: Scan }) {
  const busy = scan && !scan.error;
  return (
    <Link to={`${TALKS}/${encodeURIComponent(p.id)}`} className="talk">
      <Cover src={p.thumb} podcast={p.source === 'podcast'}><span className="talk-src"><Icon name={p.source === 'podcast' ? 'headphones' : 'play'} size={15} /></span></Cover>
      <span className="talk-title">{postTitle(p)}</span>
      <span className="tile-sub">{busy ? 'Özetleniyor…' : scan?.error ? 'Yeniden denenmeli' : !p.items ? 'Henüz özetlenmedi' : [p.topic, p.minutes && formatMinutes(p.minutes)].filter(Boolean).join(' · ') || p.channel}</span>
    </Link>
  );
}

/** Özetin altındaki bölümler: önemli bilgiler, akış, püf noktaları, kavramlar ve bakış açısı. */
export function TalkSections({ p, d }: { p: Post; d: TalkDetail }) {
  return (
    <>
      {d.points && <div className="card"><h3>Önemli bilgiler</h3><ol className="points">{d.points.map((t, i) => <li key={i}><span>{t}</span></li>)}</ol></div>}
      {d.tips && <div className="card tips"><h3><Icon name="bulb" size={20} />Püf noktaları</h3><ul>{d.tips.map((t, i) => <li key={i}>{t}</li>)}</ul></div>}
      {d.chapters && (
        <section>
          <div className="section-head"><h2>Bölümler</h2></div>
          <ol className="group chapters">{d.chapters.map((c, i) => {
            const to = chapterUrl(p, c);
            return (
              <li key={i}>
                {to ? <a className="chap-time" href={to} target="_blank" rel="noreferrer" aria-label={`${c.time}, buradan izle`}>{c.time}</a> : <span className="chap-time">{c.time ?? i + 1}</span>}
                <span className="row-main"><b>{c.title}</b>{c.summary && <span className="row-sub">{c.summary}</span>}</span>
              </li>
            );
          })}</ol>
        </section>
      )}
      {d.facts && (
        <section>
          <div className="section-head"><h2>İsimler ve kavramlar</h2></div>
          <dl className="group facts">{d.facts.map((f, i) => <div key={i}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
        </section>
      )}
      {d.view && (
        <div className="card">
          <h3>Bakış açısı</h3>
          {d.view.stance && <p className="prose" style={{ marginTop: 4 }}>{d.view.stance}</p>}
          {d.view.contested && <><p className="small muted" style={{ margin: '12px 0 0', fontWeight: 600 }}>Farklı görüşlerin olduğu noktalar</p><ul className="plain">{d.view.contested.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
        </div>
      )}
    </>
  );
}
