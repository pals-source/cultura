import { afterEach, expect, it, vi } from 'vitest';
import { episodeAudio, findEpisode, safeUrl } from './podcast';

afterEach(() => vi.unstubAllGlobals());
const hit = { trackId: 99, trackName: 'Bölüm Bir', collectionName: 'Kanal', episodeUrl: 'https://izle.ornek.com/a', trackTimeMillis: 1_920_000 };

it('bölümü bulur; Spotify’daki adıyla Apple’da arar', async () => {
  vi.stubGlobal('fetch', async (u: string) => Response.json(u.includes('oembed') ? { title: 'bölüm bir' } : { results: [{ trackId: 1 }, hit] }));
  expect(await findEpisode('https://podcasts.apple.com/tr/podcast/ad/id15?i=99')).toMatchObject({ title: 'Bölüm Bir', show: 'Kanal', minutes: 32 });
  expect(await findEpisode('https://open.spotify.com/episode/abc')).toMatchObject({ show: 'Kanal' });
  await expect(findEpisode('https://podcasts.apple.com/tr/podcast/ad/id15?i=98')).rejects.toThrow('listesinde yok');
  hit.trackTimeMillis = 9_000_000;
  await expect(findEpisode('https://podcasts.apple.com/tr/podcast/ad/id15?i=99')).rejects.toThrow('150 dakika');
});

it('sesi yönlendirmeleri izleyerek alır, iç adrese gitmez', async () => {
  const seen: string[] = [];
  const ep = { audio: 'https://izle.ornek.com/a', title: '', show: '', about: '' };
  let to = 'https://cdn.ornek.com/b.mp3';
  vi.stubGlobal('fetch', async (u: URL | string) => {
    seen.push(String(u));
    if (String(u).includes('/a')) return new Response(null, { status: 302, headers: { location: to } });
    if (String(u).includes('b.mp3')) return new Response('ses', { headers: { 'content-type': 'audio/mpeg' } });
    if (String(u).includes('upload/v1beta')) return new Response('{}', { headers: { 'x-goog-upload-url': 'https://yukle.ornek.com/x' } });
    return Response.json({ file: { name: 'f', uri: 'https://f', state: 'ACTIVE' } });
  });
  expect(await episodeAudio('k', ep)).toEqual({ fileData: { fileUri: 'https://f', mimeType: 'audio/mpeg' } });
  to = 'http://169.254.169.254/x';
  await expect(episodeAudio('k', ep)).rejects.toThrow('alınamadı');
  expect(seen.some((u) => u.includes('169.254'))).toBe(false);
  expect(safeUrl('http://localhost/x')).toBeNull();
});
