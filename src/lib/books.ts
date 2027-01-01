/* Kitap bilgisi: Google Books + Open Library (anahtarsız, ücretsiz). */

import { timeout } from './text';

export interface BookHit {
  title: string;
  authors: string[];
  year?: number;
  pages?: number;
  isbn?: string;
  cover?: string;
  publisher?: string;
  genre?: string;
  source: 'Google Books' | 'Open Library';
}

export function cleanIsbn(s: string): string | null {
  const d = s.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{13}$/.test(d) && (d.startsWith('978') || d.startsWith('979'))) return d;
  if (/^\d{9}[\dX]$/.test(d)) return d;
  return null;
}

const https = (u?: string) => u?.replace(/^http:/, 'https:');
const yearOf = (s?: string | number) => {
  const m = String(s ?? '').match(/\d{4}/);
  return m ? Number(m[0]) : undefined;
};

/* ---------- Google Books ---------- */
interface GVolume {
  volumeInfo?: {
    title?: string; subtitle?: string; authors?: string[]; publishedDate?: string; pageCount?: number;
    publisher?: string; categories?: string[];
    industryIdentifiers?: { type: string; identifier: string }[];
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
  };
}
export function mapGoogle(json: { items?: GVolume[] }): BookHit[] {
  return (json.items ?? []).flatMap((it) => {
    const v = it.volumeInfo;
    if (!v?.title) return [];
    const ids = v.industryIdentifiers ?? [];
    const isbn = ids.find((i) => i.type === 'ISBN_13')?.identifier ?? ids.find((i) => i.type === 'ISBN_10')?.identifier;
    return [{
      title: v.subtitle ? `${v.title}: ${v.subtitle}` : v.title,
      authors: v.authors ?? [],
      year: yearOf(v.publishedDate),
      pages: v.pageCount || undefined,
      isbn,
      cover: https(v.imageLinks?.thumbnail ?? v.imageLinks?.smallThumbnail)?.replace('&edge=curl', ''),
      publisher: v.publisher,
      genre: v.categories?.[0],
      source: 'Google Books' as const,
    }];
  });
}

/* ---------- Open Library ---------- */
interface OLDoc {
  title?: string; author_name?: string[]; first_publish_year?: number; isbn?: string[];
  cover_i?: number; number_of_pages_median?: number; publisher?: string[]; subject?: string[];
}
export function mapOpenLibrary(json: { docs?: OLDoc[] }, isbn?: string): BookHit[] {
  return (json.docs ?? []).flatMap((d) => {
    if (!d.title) return [];
    const i = isbn ?? d.isbn?.find((x) => x.length === 13) ?? d.isbn?.[0];
    return [{
      title: d.title,
      authors: d.author_name ?? [],
      year: d.first_publish_year,
      pages: d.number_of_pages_median,
      isbn: i,
      cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : undefined,
      publisher: d.publisher?.[0],
      genre: d.subject?.[0],
      source: 'Open Library' as const,
    }];
  });
}

async function getJson(url: string, signal?: AbortSignal) {
  const r = await fetch(url, { signal: timeout(8_000, signal) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

/** ISBN ya da başlık/yazar ile arar; iki kaynağı birleştirir, biri çalışmazsa diğeriyle devam eder. */
export async function searchBooks(query: string, signal?: AbortSignal): Promise<BookHit[]> {
  const isbn = cleanIsbn(query);
  const q = isbn ? `isbn:${isbn}` : query.trim();
  if (!q) return [];
  const OL_FIELDS = 'title,author_name,first_publish_year,isbn,cover_i,number_of_pages_median,publisher,subject';
  const [g, o] = await Promise.allSettled([
    getJson(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=10&printType=books`, signal).then(mapGoogle),
    getJson(`https://openlibrary.org/search.json?${isbn ? `isbn=${isbn}` : `q=${encodeURIComponent(q)}`}&limit=10&fields=${OL_FIELDS}`, signal)
      .then((j) => mapOpenLibrary(j, isbn ?? undefined)),
  ]);
  if (g.status === 'rejected' && o.status === 'rejected') throw new Error('Kitap servislerine ulaşılamadı. İnternet bağlantını kontrol et.');
  const all = [...(g.status === 'fulfilled' ? g.value : []), ...(o.status === 'fulfilled' ? o.value : [])];
  // Aynı ISBN'li tekrarları birleştir: eksik alanları diğer kaynaktan tamamla
  const out: BookHit[] = [];
  for (const h of all) {
    const dup = h.isbn ? out.find((x) => x.isbn === h.isbn) : undefined;
    if (dup) {
      dup.cover ??= h.cover; dup.pages ??= h.pages;
      // ilk yayın yılını tercih et
      if (h.year && (!dup.year || h.year < dup.year)) dup.year = h.year; dup.publisher ??= h.publisher;
      if (!dup.authors.length) dup.authors = h.authors;
    } else out.push({ ...h });
  }
  return out.slice(0, 12);
}
