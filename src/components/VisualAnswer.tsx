import { useEffect, useState, type CSSProperties } from 'react';
import type { Content, Visual, VisualPerson } from '../db/types';
import { getCast, getExtras, getSeasonInfo } from '../lib/extras';
import type { CastMember } from '../lib/tmdb';
import { BONDS, findCast, layout, MAP, type Bond } from '../lib/visual';
import { Segmented } from './ui';

function useCast(c: Content) {
  const [cast, setCast] = useState<CastMember[]>([]);
  useEffect(() => { let live = true; getCast(c).then((x) => { if (live) setCast(x); }); return () => { live = false; }; }, [c.id, c.externalIds?.tmdb]); // eslint-disable-line react-hooks/exhaustive-deps
  return cast;
}

/** Oyuncu fotoğrafı; yoksa (kitap, canlandırma, eksik fotoğraf) baş harfler. */
function Face({ name, photo, size }: { name: string; photo?: string; size: number }) {
  const [bad, setBad] = useState<string>();
  const style = { width: size, height: size, fontSize: size * 0.36 } as CSSProperties;
  if (photo && photo !== bad) return <img className="face" style={style} src={photo} alt="" loading="lazy" onError={() => setBad(photo)} />;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 6;
  return <span className={`face ph${h}`} style={style} aria-hidden>{name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toLocaleUpperCase('tr')}</span>;
}

/** Çizim karakterin yerine seslendirenin yüzünü göstermemek için fotoğraf yalnızca canlı oyuncularda kullanılır. */
const photoOf = (m?: CastMember) => (m && !m.voice ? m.photo : undefined);

function PersonRow({ p, m, sub }: { p: VisualPerson; m?: CastMember; sub?: string }) {
  const actor = m?.name ?? p.actor;
  return (
    <div className="person">
      <Face name={p.name} photo={photoOf(m)} size={60} />
      <div><p className="person-name"><b>{p.name}</b>{actor && <small>{m?.voice ? `Seslendiren ${actor}` : actor}</small>}</p>{(sub ?? p.role) && <p>{sub ?? p.role}</p>}</div>
    </div>
  );
}

function RelationMap({ v, find }: { v: Visual; find: (n: string) => CastMember | undefined }) {
  const links = v.links ?? [];
  const spots = layout(links);
  const at = new Map(spots.map((s) => [s.name, s]));
  const [sel, setSel] = useState(spots[0].name);
  const mine = links.filter((l) => l.a === sel || l.b === sel);
  const bondTo = (n: string) => mine.find((l) => l.a === n || l.b === n);
  const person = v.people.find((p) => p.name === sel)!;
  return (
    <>
      <div className="relmap-card"><div className="relmap" style={{ aspectRatio: `${MAP.w} / ${MAP.h}` }}>
        <svg viewBox={`0 0 ${MAP.w} ${MAP.h}`} aria-hidden>
          {[...links].sort((a, b) => Number(mine.includes(a)) - Number(mine.includes(b))).map((l) => {
            const a = at.get(l.a), b = at.get(l.b);
            return a && b && <line key={l.a + l.b} className={`bond ${l.bond}` + (mine.includes(l) ? ' on' : '')} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
          })}
        </svg>
        {spots.map((s) => {
          const l = s.name === sel ? undefined : bondTo(s.name);
          return (
            <button key={s.name} type="button" className={'node' + (s.name === sel ? ' sel' : l ? '' : ' far')} aria-pressed={s.name === sel} onClick={() => setSel(s.name)}
              style={{ left: `${(s.x / MAP.w) * 100}%`, top: `${(s.y / MAP.h) * 100}%`, '--r': s.center ? '42px' : '32px' } as CSSProperties}>
              <Face name={s.name} photo={photoOf(find(s.name))} size={s.center ? 84 : 64} />
              <span className="node-text"><b>{s.name}</b>{l && <small className={`bond ${l.bond}`}>{l.label}</small>}</span>
            </button>
          );
        })}
      </div></div>
      <div className="group" style={{ marginTop: 12 }} aria-live="polite">
        <PersonRow p={person} m={find(sel)} />
        {mine.map((l) => <div className="bond-row" key={l.a + l.b}><span>{l.a === sel ? l.b : l.a}</span><span className={`bond ${l.bond}`} title={BONDS[l.bond as Bond]}>{l.label}</span></div>)}
      </div>
    </>
  );
}

