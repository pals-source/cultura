import { useCallback, useState } from 'react';
import { searchBooks, type BookHit } from '../lib/books';
import Scanner from './Scanner';

export default function BookLookup({ onPick }: { onPick: (h: BookHit) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<BookHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [scan, setScan] = useState(false);

  const run = useCallback(async (query: string) => {
    if (!query.trim()) return;
    setBusy(true); setErr(''); setHits(null);
    try {
      const r = await searchBooks(query);
      setHits(r);
      if (r.length === 0) setErr('Sonuç bulunamadı. Bilgileri elle girebilirsin.');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }, []);

  const onScan = useCallback((isbn: string) => { setScan(false); setQ(isbn); run(isbn); }, [run]);

  return (
    <div className="lookup field wide">
      <span>Kitabı bul (başlık, yazar ya da ISBN)</span>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Örn. Tutunamayanlar"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); run(q); } }} enterKeyHint="search" />
        <button type="button" className="btn" onClick={() => run(q)} disabled={busy}>{busy ? '…' : 'Ara'}</button>
        <button type="button" className="btn" onClick={() => setScan(true)} aria-label="Barkod tara">Tara</button>
      </div>
      {err && <p className="small muted" style={{ margin: '4px 0 0' }}>{err}</p>}
      {hits && hits.length > 0 && (
        <div className="hits" role="listbox">
          {hits.map((h, i) => (
            <button type="button" key={i} className="hit" onClick={() => { onPick(h); setHits(null); setQ(''); }}>
              {h.cover ? <img src={h.cover} alt="" loading="lazy" /> : <span className="cover-ph" />}
              <span>
                <b>{h.title}</b>
                <span className="small muted" style={{ display: 'block' }}>
                  {[h.authors.join(', '), h.year, h.pages && `${h.pages} s.`, h.publisher].filter(Boolean).join(' · ')}
                </span>
                <span className="small muted">{h.source}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {scan && <Scanner onResult={onScan} onClose={() => setScan(false)} />}
    </div>
  );
}
