import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CONTENT_TYPES } from '../db/types';
import { searchBooks } from '../lib/books';
import { expandPost, fromPostAI, guessTitles, urlOf } from '../lib/post';
import { aiReady } from '../lib/server';
import { getTmdbKey, searchMedia } from '../lib/tmdb';
import type { Suggestion } from '../lib/trends';
import Icon from './Icon';
import { fromHit, SuggestionSheet, useResolved } from './Suggest';
import { Poster, Sheet } from './ui';

/** Adı bilinen ama türü bilinmeyen başlık için kitap, film ve dizi adayları. */
async function candidates(title: string): Promise<Suggestion[]> {
  const [m, b] = await Promise.allSettled([getTmdbKey().then((k) => (k ? searchMedia(title) : [])), searchBooks(title)]);
  return [
    ...(m.status === 'fulfilled' ? m.value.slice(0, 3).map(fromHit) : []),
    ...(b.status === 'fulfilled' ? b.value.slice(0, 2).map((h): Suggestion => ({ type: 'book', title: h.title, creator: h.authors.join(', ') || undefined, year: h.year, poster: h.cover })) : []),
  ];
}

export default function FromPost({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const [ai, setAi] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [found, setFound] = useState<Suggestion[] | null>(null);
  const [names, setNames] = useState<string[] | null>(null);
  const [open, setOpen] = useState<Suggestion | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const shot = useMemo(() => (image ? URL.createObjectURL(image) : ''), [image]);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot); }, [shot]);
  useEffect(() => { aiReady().then(setAi).catch(() => setAi(false)); }, []);
  const items = useResolved(found ?? []);

  async function find() {
    setBusy(true); setErr(''); setFound(null); setNames(null);
    try {
      const body = urlOf(text) ? await expandPost(text) : text;
      if (ai) {
        const r = await fromPostAI(body, image ?? undefined);
        setFound(r);
        if (!r.length) setErr('Bu gönderide film, dizi ya da kitap adı bulamadım.');
      } else {
        const g = guessTitles(body);
        setNames(g);
        if (!g.length) setErr('Metinde başlığa benzeyen bir şey bulamadım. Başlığı tırnak içine alıp yeniden dene.');
      }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  async function lookup(n: string) {
    setBusy(true); setErr('');
    try { const c = await candidates(n); setFound(c); if (!c.length) setErr(`“${n}” için sonuç bulunamadı.`); } finally { setBusy(false); }
  }

  return (
    <Sheet title="Gönderiden ekle" onClose={onClose} className="tall">
      <div className="stack">
        <p className="muted" style={{ margin: 0 }}>Instagram, TikTok, X ya da YouTube'da gördüğün önerinin metnini, bağlantısını ya da ekran görüntüsünü buraya bırak.</p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} aria-label="Gönderi metni ya da bağlantısı" placeholder={'Örn.\n1. Past Lives\n2. “Kürk Mantolu Madonna”'} />
        {image && <div className="shot"><img src={shot} alt="Seçilen ekran görüntüsü" /><button type="button" className="close-btn" aria-label="Görüntüyü kaldır" onClick={() => setImage(null)}><Icon name="close" size={14} /></button></div>}
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { setImage(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        <div className="row">
          <button className="btn primary" style={{ flex: 1 }} disabled={busy || ai === null || (!text.trim() && !image)} onClick={find}>{busy ? 'Bakıyorum…' : 'Önerileri bul'}</button>
          {ai && <button className="btn" onClick={() => file.current?.click()}><Icon name="photo" size={20} />Görüntü</button>}
        </div>
        {ai === false && <p className="small muted" style={{ margin: 0 }}>Ekran görüntüsünden okumak ve düz metindeki adları tanımak için <Link to="/ayarlar" onClick={onClose}>yapay zekâyı aç</Link>. Şimdilik listelenmiş ya da tırnak içindeki adları bulurum. iPhone'da görüntüdeki yazıya basılı tutup kopyalayabilirsin.</p>}
        {err && <p className="error" role="alert">{err}</p>}
        {names && names.length > 0 && (
          <div><h3 style={{ marginBottom: 8 }}>Hangisi?</h3>
            <div className="chips" style={{ flexWrap: 'wrap' }}>{names.map((n) => <button key={n} className="chip" onClick={() => lookup(n)}>{n}</button>)}</div></div>
        )}
        {items.length > 0 && (
          <div className="hits">
            {items.map((s, i) => (
              <button key={i} className="hit" onClick={() => setOpen(s)}>
                <Poster src={s.poster} title={s.title} />
                <span className="hit-main"><b>{s.title}</b>{s.local && <span className="subtitle">{s.local}</span>}
                  <span className="small muted" style={{ display: 'block' }}>{[CONTENT_TYPES[s.type], s.creator, s.year].filter(Boolean).join(' · ')}</span></span>
                <span className="row-chev"><Icon name="chevron" size={16} /></span>
              </button>
            ))}
          </div>
        )}
      </div>
      {open && <SuggestionSheet s={open} onClose={() => setOpen(null)} />}
    </Sheet>
  );
}
