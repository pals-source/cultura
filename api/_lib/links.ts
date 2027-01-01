/** Video bağlantısını tek biçime getirir; YouTube videosu değilse null. Uygulama da bunu kullanır. */
export function youtubeUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.replace(/^(www|m|music)\./, '');
  const id = h === 'youtu.be' ? u.pathname.split('/')[1]
    : h === 'youtube.com' ? (u.pathname === '/watch' ? u.searchParams.get('v') : u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1])
    : null;
  return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
}

/** Gönderi bağlantısını tek biçime getirir; gönderi ya da reel değilse null. */
export function instagramUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (!/^(www\.|m\.)?(instagram\.com|instagr\.am)$/.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/(?:(?!share\/)[\w.]+\/)?(p|reel|reels|tv)\/([\w-]{5,40})(?:\/|$)/);
  return m ? `https://www.instagram.com/${m[1] === 'reels' ? 'reel' : m[1]}/${m[2]}/` : null;
}

/** Podcast bölümünün bağlantısı (Apple Podcasts ya da Spotify); bölüm değilse null. */
export function podcastUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.hostname === 'podcasts.apple.com') {
    const ep = u.searchParams.get('i');
    return /\/id\d+\/?$/.test(u.pathname) && ep && /^\d+$/.test(ep) ? `https://podcasts.apple.com${u.pathname.replace(/\/$/, '')}?i=${ep}` : null;
  }
  const s = u.hostname === 'open.spotify.com' && u.pathname.match(/^\/(?:intl-\w+\/)?episode\/(\w+)/);
  return s ? `https://open.spotify.com/episode/${s[1]}` : null;
}
