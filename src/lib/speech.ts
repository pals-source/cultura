/* Yol modu: Web Speech API ile Türkçe sesli okuma. */

export interface Track { kind: string; title: string; parts: { text: string; pauseAfter?: number }[] }

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export function turkishVoice(): SpeechSynthesisVoice | undefined {
  const vs = speechSynthesis.getVoices();
  return vs.find((v) => v.lang === 'tr-TR' && /premium|enhanced|yelda|cem/i.test(v.name)) ?? vs.find((v) => v.lang?.toLowerCase().startsWith('tr'));
}

/** Uzun metni cümle sınırlarından ~220 karakterlik parçalara böler (iOS uzun metinde takılabiliyor). */
export function chunk(text: string, max = 220): string[] {
  const sentences = text.replace(/\s+/g, ' ').trim().match(/[^.!?…]+[.!?…]*\s*/g) ?? [text];
  const out: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + s).length > max && cur) { out.push(cur.trim()); cur = ''; }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function speak(text: string, rate: number, onEnd: () => void): () => void {
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'tr-TR';
  const v = turkishVoice();
  if (v) u.voice = v;
  u.rate = rate;
  let done = false;
  const finish = () => { if (!done) { done = true; onEnd(); } };
  u.onend = finish;
  u.onerror = finish;
  speechSynthesis.speak(u);
  return () => { done = true; speechSynthesis.cancel(); };
}
