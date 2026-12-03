import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../db/db';
import { buildEvents, toIcs, type CalEvent } from '../lib/calendar';
import { localDate } from '../lib/discover';
import { daysUntil } from '../lib/money';
import { refreshAiring } from '../lib/tmdb';

const ICON: Record<CalEvent['kind'], string> = { episode: '▶', premiere: '★', renewal: '◎' };

function dayHeading(date: string) {
  const n = daysUntil(date);
  const d = new Date(date + 'T00:00:00').toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
  return n === 0 ? `Bugün · ${d}` : n === 1 ? `Yarın · ${d}` : d;
}

export default function Calendar() {
  const data = useLiveQuery(async () => ({ contents: await db.contents.toArray(), subs: await db.subscriptions.toArray() }), []);
  const [kind, setKind] = useState<'all' | 'tv' | 'renewal'>('all');
  const [refreshing, setRefreshing] = useState(true);
  useEffect(() => { refreshAiring().finally(() => setRefreshing(false)); }, []);
  if (!data) return null;

  const all = buildEvents(data.contents, data.subs, localDate(), 120);
  const events = all.filter((e) => kind === 'all' || (kind === 'renewal' ? e.kind === 'renewal' : e.kind !== 'renewal'));
  const groups = new Map<string, CalEvent[]>();
  for (const e of events) { if (!groups.has(e.date)) groups.set(e.date, []); groups.get(e.date)!.push(e); }

  async function exportIcs() {
    const blob = new Blob([toIcs(all)], { type: 'text/calendar' });
    const file = new File([blob], 'cultura-takvim.ics', { type: 'text/calendar' });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch { /* iptal */ } }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'cultura-takvim.ics'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="stack">
      <Link to="/" className="back">‹ Ana sayfa</Link>
      <div className="spread">
        <h1 style={{ margin: 0 }}>Takvim</h1>
        {all.length > 0 && <button className="btn" onClick={exportIcs}>Takvime ekle</button>}
      </div>
      <div className="chips">
        {([['all', 'Tümü'], ['tv', 'Diziler'], ['renewal', 'Üyelikler']] as const).map(([k, l]) => (
          <button key={k} className={'chip' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>{l}</button>
        ))}
      </div>
      {refreshing && <p className="small muted" style={{ margin: 0 }}>Yayın tarihleri güncelleniyor…</p>}
      {events.length === 0 ? (
        <div className="card empty">
          Önümüzdeki 4 ayda bir şey görünmüyor. Takip ettiğin dizilerin yeni bölüm tarihleri ve üyelik yenilemeleri burada listelenir.
          Dizileri arama ile (TMDB'den) eklersen tarihler otomatik gelir.
        </div>
      ) : (
        [...groups.entries()].map(([date, list]) => (
          <div key={date}>
            <div className="small muted" style={{ margin: '0 0 6px', textTransform: 'capitalize' }}>{dayHeading(date)}</div>
            <div className="card list">
              {list.map((e, i) => {
                const body = (
                  <div className="cal-ev">
                    <span className={'cal-ic ' + e.kind} aria-hidden>{ICON[e.kind]}</span>
                    <span><b>{e.title}</b><span className="small muted" style={{ display: 'block' }}>{e.detail}</span></span>
                  </div>
                );
                return e.link ? <Link key={i} to={e.link} style={{ textDecoration: 'none', color: 'inherit' }}>{body}</Link> : <div key={i}>{body}</div>;
              })}
            </div>
          </div>
        ))
      )}
      <p className="small muted">“Takvime ekle”, listedeki tarihleri telefonunun Takvim uygulamasına bir kez aktarır; sonradan değişen tarihler için tekrar eklemen gerekir.</p>
    </section>
  );
}
