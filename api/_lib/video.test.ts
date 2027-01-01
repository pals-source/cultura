import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { geminiVideo } from './ai';
import { instagramMedia, readInstagram } from './instagram';
import { instagramUrl } from './links';

type Body = { contents: { parts: Record<string, unknown>[] }[] };
let calls: { model: string; part: Record<string, unknown> }[] = [];
let reply: (n: number) => Response;
const ok = () => Response.json({ candidates: [{ content: { parts: [{ text: '{"items":[]}' }] } }] });
const fail = (status: number, message: string) => Response.json({ error: { message } }, { status });
const run = (models: string[]) => geminiVideo('k', { system: '', prompt: 'p', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', models });

beforeEach(() => {
  calls = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (u: string, i: RequestInit) => {
    calls.push({ model: u.match(/models\/([^:]+)/)![1], part: (JSON.parse(String(i.body)) as Body).contents[0].parts[0] });
    return reply(calls.length);
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('videoyu bağlantısıyla verir', async () => {
  reply = ok;
  expect(await run(['gemini-3.8-flash'])).toEqual({ answer: '{"items":[]}', model: 'gemini-3.8-flash' });
  expect(calls[0].part).toEqual({ fileData: { fileUri: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }, videoMetadata: { fps: 0.5 } });
});
it('uzun videoyu aynı modelle parça parça dener', async () => {
  reply = (n) => (n === 1 ? fail(429, 'Quota exceeded for generate_content_free_tier_input_token_count') : ok());
  await run(['gemini-3.8-flash', 'b']);
  expect(calls.map((c) => [c.model, c.part.mediaProcessing])).toEqual([['gemini-3.8-flash', undefined], ['gemini-3.8-flash', 'AGENTIC']]);
});
it('günlük hak dolunca sıradaki modele geçer, hepsi doluysa söyler', async () => {
  reply = (n) => (n === 1 ? fail(429, 'requests per day') : ok());
  expect((await run(['a', 'b'])).model).toBe('b');
  reply = () => fail(429, 'requests per day');
  await expect(run(['a', 'b'])).rejects.toThrow('kotası doldu');
});
it('gizli videoyu anahtar hatası sanmaz', async () => {
  reply = () => fail(403, 'The caller does not have permission');
  await expect(run(['a', 'b'])).rejects.toThrow('Video açılamadı');
  reply = () => fail(400, 'API key not valid');
  await expect(run(['a'])).rejects.toThrow('anahtarı geçersiz');
});
it('Instagram bağlantısını tanır', () => {
  expect(instagramUrl('https://www.instagram.com/p/DhpZVDlkTmW/?img_index=2&dmpr=x')).toBe('https://www.instagram.com/p/DhpZVDlkTmW/');
  expect(instagramUrl('https://instagram.com/birisi/reels/DhpZVDlkTmW')).toBe('https://www.instagram.com/reel/DhpZVDlkTmW/');
  for (const u of ['https://www.instagram.com/birisi/', 'https://www.instagram.com/share/reel/BAbcdefgh12/', 'https://instagram.com.evil.io/p/DhpZVDlkTmW/', 'metin']) expect(instagramUrl(u)).toBeNull();
});
it('gönderinin yalnızca Instagram sunucusundaki görsellerini alır', async () => {
  const seen: string[] = [];
  vi.stubGlobal('fetch', async (u: string) => {
    seen.push(u);
    if (u.includes('cultura-gonder')) return Response.json({ caption: 'a', videos: [], images: ['https://scontent.cdninstagram.com/1.jpg', 'https://169.254.169.254/x', 'https://scontent.cdninstagram.com/yok.jpg'] });
    return u.includes('yok') ? new Response('', { status: 404 }) : new Response('resim', { headers: { 'content-type': 'image/jpeg' } });
  });
  const post = await readInstagram('https://www.instagram.com/p/DhpZVDlkTmW/', 't');
  expect(await instagramMedia('k', post)).toEqual([{ inlineData: { mimeType: 'image/jpeg', data: Buffer.from('resim').toString('base64') } }]);
  expect(seen.some((u) => u.includes('169.254'))).toBe(false);
});
it('okunamayan gönderide ekran görüntüsüne yönlendirir', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
  await expect(readInstagram('https://www.instagram.com/p/DhpZVDlkTmW/', 't')).rejects.toThrow('Ekran görüntüsünü');
});
