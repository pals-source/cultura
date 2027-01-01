import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../db/db';
import { searchBooks } from '../lib/books';
import { expandPost, guessTitles, isInstagram, isPodcast, MAX_SHOTS, urlOf, youtubeOf } from '../lib/post';
import { getScans, savePost, startScan } from '../lib/posts';
import { aiReady } from '../lib/server';
import { getTmdbKey, searchMedia } from '../lib/tmdb';
import { suggestionKey, type Suggestion } from '../lib/trends';
import { isTalk } from '../lib/talks';
import Icon from './Icon';
import { TALKS } from './Talk';
import { fromHit, SuggestionSheet } from './Suggest';
import { Row, Sheet } from './ui';
import { WorkRow } from './Works';

/** Adı bilinen ama türü bilinmeyen başlık için kitap, film ve dizi adayları. */
async function candidates(title: string): Promise<Suggestion[]> {
  const [m, b] = await Promise.allSettled([getTmdbKey().then((k) => (k ? searchMedia(title) : [])), searchBooks(title)]);
  return [
    ...(m.status === 'fulfilled' ? m.value.slice(0, 3).map(fromHit) : []),
    ...(b.status === 'fulfilled' ? b.value.slice(0, 2).map((h): Suggestion => ({ type: 'book', title: h.title, creator: h.authors.join(', ') || undefined, year: h.year, poster: h.cover })) : []),
  ];
}

/** "Gönderiden ekle" satırı; arkada süren incelemeyi de gösterir. */
export function PostRow({ onClick }: { onClick: () => void }) {
  const n = [...(useLiveQuery(getScans, [])?.values() ?? [])].filter((s) => !s.error).length;
  return <Row icon="share" tone="purple" title="Gönderiden ekle" sub={n ? `${n > 1 ? `${n} gönderi` : 'Gönderi'} inceleniyor…` : 'YouTube, podcast, Instagram ya da ekran görüntüsü'} onClick={onClick} />;
}

/** Gönderi ekleme sayfası. Kaydedince gönderinin kendi sayfasına geçer; inceleme orada sürer. */
export default function FromPost({ initial = '', talk, onClose, onSaved }: { initial?: string; /** YouTube ve podcast bölümünden açıldı */ talk?: boolean; onClose: () => void; onSaved?: () => void }) {
  const nav = useNavigate();
  const [text, setText] = useState(initial);
  const [images, setImages] = useState<File[]>([]);
  const [ai, setAi] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [names, setNames] = useState<string[]>([]);
  const [picked, setPicked] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState<Suggestion | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const shots = useMemo(() => images.map((f) => URL.createObjectURL(f)), [images]);
  useEffect(() => () => shots.forEach((u) => URL.revokeObjectURL(u)), [shots]);
  useEffect(() => { aiReady().then(setAi).catch(() => setAi(false)); }, []);
  const contents = useLiveQuery(() => db.contents.toArray(), []);
  const link = !!urlOf(text);

  async function save(scan: boolean) {
    setBusy(true); setErr('');
    try {
      const p = await savePost(text.trim());
      // Daha önce incelenmiş bağlantı yeniden incelenmez; sonucu hazır
      if (scan && (!p.items || images.length)) void startScan(p, images);
      (onSaved ?? onClose)();
      nav(`${isTalk(p) ? TALKS : '/kesfet/oneriler'}/${encodeURIComponent(p.id)}`);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  /** Yapay zekâ kapalıyken: tırnak içindeki ve listelenmiş adlar. */
  async function guess() {
    setBusy(true); setErr(''); setPicked([]);
    try {
      const g = guessTitles(await expandPost(text));
      setNames(g);
      if (!g.length) setErr(isInstagram(text) || youtubeOf(text) || isPodcast(text) ? 'Gönderinin içine bakabilmem için yapay zekânın açık olması gerekiyor.' : 'Metinde başlığa benzeyen bir şey bulamadım. Başlığı tırnak içine alıp yeniden dene.');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function lookup(n: string) {
    setBusy(true); setErr('');
    try { const c = await candidates(n); setPicked(c); if (!c.length) setErr(`“${n}” için sonuç bulunamadı.`); } finally { setBusy(false); }
  }
  const pick = (files: File[]) => setImages((l) => [...l, ...files.filter((f) => f.type.startsWith('image/'))].slice(0, MAX_SHOTS));

  return (
    <Sheet title={talk ? 'Video ya da podcast ekle' : 'Gönderi ekle'} onClose={onClose} className="tall">
      <div className="stack">
        <p className="muted" style={{ margin: 0 }}>{talk ? 'YouTube, Apple Podcasts ya da Spotify bölümünün bağlantısını yapıştır; özetini, bölümlerini ve püf noktalarını çıkarayım.' : 'YouTube, podcast ya da Instagram bağlantısını yapıştır, senin için inceleyeyim. Diğerlerinde ekran görüntüsü ekle ya da metni yapıştır.'}</p>
        <textarea value={text} rows={3} onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length && ai) { e.preventDefault(); pick(f); } }} onChange={(e) => setText(e.target.value)} aria-label="Gönderi bağlantısı ya da metni" placeholder={talk ? 'https://youtu.be/…' : 'https://www.instagram.com/p/…'} />
        {shots.length > 0 && <div className="shots">{shots.map((u, i) => (
          <div className="shot" key={u}><img src={u} alt={`${i + 1}. ekran görüntüsü`} /><button type="button" className="close-btn" aria-label={`${i + 1}. görüntüyü kaldır`} onClick={() => setImages((l) => l.filter((_, n) => n !== i))}><Icon name="close" size={14} /></button></div>
        ))}</div>}
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { pick([...(e.target.files ?? [])]); e.target.value = ''; }} />
        {ai && !talk && images.length < MAX_SHOTS && <button className="link" style={{ justifySelf: 'start' }} disabled={busy} onClick={() => file.current?.click()}>Ekran görüntüsü ekle</button>}
        <div className="stack" style={{ gap: 10 }}>
          <button className="btn primary block" disabled={busy || ai === null || (!text.trim() && !images.length)} onClick={() => (ai ? save(true) : guess())}>{ai === false ? (busy ? 'Bakıyorum…' : 'Önerileri bul') : 'Kaydet ve incele'}</button>
          {link && !images.length && <button className="btn block" disabled={busy} onClick={() => save(false)}>Şimdilik yalnızca kaydet</button>}
        </div>
        {ai === false && <p className="small muted" style={{ margin: 0 }}>Gönderileri incelemek için <Link to="/ayarlar/yapay-zeka" onClick={onSaved ?? onClose}>yapay zekâyı aç</Link>. Şimdilik listelenmiş ya da tırnak içindeki adları bulurum.</p>}
        {err && <p className="error" role="alert">{err}</p>}
        {names.length > 0 && (
          <div><h3 style={{ marginBottom: 8 }}>Hangisi?</h3>
            <div className="chips" style={{ flexWrap: 'wrap' }}>{names.map((n) => <button key={n} className="chip" onClick={() => lookup(n)}>{n}</button>)}</div></div>
        )}
        {picked.length > 0 && <div className="hits" style={{ marginTop: 0 }}>{picked.map((s) => <WorkRow key={suggestionKey(s)} s={s} contents={contents} onOpen={() => setOpen(s)} onError={setErr} />)}</div>}
      </div>
      {open && <SuggestionSheet s={open} onClose={() => setOpen(null)} />}
    </Sheet>
  );
}
