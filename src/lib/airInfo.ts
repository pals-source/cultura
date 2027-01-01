import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { epLabel } from '../db/content';
import { db } from '../db/db';
import type { Content } from '../db/types';
import { today } from './text';
import { firstUnwatchedAired } from './tmdb';

export interface AirInfo { newEp?: string; soon?: { label: string; date: string } }

export function useAirInfo(contents: Content[] | undefined) {
  const episodes = useLiveQuery(() => db.episodes.toArray(), []);
  const events = useLiveQuery(() => db.watchEvents.toArray(), []);
  /** Dizi başına: izlenmemiş yayınlanmış ilk bölüm ve yaklaşan bölüm */
  const airInfo = useMemo(() => {
    const m = new Map<string, AirInfo>();
    const watched = new Set((events ?? []).map((e) => e.episodeId));
    const byContent = new Map<string, { id: string; season: number; number: number }[]>();
    for (const e of episodes ?? []) { if (!byContent.has(e.contentId)) byContent.set(e.contentId, []); byContent.get(e.contentId)!.push(e); }
    const todayIso = today();
    for (const c of contents ?? []) {
      if (c.type !== 'series' || !c.airing) continue;
      const eps = byContent.get(c.id) ?? [];
      const started = eps.some((e) => watched.has(e.id));
      const first = started ? firstUnwatchedAired({ eps, watched }, c.airing.lastAired) : undefined;
      const n = c.airing.next;
      m.set(c.id, {
        newEp: first ? epLabel(first) : undefined,
        soon: n && n.date >= todayIso ? { label: `S${String(n.season).padStart(2, '0')}B${String(n.episode).padStart(2, '0')}`, date: n.date } : undefined,
      });
    }
    return m;
  }, [contents, episodes, events]);
  return airInfo;
}
