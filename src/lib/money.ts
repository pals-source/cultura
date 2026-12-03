import type { Subscription } from '../db/types';

/** Aylığa normalize edilmiş tutar; ücret bilinmiyorsa null (sıfır sayılmaz). */
export function monthly(s: Pick<Subscription, 'amount' | 'cadence'>): number | null {
  if (s.cadence === 'free') return 0;
  if (s.amount === null || s.amount === undefined) return null;
  return s.cadence === 'yearly' ? s.amount / 12 : s.amount;
}

export interface CostSummary {
  /** Para birimi → aylık toplam. Farklı para birimleri kur olmadan toplanmaz. */
  byCurrency: Record<string, number>;
  unknown: number; // ücreti bilinmeyen aktif üyelik sayısı
  free: number;
}

export function summarize(subs: Subscription[]): CostSummary {
  const out: CostSummary = { byCurrency: {}, unknown: 0, free: 0 };
  for (const s of subs) {
    if (s.status !== 'active') continue;
    if (s.cadence === 'free') { out.free++; continue; }
    const m = monthly(s);
    if (m === null) { out.unknown++; continue; }
    out.byCurrency[s.currency] = (out.byCurrency[s.currency] ?? 0) + m;
  }
  return out;
}

export function money(n: number, currency: string) {
  try {
    return new Intl.NumberFormat('tr-TR', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

/** Yenileme tarihi geçmişse dönem dönem ileri alınmış bir sonraki tarih. */
export function upcomingRenewal(s: Pick<Subscription, 'nextRenewal' | 'cadence'>, from = new Date()): string | undefined {
  if (!s.nextRenewal || s.cadence === 'free') return s.nextRenewal;
  const d = new Date(s.nextRenewal + 'T00:00:00');
  const start = new Date(from.toISOString().slice(0, 10) + 'T00:00:00');
  let guard = 0;
  while (d < start && guard++ < 600) {
    if (s.cadence === 'yearly') d.setFullYear(d.getFullYear() + 1);
    else d.setMonth(d.getMonth() + 1);
  }
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysUntil(date: string, from = new Date()) {
  const a = new Date(from.toISOString().slice(0, 10) + 'T00:00:00').getTime();
  const b = new Date(date + 'T00:00:00').getTime();
  return Math.round((b - a) / 86400000);
}
