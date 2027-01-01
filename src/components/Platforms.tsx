import { useEffect, useState } from 'react';
import { getPlatforms } from '../lib/extras';
import type { StreamProvider } from '../lib/tmdb';

/** Nerede izlenir: tek platformda logo ve ad, birden fazlasında yan yana logolar. Bilgi yoksa kayıttaki platform adı. */
export default function Platforms({ tmdbId, fallback }: { tmdbId?: string; fallback?: string }) {
  const [items, setItems] = useState<StreamProvider[] | null>(null);
  useEffect(() => {
    let live = true;
    getPlatforms(tmdbId).then((r) => { if (live) setItems(r); }).catch(() => { if (live) setItems([]); });
    return () => { live = false; };
  }, [tmdbId]);
  if (!items) return null;
  if (!items.length) return fallback ? <span className="platforms">{fallback}</span> : null;
  const shown = items.slice(0, 4);
  return (
    <span className="platforms">
      {shown.map((p) => <img key={p.name} src={p.logo} alt={shown.length > 1 ? p.name : ''} title={p.name} width={24} height={24} />)}
      {shown.length === 1 && <span>{shown[0].name}</span>}
    </span>
  );
}
