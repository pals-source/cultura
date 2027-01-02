import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../db/db';
import { findDuplicates, getApart, keepApart, mergeContents, richest } from '../db/duplicates';
import { CONTENT_TYPES, type Content } from '../db/types';
import { statusLabel } from '../lib/status';
import { displayTitle, formatDate } from '../lib/text';
import Icon from './Icon';
import { Poster, Row, Sheet } from './ui';

/** Arşivde aynı eser iki kez duruyorsa görünen satır ve birleştirme sayfası. */
export default function Duplicates({ contents }: { contents: Content[] }) {
  const apart = useLiveQuery(getApart, []);
  const [open, setOpen] = useState(false);
  const groups = apart ? findDuplicates(contents, apart) : [];
  if (!groups.length && !open) return null;
  return (
    <>
      {groups.length > 0 && <div className="group" style={{ marginBottom: 18 }}>
        <Row icon="library" tone="orange" title={groups.length === 1 ? `${displayTitle(groups[0][0]).main} arşivinde ${groups[0].length} kez var` : `${groups.length} içerik birden fazla kez eklenmiş`}
          sub="Tek kayıtta birleştir" onClick={() => setOpen(true)} />
      </div>}
      {open && <Sheet title="Çift kayıtlar" onClose={() => setOpen(false)}>
        <div className="stack">
          {groups.length === 0 ? <p className="muted" style={{ margin: 0 }}>Çift kayıt kalmadı.</p>
            : <p className="muted small" style={{ margin: 0 }}>Hangisi kalsın? Durumu ve puanı seçtiğinden gelir. Ötekindeki izlenen bölümler, notlar ve boş kalan bilgiler ona eklenir.</p>}
          {groups.map((g) => <Group key={g.map((c) => c.id).join()} g={g} />)}
        </div>
      </Sheet>}
    </>
  );
}

function Group({ g }: { g: Content[] }) {
  const ids = g.map((c) => c.id);
  const seen = useLiveQuery(async () => {
    const m = new Map<string, number>();
    for (const id of ids) m.set(id, new Set((await db.watchEvents.where('contentId').equals(id).toArray()).map((w) => w.episodeId)).size);
    return m;
  }, [ids.join()]);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!seen) return null;
  const keep = g.find((c) => c.id === picked) ?? richest(g, seen);
  const t = displayTitle(keep);

  async function merge() {
    if (!window.confirm(`“${t.main}” tek kayıtta birleştirilsin mi? Kalan kayıt “${statusLabel(keep)}” olacak. Bu işlem geri alınamaz.`)) return;
    setBusy(true); setErr('');
    try { await mergeContents(keep.id, ids.filter((id) => id !== keep.id)); } catch { setErr('Birleştirilemedi, kayıtlarına dokunulmadı. Yeniden dene.'); setBusy(false); }
  }
  return (
    <div className="card">
      <h3>{t.main}</h3>
      <div role="radiogroup" aria-label={`${t.main}: kalacak kayıt`} className="dup-list">
        {g.map((c) => {
          const n = seen.get(c.id) ?? 0;
          return (
            <button key={c.id} type="button" role="radio" aria-checked={c.id === keep.id} className="dup" onClick={() => setPicked(c.id)}>
              <Poster src={c.coverUrl} title={displayTitle(c).main} type={c.type} />
              <span className="row-main">
                <b>{[statusLabel(c), c.rating && `★ ${c.rating}`].filter(Boolean).join(' · ')}</b>
                <span className="row-sub">{[n > 0 ? `${n} bölüm izlendi` : c.status === 'in_progress' ? `%${c.progress}` : CONTENT_TYPES[c.type], c.notes && 'not var'].filter(Boolean).join(' · ')}</span>
                <span className="row-sub">{formatDate(c.createdAt)} eklendi</span>
              </span>
              <span className="dup-dot" aria-hidden>{c.id === keep.id && <Icon name="check" size={16} />}</span>
            </button>
          );
        })}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="stack" style={{ gap: 8 }}>
        <button className="btn primary block" disabled={busy} onClick={merge}>{busy ? 'Birleştiriliyor…' : 'Birleştir'}</button>
        <button className="btn block" disabled={busy} onClick={() => keepApart(ids)}>Bunlar ayrı, öyle kalsın</button>
      </div>
    </div>
  );
}