function People({ v, find }: { v: Visual; find: (n: string) => CastMember | undefined }) {
  const [tab, setTab] = useState<'people' | 'links'>('people');
  const groups = [...new Set(v.people.map((p) => p.group ?? ''))].map((g) => ({ g, items: v.people.filter((p) => (p.group ?? '') === g) }));
  const named = groups.length > 1 && groups.some((x) => x.items.length > 1);
  return (
    <>
      {!!v.links?.length && <Segmented label="Görünüm" value={tab} options={{ people: 'Kişiler', links: 'İlişkiler' }} onChange={setTab} />}
      {tab === 'links' ? <RelationMap v={v} find={find} />
        : named ? groups.map(({ g, items }) => <div key={g} className="people-group"><h3>{g || 'Diğerleri'}</h3><div className="group">{items.map((p) => <PersonRow key={p.name} p={p} m={find(p.name)} />)}</div></div>)
          : <div className="group">{v.people.map((p) => <PersonRow key={p.name} p={p} m={find(p.name)} />)}</div>}
    </>
  );
}

function Still({ src }: { src: string }) {
  const [bad, setBad] = useState(false);
  return bad ? null : <img className="still" src={src} alt="" loading="lazy" onError={() => setBad(true)} />;
}

function Steps({ c, v, find }: { c: Content; v: Visual; find: (n: string) => CastMember | undefined }) {
  const steps = v.steps!;
  const [stills, setStills] = useState<Record<string, string>>({});
  const [cover, setCover] = useState<string>();
  useEffect(() => {
    let live = true;
    const seasons = [...new Set(steps.flatMap((s) => s.season ?? []))];
    Promise.all(seasons.map(async (n) => (await getSeasonInfo(c, n)).flatMap((e) => (e.still ? [[`${n}/${e.number}`, e.still] as const] : []))))
      .then((x) => { if (live) setStills(Object.fromEntries(x.flat())); });
    if (!seasons.length) getExtras(c).then((x) => { if (live) setCover(x.backdrop); }).catch(() => {});
    return () => { live = false; };
  }, [c.id, v]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {cover && <div className="step" style={{ marginBottom: 12 }}><Still src={cover} /></div>}
      <ol className="steps">
        {steps.map((s, i) => {
          const ep = s.season ? `${s.season}/${s.episode}` : '';
          // Aynı bölümün karesi art arda yinelenmez
          const src = steps.slice(0, i).some((x) => x.season && `${x.season}/${x.episode}` === ep) ? undefined : stills[ep];
          return (
            <li key={i} className="step">
              {src && <Still key={src} src={src} />}
              <div className="step-text">
                <p className="step-no">{i + 1}{ep && ` · ${s.season}. sezon ${s.episode}. bölüm`}</p>
                {s.title && <h3>{s.title}</h3>}
                <p>{s.text}</p>
                {s.who.length > 0 && <p className="who">{s.who.map((n) => <Face key={n} name={n} photo={photoOf(find(n))} size={30} />)}<small>{s.who.join(', ')}</small></p>}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

export default function VisualAnswer({ c, v }: { c: Content; v: Visual }) {
  const cast = useCast(c);
  const found = new Map(v.people.map((p) => [p.name, findCast(p, cast)]));
  const find = (n: string) => found.get(n);
  return (
    <div className="visual">
      {v.steps ? <Steps c={c} v={v} find={find} /> : <People v={v} find={find} />}
      {c.externalIds?.tmdb && cast.length > 0 && <p className="source">Fotoğraflar ve kareler: TMDB</p>}
    </div>
  );
}
