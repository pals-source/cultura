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
