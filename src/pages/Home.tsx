import { useLiveQuery } from 'dexie-react-hooks';
import Title from '../components/Title';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AddSearch from '../components/AddSearch';
import { Progress } from '../components/ui';
import { db } from '../db/db';
import { CONTENT_TYPES, type ContentType } from '../db/types';
import { daysUntil, money, summarize, upcomingRenewal } from '../lib/money';
import { formatDate } from '../lib/text';
import { useSyncState } from '../components/SyncCard';
import { useDueCount } from '../components/Review';
import { useAirInfo } from '../lib/airInfo';
import DiscoverCard from '../components/DiscoverCard';

export default function Home() {
  const nav = useNavigate();
  const [adding, setAdding] = useState<ContentType | 'all' | null>(null);
  const sync = useSyncState();
  const dueCards = useDueCount();
  const year = new Date().getFullYear();
  const data = useLiveQuery(async () => {
    const [contents, subs, events, lastBackup, knowledgeCount] = await Promise.all([
      db.contents.toArray(), db.subscriptions.toArray(), db.watchEvents.toArray(),
      db.settings.get('lastBackup'), db.knowledge.count(),
    ]);
    return { contents, subs, events, lastBackup: lastBackup?.value as string | undefined, knowledgeCount };
  }, []);
  const air = useAirInfo(data?.contents);
  const newEpCount = data ? data.contents.filter((c) => air.get(c.id)?.newEp).length : 0;
  useEffect(() => {
    const n = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    const total = newEpCount + dueCards;
    if (total) n.setAppBadge?.(total).catch(() => {}); else n.clearAppBadge?.().catch(() => {});
  }, [newEpCount, dueCards]);
  if (!data) return null;

  const newEps = data.contents.filter((c) => air.get(c.id)?.newEp);
  const soon = data.contents.filter((c) => air.get(c.id)?.soon && daysUntil(air.get(c.id)!.soon!.date) <= 14)
    .sort((a, b) => air.get(a.id)!.soon!.date.localeCompare(air.get(b.id)!.soon!.date));
  const inProgress = data.contents.filter((c) => c.status === 'in_progress')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
  const renewals = data.subs.filter((s) => s.status === 'active' && s.cadence !== 'free')
    .map((s) => ({ s, date: upcomingRenewal(s) }))
    .filter((x): x is { s: typeof x.s; date: string } => !!x.date && daysUntil(x.date) <= 14)
    .sort((a, b) => a.date.localeCompare(b.date));
  const cost = summarize(data.subs);

  // Bu yılın istatistikleri: gerçek kayıtlardan, bitiş tarihi bilinmeyenler ayrı
  const doneThisYear = (t: ContentType) =>
    data.contents.filter((c) => c.type === t && c.status === 'completed' && c.endDate?.startsWith(String(year))).length;
  const doneNoDate = data.contents.filter((c) => c.status === 'completed' && !c.endDate && c.type !== 'series').length;
  const yearEvents = data.events.filter((w) => w.date.startsWith(String(year)));
  const minutes = yearEvents.reduce((a, w) => a + (w.minutes ?? 0), 0) +
    data.contents.filter((c) => c.type === 'film' && c.status === 'completed' && c.endDate?.startsWith(String(year))).reduce((a, c) => a + (c.duration ?? 0), 0);
  const unknownMin = yearEvents.filter((w) => !w.minutes).length;
  const backupAge = data.lastBackup ? daysUntil(new Date().toISOString().slice(0, 10), new Date(data.lastBackup)) : null;
  const empty = data.contents.length === 0 && data.subs.length === 0 && data.knowledgeCount === 0;

  return (
    <section className="stack">
      <h1>Merhaba</h1>

      {empty && (
        <div className="card">
          <b>Cultura'ya hoş geldin.</b>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            Kitap, film ve dizilerini ekleyerek başla. Veriler yalnızca bu cihazda saklanır; Ayarlar'dan düzenli yedek almayı unutma.
          </p>
        </div>
      )}

      <button className="add-bar home-search" onClick={() => setAdding('all')}>
        <span aria-hidden>⌕</span><span className="muted">Kitap, film ya da dizi ekle…</span>
      </button>
      <div className="quick-links">
        <Link className="btn" to="/takvim">Takvim</Link>
        <Link className="btn" to="/istatistik">İstatistik</Link>
        <Link className="btn" to="/yol">Yol modu</Link>
      </div>

      {!empty && sync.status === 'off' && (backupAge === null || backupAge > 14) && (
        <div className="card" style={{ borderColor: 'var(--accent)' }}>
          <div className="spread">
            <span className="small">{backupAge === null ? 'Henüz yedek almadın.' : `Son yedek ${backupAge} gün önce.`} Tarayıcı verisi silinirse arşiv kaybolabilir.</span>
            <Link className="btn" to="/ayarlar">Yedekle</Link>
          </div>
        </div>
      )}

      {dueCards > 0 && (
        <Link to="/bilgi?kartlar" className="card item spread">
          <span><b>{dueCards} bilgi kartı</b> bugün tekrar bekliyor</span><span className="btn primary">Başla</span>
        </Link>
      )}

      {(newEps.length > 0 || soon.length > 0) && (
        <div>
          <div className="spread"><h2>Diziler</h2><Link to="/takvim" className="small">Takvim ›</Link></div>
          <div className="card list">
            {newEps.map((c) => (
              <Link key={c.id} to={`/arsiv/${c.id}`} className="spread" style={{ textDecoration: 'none', color: 'inherit' }}>
                <Title c={c} /><span className="badge new">Yeni: {air.get(c.id)!.newEp}</span>
              </Link>
            ))}
            {soon.map((c) => (
              <Link key={c.id} to={`/arsiv/${c.id}`} className="spread" style={{ textDecoration: 'none', color: 'inherit' }}>
                <Title c={c} /><span className="badge gold">{air.get(c.id)!.soon!.label} · {formatDate(air.get(c.id)!.soon!.date)}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div>
        <h2>Devam edenler</h2>
        {inProgress.length === 0 ? <p className="empty">Şu an devam eden içerik yok.</p> : (
          <div className="list">
            {inProgress.map((c) => (
              <Link key={c.id} to={`/arsiv/${c.id}`} className="card item">
                <div className="spread"><Title c={c} /><span className="badge">{CONTENT_TYPES[c.type]}</span></div>
                <Progress value={c.progress} />
                <div className="small muted" style={{ marginTop: 4 }}>%{c.progress}</div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {renewals.length > 0 && (
        <div>
          <div className="spread"><h2>Yaklaşan yenilemeler</h2><Link to="/takvim" className="small">Takvim ›</Link></div>
          <div className="card list">
            {renewals.map(({ s, date }) => (
              <div key={s.id} className="spread">
                <span>{s.name}</span>
                <span className="small">{s.amount !== null ? money(s.amount, s.currency) + ' · ' : ''}{formatDate(date)} ({daysUntil(date) === 0 ? 'bugün' : `${daysUntil(date)} gün`})</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <DiscoverCard />

      <div>
        <div className="spread"><h2>{year} özeti</h2><Link to="/istatistik" className="small">Tüm istatistikler ›</Link></div>
        <div className="stats">
          <Stat n={doneThisYear('book')} label="kitap bitti" />
          <Stat n={doneThisYear('film')} label="film izlendi" />
          <Stat n={yearEvents.length} label="bölüm izlendi" />
          <Stat n={minutes ? Math.round(minutes / 60) : '—'} label="saat izleme" />
        </div>
        <p className="small muted">
          {doneNoDate > 0 && `${doneNoDate} tamamlanan içeriğin bitiş tarihi yok, yıla sayılmadı. `}
          {unknownMin > 0 && `${unknownMin} bölüm izlemesinin süresi bilinmiyor (dizi süresini girersen hesaplanır). `}
          {Object.entries(cost.byCurrency).map(([c, v]) => `Üyelikler: ${money(v, c)}/ay. `).join('')}
        </p>
      </div>

      {adding && <AddSearch initialType={adding === 'all' ? undefined : adding} onClose={() => setAdding(null)} />}
    </section>
  );
}

function Stat({ n, label }: { n: number | string; label: string }) {
  return (
    <div className="card stat">
      <div className="stat-n">{n}</div>
      <div className="small muted">{label}</div>
    </div>
  );
}
