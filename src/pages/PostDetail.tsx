import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { listId, saveList } from '../components/Collections';
import Icon from '../components/Icon';
import { findOwned, SuggestionSheet, useResolved } from '../components/Suggest';
import { confirmDelete, IconButton, More, PageHeader } from '../components/ui';
import { addPlanned, WorkRow } from '../components/Works';
import { db } from '../db/db';
import { MAX_SHOTS } from '../lib/post';
import { cancelScan, deletePost, getScan, postTitle, removeItem, SOURCES, startScan } from '../lib/posts';
import { formatDate, today } from '../lib/text';
import type { Suggestion } from '../lib/trends';
import { TalkSections, TALKS, TALKS_LABEL } from '../components/Talk';
import { formatMinutes, isTalk, openLabel } from '../lib/talks';
import { Thumb } from './Suggestions';

/** Gönderinin özeti ve içindeki öneriler. */
export default function PostDetail({ talk }: { talk?: boolean }) {
  const id = useParams().id!;
  const nav = useNavigate();
  const p = useLiveQuery(async () => (await db.posts.get(id)) ?? null, [id]);
  const scan = useLiveQuery(() => getScan(id), [id]);
  const list = useLiveQuery(() => db.collections.get(listId(id)), [id]);
  const contents = useLiveQuery(() => db.contents.toArray(), []);
  const items = useResolved(p?.items ?? [], true);
  const [open, setOpen] = useState<Suggestion | null>(null);
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const back = talk ? { to: TALKS, label: TALKS_LABEL } : { to: '/kesfet/oneriler', label: 'Öneriler' };
  if (!p) return <><PageHeader title={p === null ? 'Gönderi bulunamadı' : ' '} back={back} /></>;

  const running = !!scan && !scan.error;
  const missing = contents ? items.filter((s) => !findOwned(contents, s)) : [];
  const day = today(new Date(p.createdAt));

  async function addAll() {
    setErr('');
    const failed: string[] = [];
    const ids: string[] = [];
    for (let i = 0; i < items.length; i++) {
      setLeft(items.length - i);
      const owned = findOwned(contents, items[i]);
      try { ids.push(owned ? owned.id : await addPlanned(items[i])); } catch { failed.push(items[i].title); }
    }
    if (ids.length) await saveList(listId(p!.id), postTitle(p!), ids);
    setLeft(0);
    if (failed.length) setErr(`Eklenemedi: ${failed.join(', ')}. Yeniden dene.`);
  }
  const shots = (files: File[]) => { const l = files.filter((f) => f.type.startsWith('image/')).slice(0, MAX_SHOTS); if (l.length) void startScan(p!, l); };
  const pickShots = <button className="btn block" onClick={() => file.current?.click()}><Icon name="photo" size={20} />Ekran görüntülerini seç</button>;

  return (
    <>
      <PageHeader title={postTitle(p)} back={back} actions={<IconButton icon="trash" label="Gönderiyi sil" onClick={() => { if (confirmDelete('Gönderi ve önerileri')) { void deletePost(p.id); nav(talk ? TALKS : '/kesfet/oneriler?g=gonderiler', { replace: true }); } }} />} />
      <div className="stack post-page">
        <div className="stack">
        <p className="muted small" style={{ margin: '-6px 0 0' }}>{[p.channel ?? SOURCES[p.source], p.minutes && formatMinutes(p.minutes), p.topic].filter(Boolean).join(' · ')} ·  {day === today() ? 'bugün' : formatDate(day)} eklendi</p>
        {p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="post-cover-link" aria-label={openLabel(p)}><Thumb p={p} className={'thumb big' + (p.source === 'podcast' ? ' square' : '')} />{p.source === 'youtube' ? <span className="post-open"><Icon name="play" size={24} /></span> : p.source !== 'podcast' && <span className="post-open pill">Gönderiyi aç</span>}</a> : p.thumb && <Thumb p={p} className="thumb big" />}

        {p.url && isTalk(p) && <a className="btn primary block" href={p.url} target="_blank" rel="noreferrer"><Icon name={p.source === 'podcast' ? 'headphones' : 'play'} size={20} />{openLabel(p)}</a>}
        </div>
        <div className="stack">
        {running ? (
          <div className="card" role="status">
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><span className="spin" /><h3>{p.source === 'youtube' ? 'Video izleniyor…' : p.source === 'podcast' ? 'Bölüm dinleniyor…' : 'Gönderi inceleniyor…'}</h3></div>
            <p className="muted small" style={{ margin: '6px 0 12px' }}>{scan.sending || !scan.job ? 'Gönderiliyor, birkaç saniye uygulamayı kapatma.' : `${isTalk(p) ? 'Uzunluğuna göre birkaç dakika sürebilir. ' : ''}Uygulamayı kapatabilirsin; sonuç burada seni bekler.`}</p>
            <button className="btn" onClick={() => cancelScan(p.id)}>Vazgeç</button>
          </div>
        ) : scan?.error ? (
          <div className="card" role="alert">
            <h3>İncelenemedi</h3>
            <p className="muted small" style={{ margin: '4px 0 12px' }}>{scan.error}</p>
            <div className="stack">
              {(p.url || p.text) && <button className="btn primary block" onClick={() => startScan(p)}>Yeniden dene</button>}
              {!isTalk(p) && pickShots}
            </div>
          </div>
        ) : !p.items && (
          <div className="card">
            <h3>Henüz incelenmedi</h3>
            <p className="muted small" style={{ margin: '4px 0 12px' }}>İncelersen özetini ve içinde geçen film, dizi ve kitapları çıkarırım.</p>
            <button className="btn primary block" onClick={() => startScan(p)}>Şimdi incele</button>
          </div>
        )}
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { shots([...(e.target.files ?? [])]); e.target.value = ''; }} />

        {p.summary && <div className="card"><h3>Özet</h3><More text={p.summary} lines={6} /></div>}
        {p.detail && <TalkSections p={p} d={p.detail} />}
        {p.items && !(p.summary && !p.items.length && (p.source === 'podcast' || p.source === 'youtube')) && (
          <section>
            <div className="section-head"><h2>{p.items.length ? `${p.items.length} öneri` : 'Öneri bulunamadı'}</h2>
              </div>
            {items.length > 1 && (list && !missing.length && !left
              ? <Link className="btn block" style={{ marginBottom: 12 }} to={`/arsiv?liste=${encodeURIComponent(list.id)}`}><Icon name="library" size={20} />Arşivdeki listeyi aç</Link>
              : <button className="btn primary block" style={{ marginBottom: 12 }} disabled={left > 0 || !contents} onClick={addAll}><Icon name="plus" size={20} />{left ? `Ekleniyor, ${left} kaldı…` : 'Liste olarak ekle'}</button>)}
            {err && <p className="error" role="alert">{err}</p>}
            {!p.items.length && <p className="muted" style={{ marginTop: 0 }}>İçinde film, dizi ya da kitap adı bulamadım.</p>}
            <div className="hits" style={{ marginTop: 0 }}>
              {items.map((s) => <WorkRow key={`${s.type}${s.title}${s.year ?? ''}${s.creator ?? ''}`} s={s} contents={contents} onOpen={() => setOpen(s)} onError={setErr} />)}
            </div>
            
          </section>
        )}
        {p.items && (p.url || p.text) && !running && <button className="btn block" onClick={() => startScan(p)}><Icon name="refresh" size={20} />{isTalk(p) && !p.detail ? 'Bölümleri ve püf noktalarını çıkar' : 'Yeniden incele'}</button>}
        </div>
      </div>
      {open && <SuggestionSheet s={open} source={p.url ? { name: SOURCES[p.source], url: p.url } : undefined} onRemove={() => void removeItem(p, open)} onClose={() => setOpen(null)} />}
    </>
  );
}
