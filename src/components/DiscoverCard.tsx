import { useEffect, useState } from 'react';
import { db, newId, now } from '../db/db';
import { dayTitle, getDiscover, type Article, type DayEvent, type Discover } from '../lib/discover';

export default function DiscoverCard() {
  const [d, setD] = useState<Discover | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);

  useEffect(() => { getDiscover().then(setD).catch(() => {}); }, []);
  if (!d || (!d.events.length && !d.article)) return null;

  const day = dayTitle(new Date(d.date + 'T00:00:00'));
  const dayUrl = `https://tr.wikipedia.org/wiki/${encodeURIComponent(day.replace(' ', '_'))}`;

  async function save(key: string, k: { title: string; category: string; question?: string; answer: string; source: string }) {
    const t = now();
    await db.knowledge.add({
      id: newId(), title: k.title, category: k.category, question: k.question, answer: k.answer,
      sources: [k.source], tags: ['keşif'], relatedContentIds: [], createdAt: t, updatedAt: t,
    });
    setSaved((s) => new Set(s).add(key));
  }
  const saveEvent = (e: DayEvent) => save(`e${e.year}`, {
    title: `${day} ${e.year}`, category: 'Tarih', question: `${day} ${e.year} tarihinde ne oldu?`, answer: e.text, source: dayUrl,
  });
  const saveArticle = (a: Article) => save('a', { title: a.title, category: 'Diğer', answer: a.extract, source: a.url });

  return (
    <div className="card stack">
      {d.events.length > 0 && (
        <div>
          <div className="spread"><h2 style={{ margin: 0 }}>Tarihte bugün</h2><span className="small muted">{day}</span></div>
          <ul className="events">
            {d.events.map((e) => (
              <li key={e.year + e.text}>
                <b>{e.year}</b>
                <span>{e.text}</span>
                <button className="btn ghost small" aria-label="Bilgi'ye kaydet" disabled={saved.has(`e${e.year}`)} onClick={() => saveEvent(e)}>
                  {saved.has(`e${e.year}`) ? '✓' : '+'}
                </button>
              </li>
            ))}
          </ul>
          {d.births.length > 0 && (
            <p className="small muted" style={{ margin: 0 }}>Doğanlar: {d.births.map((b) => `${b.text.split(',')[0]} (${b.year})`).join(', ')}</p>
          )}
        </div>
      )}
      {d.article && (
        <div style={{ borderTop: d.events.length ? '1px solid var(--border)' : undefined, paddingTop: d.events.length ? 12 : 0 }}>
          <div className="small muted">Günün maddesi</div>
          <div style={{ display: 'flex', gap: 12, marginTop: 4 }}>
            {d.article.thumb && <img className="thumb" style={{ width: 64 }} src={d.article.thumb} alt="" loading="lazy" />}
            <div style={{ minWidth: 0 }}>
              <b>{d.article.title}</b>
              <p className={open ? '' : 'clamp4'} style={{ margin: '4px 0' }} onClick={() => setOpen(!open)}>{d.article.extract}</p>
            </div>
          </div>
          <div className="row">
            <a className="btn" href={d.article.url} target="_blank" rel="noreferrer">Devamını oku ↗</a>
            <button className="btn" disabled={saved.has('a')} onClick={() => saveArticle(d.article!)}>{saved.has('a') ? 'Kaydedildi ✓' : "Bilgi'ye kaydet"}</button>
          </div>
        </div>
      )}
      <p className="small muted" style={{ margin: 0 }}>Kaynak: Vikipedi · {new Date(d.fetchedAt).toLocaleDateString('tr-TR')}. Hatalı bilgi görürsen Vikipedi'de düzeltebilirsin.</p>
    </div>
  );
}
