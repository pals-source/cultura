import { db } from '../db/db';
import { getConfig } from './sync';
import { timeout } from './text';
import { getTmdbKey } from './tmdb';
import type { Trends } from './trends';

/* Cultura sunucusu (Vercel): gerçek AI cevabı ve günlük bildirimler. Yetki = senkron anahtarı. */

export const DEFAULT_API = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

export async function getApiUrl(): Promise<string> {
  const v = (await db.local.get('apiUrl'))?.value as string | undefined;
  if (v) return v;
  if (location.hostname.endsWith('.vercel.app')) return location.origin;
  return DEFAULT_API;
}
export async function setApiUrl(u: string | null) {
  if (u) await db.local.put({ key: 'apiUrl', value: u.trim().replace(/\/+$/, '').replace(/^(?!https?:\/\/)/, 'https://') });
  else await db.local.delete('apiUrl');
}

export async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const [base, cfg] = await Promise.all([getApiUrl(), getConfig()]);
  if (!base) throw new Error('Sunucu adresi girilmemiş (Profil → Bildirimler).');
  if (!cfg) throw new Error('Önce cihazlar arası senkronu bağla; sunucu aynı anahtarla yetki kontrolü yapıyor.');
  try {
    return await fetch(`${base}/api/${path}`, { ...init, headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  } catch { throw new Offline('Sunucuya ulaşılamadı. İnternet bağlantını ve sunucu adresini kontrol et.'); }
}

/** İstek sunucuya varmamış ya da yanıt yolda kopmuş olabilir; iş sunucuda sürüyor olabilir. */
export class Offline extends Error {}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await send(path, init);
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? `Sunucu hatası (${r.status}).`);
  return j;
}

export async function serverStatus(): Promise<{ ok: boolean; ai: boolean; model?: string }> {
  const base = await getApiUrl();
  if (!base) return { ok: false, ai: false };
  try { const r = await fetch(`${base}/api/ask`); return r.ok ? await r.json() : { ok: false, ai: false }; } catch { return { ok: false, ai: false }; }
}

export interface JobAnswer { answer?: string; model?: string; error?: string; waiting?: boolean; cover?: { mime: string; data: string }; coverUrl?: string; channel?: string; minutes?: number }
type Line = JobAnswer & { t?: string; reset?: boolean; done?: boolean };

