import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../db/db';
import { CONTENT_TYPES } from '../db/types';
import { searchBooks } from '../lib/books';
import { clearScan, expandPost, followScan, fromPostAI, getScan, guessTitles, isInstagram, MAX_SHOTS, saveScan, startScan, urlOf, youtubeOf } from '../lib/post';
import { aiReady } from '../lib/server';
import { getTmdbKey, searchMedia } from '../lib/tmdb';
import { resolveSuggestion, suggestionKey, type Suggestion } from '../lib/trends';
import Icon from './Icon';
import { addSuggestion, findOwned, fromHit, SuggestionSheet, useResolved } from './Suggest';
import { Poster, Row, Sheet } from './ui';

/** Adı bilinen ama türü bilinmeyen başlık için kitap, film ve dizi adayları. */
async function candidates(title: string): Promise<Suggestion[]> {
  const [m, b] = await Promise.allSettled([getTmdbKey().then((k) => (k ? searchMedia(title) : [])), searchBooks(title)]);
  return [
    ...(m.status === 'fulfilled' ? m.value.slice(0, 3).map(fromHit) : []),
    ...(b.status === 'fulfilled' ? b.value.slice(0, 2).map((h): Suggestion => ({ type: 'book', title: h.title, creator: h.authors.join(', ') || undefined, year: h.year, poster: h.cover })) : []),
  ];
}

/** "Gönderiden ekle" satırı; arkada süren ya da hazır olan incelemeyi de gösterir. */
export function PostRow({ onClick }: { onClick: () => void }) {
  const scan = useLiveQuery(getScan, []);
  const sub = scan?.status === 'running' ? 'Gönderi inceleniyor…'
    : scan?.status === 'done' ? `Son inceleme: ${scan.result!.items.length} öneri`
    : 'YouTube videosu, Instagram gönderisi ya da ekran görüntüsü';
  return <Row icon="share" tone="purple" title="Gönderiden ekle" sub={sub} onClick={onClick} />;
}

