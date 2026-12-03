import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../db/db';
import type { Knowledge } from '../db/types';
import { grade, isDue, localToday, newReview, type Grade } from '../lib/srs';

export const isCard = (k: Knowledge) => !!(k.question?.trim() && k.answer?.trim());

export function useDueCount() {
  return useLiveQuery(async () => {
    const [ks, rs] = await Promise.all([db.knowledge.toArray(), db.reviews.toArray()]);
    const m = new Map(rs.map((r) => [r.id, r]));
    const today = localToday();
    return ks.filter((k) => isCard(k) && isDue(m.get(k.id), today)).length;
  }, []) ?? 0;
}

const GRADES: { g: Grade; label: string }[] = [
  { g: 0, label: 'Bilemedim' }, { g: 1, label: 'Zorlandım' }, { g: 2, label: 'Bildim' }, { g: 3, label: 'Çok kolay' },
];

export default function ReviewSession() {
  const data = useLiveQuery(async () => ({ ks: await db.knowledge.toArray(), rs: await db.reviews.toArray() }), []);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const [session] = useState(() => Date.now()); // oturum boyunca sırayı sabitle

  const { due, total, upcoming } = useMemo(() => {
    if (!data) return { due: [], total: 0, upcoming: undefined as string | undefined };
    const m = new Map(data.rs.map((r) => [r.id, r]));
    const today = localToday();
    const cards = data.ks.filter(isCard);
    const due = cards.filter((k) => isDue(m.get(k.id), today))
      .sort((a, b) => (m.get(a.id)?.due ?? '').localeCompare(m.get(b.id)?.due ?? '') || a.id.localeCompare(b.id));
    const future = cards.map((k) => m.get(k.id)?.due).filter((d): d is string => !!d && d > today).sort();
    return { due, total: cards.length, upcoming: future[0] };
  }, [data, session]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return null;
  if (total === 0) return (
    <div className="card empty">
      Soru ve cevabı olan her bilgi notu bir karta dönüşür. Not eklerken “Soru” alanını doldur ya da bir içeriğin sayfasında kaydettiğin cevabı “Bilgi kartı yap” ile ekle.
    </div>
  );
  const card = due[0];
  if (!card) return (
    <div className="card">
      <b>{done ? `Tebrikler, ${done} kart tekrar edildi.` : 'Bugün tekrar edilecek kart yok.'}</b>
      <p className="small muted" style={{ marginBottom: 0 }}>
        Toplam {total} kart.{upcoming ? ` Sıradaki tekrar: ${new Date(upcoming + 'T00:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}.` : ''}
      </p>
    </div>
  );

  async function rate(g: Grade) {
    const r = (await db.reviews.get(card.id)) ?? newReview(card.id);
    await db.reviews.put(grade(r, g));
    setShown(false); setDone((n) => n + 1);
  }

  return (
    <div className="card stack">
      <div className="spread small muted"><span className="badge">{card.category}</span><span>{due.length} kart kaldı</span></div>
      <div style={{ fontSize: '1.15rem', fontWeight: 600 }}>{card.question}</div>
      {shown ? (
        <>
          <div style={{ whiteSpace: 'pre-wrap', borderTop: '1px solid var(--border)', paddingTop: 12 }}>{card.answer}</div>
          <div className="grades">
            {GRADES.map(({ g, label }) => <button key={g} className={'btn' + (g === 2 ? ' primary' : '')} onClick={() => rate(g)}>{label}</button>)}
          </div>
        </>
      ) : (
        <button className="btn primary" onClick={() => setShown(true)}>Cevabı göster</button>
      )}
    </div>
  );
}
