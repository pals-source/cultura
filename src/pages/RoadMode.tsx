import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { isCard } from '../components/Review';
import { db } from '../db/db';
import { getDiscover } from '../lib/discover';
import { chunk, speak, speechSupported, type Track } from '../lib/speech';
import { isDue, localToday } from '../lib/srs';

type Source = 'cards' | 'answers' | 'discover';
const SOURCES: Record<Source, string> = { cards: 'Bilgi kartları', answers: 'Kayıtlı cevaplar', discover: 'Günün keşfi' };

async function loadTracks(src: Source): Promise<Track[]> {
  if (src === 'cards') {
    const [ks, rs] = await Promise.all([db.knowledge.toArray(), db.reviews.toArray()]);
    const m = new Map(rs.map((r) => [r.id, r]));
    const cards = ks.filter(isCard);
    const due = cards.filter((k) => isDue(m.get(k.id), localToday()));
    return (due.length ? due : cards).slice(0, 30).map((k) => ({
      kind: 'Kart', title: k.question!, parts: [{ text: k.question!, pauseAfter: 4000 }, ...chunk(k.answer!).map((t) => ({ text: t }))],
    }));
  }
  if (src === 'answers') {
    const [as, cs] = await Promise.all([db.answers.orderBy('createdAt').reverse().limit(20).toArray(), db.contents.toArray()]);
    return as.map((a) => {
      const c = cs.find((x) => x.id === a.contentId);
      return { kind: c?.title ?? 'Cevap', title: a.question, parts: [{ text: `${c ? c.title + '. ' : ''}${a.question}`, pauseAfter: 800 }, ...chunk(a.answer).map((t) => ({ text: t }))] };
    });
  }
  const d = await getDiscover();
  const out: Track[] = [];
  if (d.events.length) out.push({ kind: 'Tarihte bugün', title: 'Tarihte bugün', parts: d.events.map((e) => ({ text: `${e.year} yılında: ${e.text}`, pauseAfter: 700 })) });
  if (d.article) out.push({ kind: 'Günün maddesi', title: d.article.title, parts: [{ text: d.article.title, pauseAfter: 600 }, ...chunk(d.article.extract).map((t) => ({ text: t }))] });
  return out;
}

export default function RoadMode() {
  const [src, setSrc] = useState<Source>('cards');
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [i, setI] = useState(0);
  const [part, setPart] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const stopRef = useRef<() => void>(() => {});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lock = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => { stop(); setTracks(null); setI(0); setPart(0); loadTracks(src).then(setTracks).catch(() => setTracks([])); }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Ekranın kapanmaması için (iOS 16.4+)
  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    if (playing && nav.wakeLock) nav.wakeLock.request('screen').then((l) => { lock.current = l; }).catch(() => {});
    if (!playing) { lock.current?.release().catch(() => {}); lock.current = null; }
  }, [playing]);

  const track = tracks?.[i];

  useEffect(() => {
    if (!playing || !track) return;
    const p = track.parts[part];
    if (!p) { // parça bitti → sonraki
      if (i + 1 < (tracks?.length ?? 0)) { timer.current = setTimeout(() => { setI(i + 1); setPart(0); }, 1200); }
      else setPlaying(false);
      return;
    }
    stopRef.current = speak(p.text, rate, () => { timer.current = setTimeout(() => setPart((x) => x + 1), p.pauseAfter ?? 250); });
    return () => { clearTimeout(timer.current); stopRef.current(); };
  }, [playing, i, part, track, rate, tracks]);

  function stop() { setPlaying(false); clearTimeout(timer.current); stopRef.current(); }
  const go = (d: number) => { stopRef.current(); clearTimeout(timer.current); setI((x) => Math.max(0, Math.min((tracks?.length ?? 1) - 1, x + d))); setPart(0); };
  const progress = useMemo(() => (track ? Math.round((Math.min(part, track.parts.length) / track.parts.length) * 100) : 0), [track, part]);

  if (!speechSupported()) return <section><h1>Yol modu</h1><p>Bu tarayıcı sesli okumayı desteklemiyor.</p></section>;

  return (
    <section className="stack road">
      <Link to="/" className="back">‹ Ana sayfa</Link>
      <h1 style={{ margin: 0 }}>Yol modu</h1>
      <div className="chips">
        {(Object.keys(SOURCES) as Source[]).map((s) => (
          <button key={s} className={'chip' + (src === s ? ' on' : '')} onClick={() => setSrc(s)}>{SOURCES[s]}</button>
        ))}
      </div>
      <div className="card road-now">
        {tracks === null ? <p className="muted">Hazırlanıyor…</p> : !track ? (
          <p className="muted">Burada dinlenecek bir şey yok. {src === 'cards' ? 'Önce soru–cevaplı bilgi notları ekle.' : src === 'answers' ? 'Önce bir içerik için soru sorup cevabı kaydet.' : 'İnternet bağlantısı gerekli.'}</p>
        ) : (
          <>
            <div className="small muted">{track.kind} · {i + 1}/{tracks.length}</div>
            <div className="road-title">{track.title}</div>
            <div className="progress"><div style={{ width: `${progress}%` }} /></div>
          </>
        )}
      </div>
      <div className="road-controls">
        <button className="btn road-btn" onClick={() => go(-1)} disabled={!track || i === 0} aria-label="Önceki">⏮</button>
        <button className="btn primary road-btn big" disabled={!track} onClick={() => (playing ? stop() : setPlaying(true))} aria-label={playing ? 'Durdur' : 'Oynat'}>
          {playing ? '❚❚' : '▶'}
        </button>
        <button className="btn road-btn" onClick={() => go(1)} disabled={!track || i + 1 >= (tracks?.length ?? 0)} aria-label="Sonraki">⏭</button>
      </div>
      <label className="row small" style={{ justifyContent: 'center' }}>
        Hız
        <select style={{ width: 'auto' }} value={rate} onChange={(e) => setRate(Number(e.target.value))}>
          {[0.8, 0.9, 1, 1.1, 1.25].map((r) => <option key={r} value={r}>{r}×</option>)}
        </select>
      </label>
      <p className="small muted">Bir kez Oynat'a bas, sonrası kendiliğinden ilerler; ekranı izlemen gerekmez. Ekran açık kalır, telefonu kilitlersen okuma durabilir. Sürüş sırasında telefonla etkileşime girme.</p>
    </section>
  );
}
