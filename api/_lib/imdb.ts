import { gunzipSync } from 'node:zlib';

/* IMDb'nin kişisel, ticari olmayan kullanıma açtığı günlük puan listesi (anahtar istemez). Satır: tconst, averageRating, numVotes. */
const LIST = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
const DAY = 864e5;

let list: { rows: Buffer; at: number } | undefined;
let loading: Promise<Buffer> | undefined;

async function download() {
  const r = await fetch(LIST, { signal: AbortSignal.timeout(25_000) });
  if (!r.ok) throw new Error(`IMDb ${r.status}`);
  const rows = gunzipSync(Buffer.from(await r.arrayBuffer()));
  if (!rows.subarray(0, 100).toString().startsWith('tconst\taverageRating\tnumVotes')) throw new Error('IMDb listesi beklenen biçimde değil.');
  list = { rows, at: Date.now() };
  return rows;
}

/** Liste sunucu açık kaldıkça bir gün bellekte durur; yenilenemezse eldeki kullanılır. */
async function ratingsList(): Promise<Buffer> {
  if (list && Date.now() - list.at < DAY) return list.rows;
  loading ??= download().finally(() => { loading = undefined; });
  try { return await loading; } catch (e) { if (list) return list.rows; throw e; }
}

export type Rating = [rating: number, votes: number];

export function pickRatings(rows: Buffer, ids: string[]): Record<string, Rating> {
  const out: Record<string, Rating> = {};
  for (const id of ids) {
    const at = rows.indexOf(`\n${id}\t`);
    if (at < 0) continue;
    const end = rows.indexOf('\n', at + 1);
    const [, rating, votes] = rows.subarray(at + 1, end < 0 ? undefined : end).toString().trim().split('\t').map(Number);
    if (rating > 0) out[id] = [rating, votes];
  }
  return out;
}

export const getRatings = async (ids: string[]) => pickRatings(await ratingsList(), ids);
