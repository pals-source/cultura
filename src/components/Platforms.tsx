import { useEffect, useState } from 'react';
import { getPlatforms } from '../lib/extras';
import { knownLogo, platformIcons, shortName, type PlatformIcon } from '../lib/platforms';

/** Nerede izlenir: yalnızca simgeler, sığdığı kadar. TMDB bilgisi gelene kadar ya da gelmezse kayıttaki platformun simgesi. */
export default function Platforms({ tmdbId, saved }: { tmdbId?: string; saved?: string }) {
  const [items, setItems] = useState<PlatformIcon[]>([]);
  useEffect(() => {
    let live = true;
    setItems([]);
    getPlatforms(tmdbId).then((r) => { if (live) setItems(r); }).catch(() => {});
    return () => { live = false; };
  }, [tmdbId]);
  const shown = items.length ? items : platformIcons(saved);
  if (!shown.length) return null;
  return <span className="platforms">{shown.slice(0, 4).map((p) => <Logo key={p.name} {...p} />)}</span>;
}

/** Sırayla: gelen logo, uygulamadaki logo, kısaltma. Açılmayan görsel bir sonrakine geçer. */
function Logo({ name, logo }: PlatformIcon) {
  const [failed, setFailed] = useState<string[]>([]);
  const src = [logo, knownLogo(name)].find((u) => u && !failed.includes(u));
  return src
    ? <img src={src} alt={name} title={name} width={24} height={24} onError={() => setFailed((f) => [...f, src])} />
    : <span className="platform-tile" role="img" aria-label={name} title={name}>{shortName(name)}</span>;
}
