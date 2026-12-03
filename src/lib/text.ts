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

export const today = () => new Date().toISOString().slice(0, 10);
