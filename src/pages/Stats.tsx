import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import Title from '../components/Title';
import { PageHeader, Segmented } from '../components/ui';
import { db } from '../db/db';
import { money, summarize } from '../lib/money';
import { computeStats, latestYear, yearsWithData } from '../lib/stats';

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

export default function Stats() {
  const data = useLiveQuery(async () => ({
    contents: await db.contents.toArray(), events: await db.watchEvents.toArray(),
    editions: await db.editions.toArray(), subs: await db.subscriptions.toArray(),
  }), []);
  const [picked, setYear] = useState<number | null>(null);
  const [mode, setMetric] = useState<'done' | 'episodes' | null>(null);
  const [tip, setTip] = useState<number | null>(null);
  if (!data) return null;

  const years = yearsWithData(data.contents, data.events);
  // Yılbaşında boş sayfa yerine son dolu yıl açılır
  const thisYear = new Date().getFullYear();
  const year = picked ?? latestYear(data.contents, data.events);
  const s = computeStats(year, data.contents, data.events, data.editions);
  // Yalnızca bölüm izlenmişse boş grafik yerine bölümler gösterilir
  const metric = mode ?? (s.episodes > 0 && s.monthly.every((m) => !m.done) ? 'episodes' : 'done');
  const hours = Math.round((s.filmMinutes + s.episodeMinutes) / 60);
  const cost = summarize(data.subs);
  const max = Math.max(1, ...s.monthly.map((m) => m[metric]));
  const gmax = Math.max(1, ...s.genres.map((g) => g.count));

  return (
    <section className="stack">
      <PageHeader title="İstatistik" back={{ to: '/profil', label: 'Geri' }} actions={
        <select className="pill-select" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Yıl">
          {years.map((y) => <option key={y}>{y}</option>)}
        </select>} />

      {picked === null && year < thisYear && <p className="small muted" style={{ margin: 0 }}>{thisYear} için henüz kayıt yok, {year} gösteriliyor.</p>}
      {picked === null && year === thisYear && new Date().getMonth() === 0 && years.includes(year - 1) && <button className="btn block" onClick={() => setYear(year - 1)}>{year - 1} yılına bak</button>}
      <div className="stats">
        <Tile n={s.books} label="kitap bitti" sub={s.pages ? `${s.pages.toLocaleString('tr-TR')} sayfa` : undefined} />
        <Tile n={s.films} label="film izlendi" />
        <Tile n={s.episodes} label="bölüm izlendi" />
        <Tile n={hours || '—'} label="saat izleme" />
        {s.documentaries > 0 && <Tile n={s.documentaries} label="belgesel" />}
        {s.articles > 0 && <Tile n={s.articles} label="makale" />}
        {s.podcasts > 0 && <Tile n={s.podcasts} label="podcast" />}
        {s.avgRating !== undefined && <Tile n={s.avgRating} label={`ortalama puan (${s.rated})`} />}
      </div>

      <div className="card">
        <div className="spread">
          <h2 style={{ margin: 0 }}>Aylara göre</h2>
          <div style={{ width: 200, marginBottom: -16 }}><Segmented label="Ölçü" value={metric} onChange={setMetric} options={{ done: 'Bitenler', episodes: 'Bölümler' }} /></div>
        </div>
        <div className="bars" role="img" aria-label={`${year} aylık ${metric === 'done' ? 'biten içerik' : 'izlenen bölüm'} sayısı`} onMouseLeave={() => setTip(null)}>
          {s.monthly.map((m) => (
            <button key={m.month} className="bar-col" onMouseEnter={() => setTip(m.month)} onFocus={() => setTip(m.month)} onClick={() => setTip(m.month)}
              aria-label={`${MONTHS[m.month]}: ${m[metric]}`}>
              {tip === m.month && <span className="bar-tip">{m[metric]}</span>}
              <span className="bar" style={{ height: `${(m[metric] / max) * 100}%` }} />
              <span className="bar-x">{MONTHS[m.month]}</span>
            </button>
          ))}
        </div>
        <details className="small"><summary className="muted">Tablo olarak gör</summary>
          <table className="tbl"><thead><tr><th>Ay</th><th>Biten</th><th>Bölüm</th></tr></thead>
            <tbody>{s.monthly.map((m) => <tr key={m.month}><td>{MONTHS[m.month]}</td><td>{m.done}</td><td>{m.episodes}</td></tr>)}</tbody></table>
        </details>
      </div>

      {s.genres.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>En çok türler</h2>
          <div className="hbars">
            {s.genres.map((g) => (
              <div key={g.name} className="hbar-row">
                <span className="small">{g.name}</span>
                <span className="hbar-track"><span className="hbar" style={{ width: `${(g.count / gmax) * 100}%` }} /></span>
                <span className="small muted">{g.count}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {s.topRated.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>En yüksek puanlılar</h2>
          <div className="list">
            {s.topRated.map((c) => (
              <Link key={c.id} to={`/arsiv/${c.id}`} className="spread" style={{ textDecoration: 'none', color: 'inherit' }}>
                <Title c={c} /><span className="badge gold">★ {c.rating}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {Object.keys(cost.byCurrency).length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Üyelik maliyeti</h2>
          {Object.entries(cost.byCurrency).map(([cur, v]) => (
            <p key={cur} style={{ margin: '4px 0' }}><b>{money(v * 12, cur)}</b> <span className="muted small">yıllık · {money(v, cur)}/ay</span></p>
          ))}
          {Object.keys(cost.byCurrency).length === 1 && hours > 0 && !cost.unknown && (() => {
            const [cur, v] = Object.entries(cost.byCurrency)[0];
            const months = year === new Date().getFullYear() ? new Date().getMonth() + 1 : 12;
            return <p className="small muted" style={{ margin: 0 }}>İzleme saati başına yaklaşık {money((v * months) / hours, cur)} (bugünkü üyeliklerle tahmini).</p>;
          })()}
          {cost.unknown > 0 && <p className="small muted" style={{ margin: 0 }}>{cost.unknown} üyeliğin ücreti bilinmiyor, hesaba katılmadı.</p>}
        </div>
      )}

      <p className="small muted">
        Yalnızca bitiş tarihi {year} olan içerikler sayılır.
        {s.noEndDate > 0 && ` ${s.noEndDate} tamamlanan içeriğin bitiş tarihi yok.`}
        {s.pagesUnknown > 0 && ` ${s.pagesUnknown} kitabın sayfa sayısı bilinmiyor.`}
        {s.episodeMinutesUnknown > 0 && ` ${s.episodeMinutesUnknown} bölümün süresi bilinmiyor.`}
      </p>
    </section>
  );
}

function Tile({ n, label, sub }: { n: number | string; label: string; sub?: string }) {
  return <div className="card stat"><div className="stat-n">{n}</div><div className="small muted">{label}</div>{sub && <div className="small">{sub}</div>}</div>;
}
