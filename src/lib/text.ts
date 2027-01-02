/** Türkçe duyarlı, aksan bağımsız arama anahtarı: "Çağrı" ~ "cagri", "İstanbul" ~ "istanbul". */
export function normalize(s: string | undefined | null): string {
  if (!s) return '';
  return s
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

export function matches(query: string, ...fields: (string | undefined | null)[]): boolean {
  const q = normalize(query);
  if (!q) return true;
  const hay = fields.map(normalize).join(' ');
  return q.split(/\s+/).every((t) => hay.includes(t));
}

export function formatDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Yakın tarih: "5 Oca". Yıl yazılmaz. */
export const shortDate = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });

export const epText = (season: number, n: number) => `${season}. sezon ${n}. bölüm`;

/** Görünen başlık: özgün ad kalın, Türkçe karşılığı altta. */
export function displayTitle(c: { title: string; originalTitle?: string }): { main: string; sub?: string } {
  const o = c.originalTitle?.trim();
  if (o && normalize(o) !== normalize(c.title)) return { main: o, sub: c.title };
  return { main: c.title };
}

/** Cihazın saatine göre gün (UTC'ye göre alınırsa gece 00:00–03:00 arası bir gün geride kalır). */
export const today = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Süre dolunca isteği keser (AbortSignal.any eski iOS'ta yok). */
export function timeout(ms: number, signal?: AbortSignal): AbortSignal {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  if (signal?.aborted) c.abort();
  signal?.addEventListener('abort', () => { clearTimeout(t); c.abort(); }, { once: true });
  return c.signal;
}
