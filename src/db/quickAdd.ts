import { addSeason, createContent, fillWatched, saveEdition } from './content';
import type { BookFormat, Content, ContentType, Status } from './types';
import type { BookHit } from '../lib/books';
import type { MediaDetails } from '../lib/tmdb';
import { today } from '../lib/text';

export const findByTmdb = (contents: Content[], kind: 'movie' | 'tv', tmdbId: number) =>
  contents.find((c) => c.externalIds?.tmdb === `${kind}/${tmdbId}`);

export async function createFromMedia(d: MediaDetails, type: ContentType, status: Status = 'planned') {
  const id = await createContent({
    type, title: d.title, status, progress: 0, endDate: status === 'completed' ? today() : undefined,
    creator: d.creator, year: d.year, genre: d.genre, cast: d.cast, duration: d.duration,
    platform: d.providers.slice(0, 2).join(', ') || undefined,
    platformCheckedAt: today(),
    coverUrl: d.poster,
    externalIds: { tmdb: d.tmdbId },
    originalTitle: d.originalTitle,
    airing: d.airing,
  });
  if (type === 'series') for (const s of d.seasons) await addSeason(id, s.season, s.episodes);
  if (type === 'series' && status === 'completed') await fillWatched(id);
  return id;
}

export async function createFromBook(h: BookHit, format: BookFormat = 'physical', status: Status = 'planned') {
  const id = await createContent({
    type: 'book', title: h.title, status, progress: 0, endDate: status === 'completed' ? today() : undefined,
    creator: h.authors.join(', ') || undefined, year: h.year, genre: h.genre, coverUrl: h.cover,
    externalIds: h.isbn ? { isbn: h.isbn } : undefined,
  });
  if (h.isbn || h.pages) await saveEdition({ contentId: id, format, isbn: h.isbn, pagesTotal: h.pages, pagesRead: 0 });
  return id;
}