export default function FromPost({ initial = '', onClose }: { initial?: string; onClose: () => void }) {
  const [text, setText] = useState(initial);
  const [shotsPicked, setImages] = useState<File[]>([]);
  const images = shotsPicked;
  const [ai, setAi] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [picked, setPicked] = useState<Suggestion[] | null>(null);
  const [names, setNames] = useState<string[] | null>(null);
  const [open, setOpen] = useState<Suggestion | null>(null);
  const [adding, setAdding] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  const shots = useMemo(() => images.map((f) => URL.createObjectURL(f)), [images]);
  useEffect(() => () => shots.forEach((u) => URL.revokeObjectURL(u)), [shots]);
  useEffect(() => { aiReady().then(setAi).catch(() => setAi(false));
    // Yeni bağlantıyla gelindiyse eski sonuç önünü kapatmasın
    if (initial) void getScan().then((s) => { if (s && s.status !== 'running') return clearScan(); });
    void followScan();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const scan = useLiveQuery(getScan, []);
  const contents = useLiveQuery(() => db.contents.toArray(), []);
  const result = scan?.status === 'done' ? scan.result : undefined;
  const items = useResolved(picked ?? result?.items ?? []);
  const video = !!youtubeOf(text);
  const insta = isInstagram(text);
  // Bağlantı okunamadıysa son çare ekran görüntüsüdür
  const needShot = scan?.status === 'error' && isInstagram(scan.text) && !images.length && !text.trim();
  const linked = (video || insta) && !images.length;

  async function find(images: File[] = shotsPicked) {
    setBusy(true); setErr(''); setPicked(null); setNames(null);
    try {
      if (ai && linked) {
        // Uzun sürer; sunucuda ilerler, bu sayfa kapansa da sonuç saklanır
        void startScan(text.trim()).catch((e) => setErr((e as Error).message));
        setText('');
        return;
      }
      const body = await expandPost(text, images.length > 0);
      if (ai) {
        const r = await fromPostAI(body, images);
        await saveScan({ status: 'done', text: body, at: Date.now(), result: r });
        setText(''); setImages([]);
      } else {
        const g = guessTitles(body);
        setNames(g);
        if (!g.length) setErr(insta ? 'Gönderinin içine bakabilmem için yapay zekânın açık olması gerekiyor.' : video ? 'Videonun içine bakabilmem için yapay zekânın açık olması gerekiyor.' : 'Metinde başlığa benzeyen bir şey bulamadım. Başlığı tırnak içine alıp yeniden dene.');
      }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  function pick(files: File[]) {
    const next = [...images, ...files.filter((f) => f.type.startsWith('image/'))].slice(0, MAX_SHOTS);
    if (next.length === images.length) return;
    setImages(next);
    // Bağlantı zaten yapıştırılmışsa görüntüler son adımdır; ayrıca düğmeye bastırma
    if (needShot && ai) void find(next);
  }

  async function lookup(n: string) {
    setBusy(true); setErr('');
    try { const c = await candidates(n); setPicked(c); if (!c.length) setErr(`“${n}” için sonuç bulunamadı.`); } finally { setBusy(false); }
  }

  async function add(s: Suggestion) {
    const k = suggestionKey(s);
    setAdding((a) => [...a, k]); setErr('');
    try { await addSuggestion(await resolveSuggestion(s).catch(() => s), 'planned'); } catch (e) { setErr((e as Error).message); } finally { setAdding((a) => a.filter((x) => x !== k)); }
  }

  const reset = () => { void clearScan(); setPicked(null); setNames(null); setErr(''); };

  return (
    <Sheet title="Gönderiden ekle" onClose={onClose} className="tall">
      <div className="stack">
        {scan?.status === 'running' ? (
          <div className="card" role="status">
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><span className="spin" /><h3>{isInstagram(scan.text) ? 'Gönderi inceleniyor…' : 'Video izleniyor…'}</h3></div>
            <p className="muted small" style={{ margin: '6px 0 12px' }}>Uzunluğuna göre birkaç dakika sürebilir. Bu sayfayı kapatabilirsin; sonuç burada seni bekler.</p>
            <button className="btn" onClick={reset}>Vazgeç</button>
          </div>
        ) : result && !picked ? (
          <>
            {result.summary && <div className="card"><h3>Özet</h3><p className="prose" style={{ marginTop: 4 }}>{result.summary}</p></div>}
            {result.items.length ? <h3>{result.items.length} öneri bulundu</h3> : <p className="muted" style={{ margin: 0 }}>İçinde film, dizi ya da kitap adı bulamadım.</p>}
          </>
        ) : (
          <>
            <p className="muted" style={{ margin: 0 }}>YouTube ya da Instagram bağlantısını yapıştır, senin için inceleyeyim. Diğerlerinde ekran görüntüsü ekle ya da metni yapıştır.</p>
            <textarea value={text} onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length && ai) { e.preventDefault(); pick(f); } }} onChange={(e) => setText(e.target.value)} aria-label="Gönderi metni ya da bağlantısı" placeholder={'https://youtu.be/…\nya da\n1. Past Lives\n2. “Kürk Mantolu Madonna”'} />
            {shots.length > 0 && <div className="shots">{shots.map((u, i) => (
              <div className="shot" key={u}><img src={u} alt={`${i + 1}. ekran görüntüsü`} /><button type="button" className="close-btn" aria-label={`${i + 1}. görüntüyü kaldır`} onClick={() => setImages((l) => l.filter((_, n) => n !== i))}><Icon name="close" size={14} /></button></div>
            ))}</div>}
            <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { pick([...(e.target.files ?? [])]); e.target.value = ''; }} />
            {needShot && ai ? (
              <div className="card" role="status">
                <h3>Ekran görüntüsüyle devam et</h3>
                <p className="muted small" style={{ margin: '4px 0 12px' }}>Gönderideki sayfaların ya da açıklamanın ekran görüntüsünü al, hepsini birden seç (en çok {MAX_SHOTS}). Seçince öneriler kendiliğinden çıkar.</p>
                <button className="btn primary block" disabled={busy} onClick={() => file.current?.click()}><Icon name="photo" size={20} />Ekran görüntülerini seç</button>
              </div>
            ) : <div className="row">
              <button className="btn primary" style={{ flex: 1 }} disabled={busy || ai === null || (!text.trim() && !images.length)} onClick={() => find()}>{busy ? 'Bakıyorum…' : linked && ai ? (video ? 'Videoyu incele' : 'Gönderiyi incele') : 'Önerileri bul'}</button>
              {ai && <button className="btn" disabled={busy || images.length >= MAX_SHOTS} onClick={() => file.current?.click()}><Icon name="photo" size={20} />Görüntü</button>}
            </div>}
            {ai === false && <p className="small muted" style={{ margin: 0 }}>Videoları izlemek, ekran görüntüsünden okumak ve düz metindeki adları tanımak için <Link to="/ayarlar" onClick={onClose}>yapay zekâyı aç</Link>. Şimdilik listelenmiş ya da tırnak içindeki adları bulurum.</p>}
          </>
        )}
        {(err || scan?.error) && <p className="error" role="alert">{err || scan?.error}</p>}
        {names && names.length > 0 && (
          <div><h3 style={{ marginBottom: 8 }}>Hangisi?</h3>
            <div className="chips" style={{ flexWrap: 'wrap' }}>{names.map((n) => <button key={n} className="chip" onClick={() => lookup(n)}>{n}</button>)}</div></div>
        )}
        {items.length > 0 && (
          <div className="hits" style={{ marginTop: 0 }}>
            {items.map((s) => {
              const k = suggestionKey(s), owned = findOwned(contents, s), wait = adding.includes(k);
              return (
                <div key={k} className="hit split">
                  <button type="button" className="hit-open" onClick={() => setOpen(s)}>
                    <Poster src={s.poster} title={s.title} />
                    <span className="hit-main"><b>{s.title}</b>{s.local && s.local !== s.title && <span className="subtitle">{s.local}</span>}
                      <span className="small muted" style={{ display: 'block' }}>{[CONTENT_TYPES[s.type], s.creator, s.year].filter(Boolean).join(' · ')}</span></span>
                  </button>
                  <button type="button" className="add-plus" disabled={!!owned || wait} onClick={() => add(s)} aria-label={owned ? `${s.title} arşivinde` : `${s.title} listeme ekle`}>
                    {wait ? <span className="spin" /> : <Icon name={owned ? 'check' : 'plus'} size={18} />}</button>
                </div>
              );
            })}
          </div>
        )}
        {(result || picked) && scan?.status !== 'running' && <button className="btn block" onClick={reset}>Yeni gönderi incele</button>}
      </div>
      {open && <SuggestionSheet s={open} onClose={() => setOpen(null)} />}
    </Sheet>
  );
}
