import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type ReactNode } from 'react';
import { db } from '../db/db';
import { CONTENT_TYPES, type Content } from '../db/types';
import { collectWorks } from '../lib/posts';
import { resolveSuggestion, type Suggestion } from '../lib/trends';
import Icon from './Icon';
import { addSuggestion, findOwned } from './Suggest';
import { Poster } from './ui';

/** Gösterilecek gönderiler; yalnızca Kaydet'i ilgilendirenler dışarıda kalır. */
export const usePosts = () => useLiveQuery(() => db.posts.orderBy('createdAt').reverse().filter((p) => !p.aside).toArray(), []);
export function useWorks() {
  const posts = usePosts();
  return useMemo(() => posts && collectWorks(posts), [posts]);
}

/** Öneriyi izleyeceklerin/okuyacakların arasına ekler. */
export const addPlanned = async (s: Suggestion) => addSuggestion(await resolveSuggestion(s).catch(() => s), 'planned');

/** Kapak, ad ve tek dokunuşla ekleme düğmesi olan satır. */
export function WorkRow({ s, contents, extra, onOpen, onError }: { s: Suggestion; contents?: Content[]; extra?: ReactNode; onOpen: () => void; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const owned = findOwned(contents, s);
  async function add() {
    setBusy(true); onError('');
    try { await addPlanned(s); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="hit split">
      <button type="button" className="hit-open" onClick={onOpen}>
        <Poster src={s.poster} title={s.title} />
        <span className="hit-main"><b>{s.title}</b>{s.local && s.local !== s.title && <span className="subtitle">{s.local}</span>}
          <span className="small muted" style={{ display: 'block' }}>{[CONTENT_TYPES[s.type], s.creator, s.year].filter(Boolean).join(' · ')}</span>{extra}</span>
      </button>
      <button type="button" className="add-plus" disabled={!contents || !!owned || busy} onClick={add} aria-label={owned ? `${s.title} arşivinde` : `${s.title} listeme ekle`}>
        {busy ? <span className="spin" /> : <Icon name={owned ? 'check' : 'plus'} size={18} />}</button>
    </div>
  );
}
