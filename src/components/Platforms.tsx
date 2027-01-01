import { useEffect, useState } from 'react';
import { getPlatforms } from '../lib/extras';
import type { StreamProvider } from '../lib/tmdb';

/** Nerede izlenir: platformların simgeleri yan yana, sığdığı kadar. Bilgi yoksa kayıttaki platform adı. */
export default function Platforms({ tmdbId, fallback }: { tmdbId?: string; fallback?: string }) {
  const [items, setItems] = useState<StreamProvider[] | null>(null);
  useEffect(() => {
    let live = true;
    getPlatforms(tmdbId).then((r) => { if (live) setItems(r); }).catch(() => { if (live) setItems([]); });
    return () => { live = false; };
  }, [tmdbId]);
  if (!items) return null;
  if (!items.length) return fallback ? <span className="platforms text">{fallback}</span> : null;
  return (
    <span className="platforms">
      {items.slice(0, 4).map((p) => <img key={p.name} src={p.logo} alt={p.name} title={p.name} width={24} height={24} />)}
    </span>
  );
}
