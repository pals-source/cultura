import { db } from '../db/db';
import { getConfig } from './sync';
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

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const [base, cfg] = await Promise.all([getApiUrl(), getConfig()]);
  if (!base) throw new Error('Sunucu adresi girilmemiş (Ayarlar → AI ve bildirimler).');
  if (!cfg) throw new Error('Önce cihazlar arası senkronu bağla; sunucu aynı anahtarla yetki kontrolü yapıyor.');
  let r: Response;
  try {
    r = await fetch(`${base}/api/${path}`, { ...init, headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  } catch { throw new Error('Sunucuya ulaşılamadı. İnternet bağlantını ve sunucu adresini kontrol et.'); }
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? `Sunucu hatası (${r.status}).`);
  return j;
}

export async function serverStatus(): Promise<{ ok: boolean; ai: boolean; model?: string }> {
  const base = await getApiUrl();
  if (!base) return { ok: false, ai: false };
  try { const r = await fetch(`${base}/api/ask`); return r.ok ? await r.json() : { ok: false, ai: false }; } catch { return { ok: false, ai: false }; }
}

export const askAI = (prompt: string, image?: { mime: string; data: string }, asJson?: boolean) => call<{ answer: string; model: string }>('ask', { method: 'POST', body: JSON.stringify({ prompt, image, json: asJson }) });

/** AI kullanılabilir mi: senkron bağlı ve sunucuda anahtar tanımlı. */
export async function aiReady(): Promise<boolean> {
  const [cfg, st] = await Promise.all([getConfig(), serverStatus()]);
  return !!cfg && st.ai;
}
export const saveAiKey = (key: string | null) => call<{ ok: boolean }>('ai-key', { method: 'POST', body: JSON.stringify({ key }) });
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
