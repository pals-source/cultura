import type { Review } from '../db/types';

/** Basit SM-2: 0 = bilemedim, 1 = zorlandım, 2 = bildim, 3 = çok kolay */
export type Grade = 0 | 1 | 2 | 3;

const addDays = (from: Date, n: number) => {
  const d = new Date(from); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const localToday = (d = new Date()) => addDays(d, 0);

export function newReview(id: string, today = new Date()): Review {
  return { id, due: localToday(today), interval: 0, ease: 2.5, reps: 0, lapses: 0 };
}

export function grade(r: Review, g: Grade, today = new Date()): Review {
  let { interval, ease, reps, lapses } = r;
  if (g === 0) {
    reps = 0; lapses += 1; interval = 1; ease = Math.max(1.3, ease - 0.2);
  } else {
    reps += 1;
    if (reps === 1) interval = g === 3 ? 3 : 1;
    else if (reps === 2) interval = g === 3 ? 7 : g === 2 ? 4 : 2;
    else interval = Math.max(interval + 1, Math.round(interval * (g === 1 ? 1.2 : g === 2 ? ease : ease * 1.3)));
    ease = Math.max(1.3, ease + (g === 1 ? -0.15 : g === 3 ? 0.15 : 0));
  }
  return { ...r, interval, ease: Math.round(ease * 100) / 100, reps, lapses, due: addDays(today, interval), lastReviewed: new Date(today).toISOString() };
}

export const isDue = (r: Review | undefined, today = localToday()) => !r || r.due <= today;
