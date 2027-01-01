import appletv from '../assets/platforms/appletv.jpg';
import blutv from '../assets/platforms/blutv.jpg';
import crunchyroll from '../assets/platforms/crunchyroll.jpg';
import disney from '../assets/platforms/disney.jpg';
import hbo from '../assets/platforms/hbo.jpg';
import mubi from '../assets/platforms/mubi.jpg';
import netflix from '../assets/platforms/netflix.jpg';
import paramount from '../assets/platforms/paramount.jpg';
import prime from '../assets/platforms/prime.jpg';
import youtube from '../assets/platforms/youtube.jpg';

/** Logosu uygulamayla gelen platformlar: TMDB'ye ulaşılamasa da simge çıkar. */
const KNOWN: [RegExp, string][] = [
  [/prime/i, prime], [/netflix/i, netflix], [/disney/i, disney], [/^(hbo|max\b)/i, hbo], [/^apple\s*tv/i, appletv],
  [/^mubi/i, mubi], [/^youtube/i, youtube], [/^crunchyroll/i, crunchyroll], [/^paramount/i, paramount], [/^blu\s*tv/i, blutv],
];

export interface PlatformIcon { name: string; logo?: string }

export const knownLogo = (name: string): string | undefined => KNOWN.find(([re]) => re.test(name))?.[1];

/** Kayıttaki serbest yazı ("Netflix, Amazon Prime Video") → simgeler. Aynı logo bir kez çıkar. */
export function platformIcons(text?: string): PlatformIcon[] {
  const out: PlatformIcon[] = [];
  for (const name of (text ?? '').split(/[,;/·|]/).map((s) => s.trim()).filter(Boolean)) {
    const logo = knownLogo(name);
    if (!out.some((p) => (logo ? p.logo === logo : p.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr')))) out.push({ name, logo });
  }
  return out;
}

/** Logosu bilinmeyen platformun kısaltması: "NOW TV" → NOW, "Kanal D" → D, "TRT 1" → TRT1; uzun ad ilk harfiyle. */
export function shortName(name: string) {
  const n = name.trim().replace(/^kanal\s+/i, '').replace(/\s+tv$/i, '').replace(/\s+(?=\d)/g, '');
  return (n.length <= 4 ? n : n[0]).toLocaleUpperCase('tr');
}