/** Cevabı yazıldıkça alır; her parçada o ana kadarki metni verir. Bağlantı koparsa Offline fırlatır. */
export async function streamAI(job: string, prompt: string, signal: AbortSignal, onText: (text: string) => void): Promise<JobAnswer> {
  const r = await send('ask', { method: 'POST', signal, body: JSON.stringify({ prompt, job }) });
  if (!r.ok || !/ndjson/.test(r.headers.get('content-type') ?? '') || !r.body) {
    const j = (await r.json().catch(() => ({}))) as JobAnswer;
    return j.answer || j.error ? j : { error: `Sunucu hatası (${r.status}).` };
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '', text = '';
  for (;;) {
    let x: ReadableStreamReadResult<Uint8Array>;
    try { x = await reader.read(); } catch { throw new Offline('Bağlantı koptu.'); }
    buf += x.done ? dec.decode() : dec.decode(x.value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop()!;
    for (const l of lines) {
      if (!l.trim()) continue;
      const m = JSON.parse(l) as Line;
      if (m.error || m.done) return m;
      if (m.reset) text = '';
      if (m.t) text += m.t;
      if (m.reset || m.t) onText(text);
    }
    if (x.done) throw new Offline('Bağlantı koptu.');
  }
}
export const fetchJob = (job: string) => call<JobAnswer>(`ask?job=${job}`);
export const forgetJob = (job: string) => call('ask', { method: 'POST', body: JSON.stringify({ forget: job }) }).catch(() => {});

/** Soruyu sunucuya bırakır; cevap arkada hazırlanır ve fetchJob ile alınır. */
export const startAsk = (job: string, prompt: string, images?: { mime: string; data: string }[]) => call('ask', { method: 'POST', body: JSON.stringify({ prompt, images, job, background: true }) });

const READY = 'cultura.ai';
/** Son bilinen durum; sunucunun yanıtını beklemeden başlamak için. */
export const aiWasReady = () => { try { return localStorage.getItem(READY) === '1'; } catch { return false; } };
/** AI kullanılabilir mi: senkron bağlı ve sunucuda anahtar tanımlı. */
export async function aiReady(): Promise<boolean> {
  const [cfg, st] = await Promise.all([getConfig(), serverStatus()]);
  const ok = !!cfg && st.ai;
  try { if (ok) localStorage.setItem(READY, '1'); else if (!cfg || st.ok) localStorage.removeItem(READY); } catch { /* ignore */ }
  return ok;
}
export const saveTmdbKey = (key: string | null) => call<{ ok: boolean }>('tmdb', { method: 'POST', body: JSON.stringify({ key }) });
export const serverTmdb = () => call<{ ready: boolean }>('tmdb').then((r) => r.ready);
/** IMDb kimliği → [puan, oy sayısı]. Puanı olmayan yanıtta yer almaz. */
export const fetchRatings = (ids: string[]) => call<{ ratings: Record<string, [number, number]> }>(`imdb?ids=${ids.join(',')}`, { signal: timeout(40_000) }).then((r) => r.ratings);
export const saveAiKey = (key: string | null) => call<{ ok: boolean }>('ai-key', { method: 'POST', body: JSON.stringify({ key }) });
/** YouTube videosunu sunucuda inceletmeye başlar; sonuç fetchJob ile alınır. */
export const startVideo = (job: string, url: string) => call('video', { method: 'POST', body: JSON.stringify({ job, url }) });
export const fetchSaved = () => call<{ posts: unknown[] }>('kayitlar');
export const sendSaved = (posts: unknown[]) => call('kayitlar', { method: 'POST', body: JSON.stringify({ posts }) });
export const callFollows = <T,>(body: object) => call<T>('takip', { method: 'POST', body: JSON.stringify(body) });
export const readPost = (url: string) => call<{ text: string }>('post', { method: 'POST', body: JSON.stringify({ url }) });
export const fetchTrends = (force: boolean) => call<Trends>('trends', { method: 'POST', body: JSON.stringify({ force }) });

/* ---------- Bildirimler ---------- */

async function deviceId() {
  let id = (await db.local.get('deviceId'))?.value as string | undefined;
  if (!id) { id = crypto.randomUUID(); await db.local.put({ key: 'deviceId', value: id }); }
  return id;
}

const fromB64url = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';

export async function pushState(): Promise<'unsupported' | 'denied' | 'off' | 'on'> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && (await db.local.get('pushOn'))?.value ? 'on' : 'off';
}

export async function enablePush() {
  if (!pushSupported()) throw new Error('Bu cihaz bildirimleri desteklemiyor. iPhone\'da uygulamayı ana ekrana ekleyip oradan açman gerekir.');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Bildirim izni verilmedi.');
  const { publicKey } = await call<{ publicKey: string }>('push');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // Sunucu anahtarı değiştiyse yeniden abone ol
  if (sub && (await db.local.get('pushKey'))?.value !== publicKey) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(publicKey) });
  const ua = navigator.userAgent;
  const name = /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Mac/.test(ua) ? 'Mac' : 'Cihaz';
  await call('push', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON(), deviceId: await deviceId(), name, tmdbKey: (await getTmdbKey()) ?? undefined }) });
  await db.local.bulkPut([{ key: 'pushOn', value: true }, { key: 'pushKey', value: publicKey }]);
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
  await call('push', { method: 'POST', body: JSON.stringify({ deviceId: await deviceId(), remove: true }) }).catch(() => {});
  await db.local.delete('pushOn');
}

export const testPush = async () => call('push', { method: 'POST', body: JSON.stringify({ deviceId: await deviceId(), test: true }) });
