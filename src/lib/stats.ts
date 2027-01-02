import type { BookEdition, Content, Subscription, WatchEvent } from '../db/types';
import { summarize } from './money';
import { today } from './text';

export interface YearStats {
  year: number;
  books: number; pages: number; pagesUnknown: number;
  films: number; filmMinutes: number;
  documentaries: number; articles: number; podcasts: number;
  episodes: number; episodeMinutes: number; episodeMinutesUnknown: number;
  noEndDate: number;
  monthly: { month: number; done: number; episodes: number }[];
  genres: { name: string; count: number }[];
  avgRating?: number; rated: number;
  topRated: Content[];
}

/** İzleme kaydı UTC zaman damgasıdır, bitiş tarihi düz gündür; ikisi de cihazın gününe göre okunur. Tarihi bilinmeyen kayıt boştur. */
const yearOf = (iso?: string) => (iso ? Number((iso.length === 10 ? iso : today(new Date(iso))).slice(0, 4)) : undefined);

export function yearsWithData(contents: Content[], events: WatchEvent[]): number[] {
  const ys = new Set<number>([new Date().getFullYear()]);
  for (const c of contents) if (c.status === 'completed' && c.endDate) ys.add(yearOf(c.endDate)!);
  for (const e of events) if (e.date) ys.add(yearOf(e.date)!);
  return [...ys].sort((a, b) => b - a);
}

/** Kaydı olan en yeni yıl; hiç kayıt yoksa bu yıl. */
export function latestYear(contents: Content[], events: WatchEvent[]): number {
  const now = new Date().getFullYear();
  const has = (y: number) => contents.some((c) => c.status === 'completed' && c.type !== 'series' && yearOf(c.endDate) === y) || events.some((e) => yearOf(e.date) === y);
  return yearsWithData(contents, events).find((y) => y <= now && has(y)) ?? now;
}

export function computeStats(year: number, contents: Content[], events: WatchEvent[], editions: BookEdition[]): YearStats {
  const done = contents.filter((c) => c.status === 'completed' && c.type !== 'series' && yearOf(c.endDate) === year);
  const ev = events.filter((e) => yearOf(e.date) === year);
  const byType = (t: Content['type']) => done.filter((c) => c.type === t);
  const books = byType('book');
  let pages = 0, pagesUnknown = 0;
  for (const b of books) {
    const p = Math.max(0, ...editions.filter((e) => e.contentId === b.id).map((e) => e.pagesTotal ?? 0));
    if (p) pages += p; else pagesUnknown++;
  }
  const films = byType('film');
  const monthly = Array.from({ length: 12 }, (_, m) => ({
    month: m,
    done: done.filter((c) => Number(c.endDate!.slice(5, 7)) === m + 1).length,
    episodes: ev.filter((e) => new Date(e.date).getMonth() === m).length,
  }));
  const g = new Map<string, number>();
  for (const c of [...done, ...contents.filter((c) => c.type === 'series' && ev.some((e) => e.contentId === c.id))])
    for (const name of (c.genre ?? '').split(',').map((x) => x.trim()).filter(Boolean)) g.set(name, (g.get(name) ?? 0) + 1);
  const ratedItems = [...done, ...contents.filter((c) => c.type === 'series' && c.status === 'completed' && yearOf(c.endDate ?? c.updatedAt) === year)].filter((c) => c.rating);
  return {
    year,
    books: books.length, pages, pagesUnknown,
    films: films.length, filmMinutes: films.reduce((a, c) => a + (c.duration ?? 0), 0),
    documentaries: byType('documentary').length, articles: byType('article').length, podcasts: byType('podcast').length,
    episodes: ev.length, episodeMinutes: ev.reduce((a, e) => a + (e.minutes ?? 0), 0), episodeMinutesUnknown: ev.filter((e) => !e.minutes).length,
    noEndDate: contents.filter((c) => c.status === 'completed' && c.type !== 'series' && !c.endDate).length,
    monthly,
    genres: [...g.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 6),
    avgRating: ratedItems.length ? Math.round((ratedItems.reduce((a, c) => a + c.rating!, 0) / ratedItems.length) * 10) / 10 : undefined,
    rated: ratedItems.length,
    topRated: [...ratedItems].sort((a, b) => b.rating! - a.rating!).slice(0, 5),
  };
}

export function costPerHour(subs: Subscription[], watchedMinutes: number) {
  const s = summarize(subs);
  const cur = Object.keys(s.byCurrency);
  if (cur.length !== 1 || !watchedMinutes || s.unknown) return undefined;
  return { currency: cur[0], monthly: s.byCurrency[cur[0]] };
}
