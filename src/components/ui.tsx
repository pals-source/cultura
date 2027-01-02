import { type CSSProperties, type PointerEvent, type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { CONTENT_TYPES, type ContentType } from '../db/types';
import { displayTitle } from '../lib/text';
import Icon, { type IconName } from './Icon';
import { ImdbBadge } from './Imdb';

export function Progress({ value }: { value: number }) {
  return (
    <div className="progress" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${value}%` }} />
    </div>
  );
}

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={'field' + (wide ? ' wide' : '')}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Chips<T extends string>({
  value, options, onChange, all,
}: { value: T | ''; options: Record<T, string>; onChange: (v: T | '') => void; all?: string }) {
  return (
    <div className="chips" role="group">
      {all && (
        <button type="button" className={'chip' + (value === '' ? ' on' : '')} aria-pressed={value === ''} onClick={() => onChange('')}>
          {all}
        </button>
      )}
      {(Object.keys(options) as T[]).map((k) => (
        <button key={k} type="button" className={'chip' + (value === k ? ' on' : '')} aria-pressed={value === k}
          onClick={() => onChange(value === k && all ? '' : k)}>
          {options[k]}
        </button>
      ))}
    </div>
  );
}

/** Eşit genişlikte bölmeli seçim (iOS segmented control). */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Record<T, string>; onChange: (v: T) => void; label: string }) {
  const keys = Object.keys(options) as T[];
  return (
    <div className="seg" role="group" aria-label={label} style={{ '--n': keys.length, '--i': keys.indexOf(value) } as CSSProperties}>
      <span className="seg-thumb" aria-hidden />
      {keys.map((k) => <button key={k} type="button" aria-pressed={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{options[k]}</button>)}
    </div>
  );
}

/** Verilen öğe üst çubuğun altına kayınca true olur. */
export function useStuck() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!el) return;
    const o = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < 60), { rootMargin: '-52px 0px 0px 0px' });
    o.observe(el);
    return () => o.disconnect();
  }, [el]);
  return [setEl, stuck] as const;
}

/** Üst çubuğun yeri: kayan alanın dışında (App kurar). */
export const BarSlot = createContext<HTMLElement | null>(null);

export function TopBar({ title, stuck, back, actions, bare }: { title: string; stuck: boolean; bare?: boolean; back?: { to: string; label: string }; actions?: ReactNode }) {
  const slot = useContext(BarSlot);
  return (
    <>
      <div className={'topbar-space' + (bare ? ' bare' : '')} />
      {slot && createPortal(
        <div className={'topbar' + (stuck ? ' stuck' : '')}>
          <div className="topbar-side">{back && <BackLink {...back} />}</div>
          <span className="topbar-title" aria-hidden>{title}</span>
          <div className="topbar-side end">{actions}</div>
        </div>, slot)}
    </>
  );
}

/** Profil sayfasının girişi: sağ üstteki halka. */
function ProfileRing() {
  return <Link to="/profil" className="profile" aria-label="Profil ve ayarlar" title="Profil"><span><Icon name="person" size={20} /></span></Link>;
}

/** Büyük başlık; kaydırınca üstteki saydam çubuğa küçülür. Geri düğmesi olmayan sayfalar ana sekmedir, profil halkası onlarda durur. */
export function PageHeader({ title, eyebrow, back, actions }: { title: string; eyebrow?: string; back?: { to: string; label: string }; actions?: ReactNode }) {
  const [ref, stuck] = useStuck();
  return (
    <>
      <TopBar title={title} stuck={stuck} back={back} actions={back ? actions : <>{actions}<ProfileRing /></>} bare={!!eyebrow && !back && !actions} />
      <header className="large-title">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 ref={ref}>{title}</h1>
      </header>
    </>
  );
}

/** Uygulama içinden gelindiyse geldiği yere, değilse üst sayfaya döner. */
export function BackLink({ to, label }: { to: string; label: string }) {
  const nav = useNavigate();
  return (
    <Link to={to} className="back" onClick={(e) => { if ((window.history.state as { idx?: number } | null)?.idx) { e.preventDefault(); nav(-1); } }}>
      <Icon name="back" size={20} />{label}
    </Link>
  );
}

export function IconButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return <button type="button" className="icon-btn" aria-label={label} title={label} onClick={onClick}><Icon name={icon} /></button>;
}

export function Section({ title, sub, to, more = 'Tümü', children }: { title: string; sub?: ReactNode; to?: string; more?: string; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <div><h2>{title}</h2>{sub && <p className="section-sub">{sub}</p>}</div>
        {to && <Link to={to} className="section-more">{more}</Link>}
      </div>
      {children}
    </section>
  );
}

/** Kapak; görsel yoksa ya da açılmazsa başlıktan üretilen sade bir kapak. */
export function Poster({ src, title, type, className = '' }: { src?: string; title: string; type?: ContentType; className?: string }) {
  const [bad, setBad] = useState<string>();
  if (src && bad !== src) return <img className={`poster ${className}`} src={src} alt="" loading="lazy" onError={() => setBad(src)} />;
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) % 6;
  // En uzun sözcük kapağa bölünmeden sığsın
  const fs = Math.min(15, 150 / Math.max(...title.split(/\s+/).map((w) => w.length)));
  return <span className={`poster ph ph${h} ${className}`} aria-hidden><b style={{ '--fs': `${fs}cqw` } as CSSProperties}>{title}</b>{type && <small>{CONTENT_TYPES[type]}</small>}</span>;
}

/** Rafta ya da ızgarada duran kapak + ad. Özgün ad kalın, Türkçe adı ince. */
export function Tile({ c, to, onClick, note, progress }: { c: { title: string; originalTitle?: string; coverUrl?: string; type: ContentType; externalIds?: { tmdb?: string } }; to?: string; onClick?: () => void; note?: ReactNode; progress?: number }) {
  const t = displayTitle(c);
  const body = (
    <>
      <span className="tile-art"><span className="art"><Poster src={c.coverUrl} title={t.main} type={c.type} /><ImdbBadge tmdbId={c.externalIds?.tmdb} />{progress !== undefined && <Progress value={progress} />}</span></span>
      <span className="tile-title">{t.main}</span>
      {t.sub && <span className="tile-sub thin">{t.sub}</span>}
      {note && <span className="tile-sub">{note}</span>}
    </>
  );
  return to ? <Link className="tile" to={to}>{body}</Link> : <button type="button" className="tile" onClick={onClick}>{body}</button>;
}

export function Row({ icon, title, sub, to, onClick, end, tone }: { icon?: IconName; title: ReactNode; sub?: ReactNode; to?: string; onClick?: () => void; end?: ReactNode; tone?: string }) {
  const body = (
    <>
      {icon && <span className={'row-ic ' + (tone ?? '')}><Icon name={icon} size={18} /></span>}
      <span className="row-main"><span>{title}</span>{sub && <span className="row-sub">{sub}</span>}</span>
      {end !== undefined ? <span className="row-end">{end}</span> : null}
      {(to || onClick) && <span className="row-chev"><Icon name="chevron" size={16} /></span>}
    </>
  );
  if (to) return <Link className="grow" to={to}>{body}</Link>;
  if (onClick) return <button type="button" className="grow" onClick={onClick}>{body}</button>;
  return <div className="grow">{body}</div>;
}

/** Uzun metni üç dört satırda keser; "devamı" ile açılır. */
export function More({ text, lines = 4 }: { text: string; lines?: number }) {
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { const e = ref.current; if (e && !open) setOver(e.scrollHeight > e.clientHeight + 2); }, [text, open]);
  return (
    <div>
      <p ref={ref} className={'prose' + (open ? '' : ' cut')} style={{ '--lines': lines } as CSSProperties}>{text}</p>
      {(over || open) && <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Daha az' : 'Devamını oku'}</button>}
    </div>
  );
}

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isPhone = () => window.matchMedia('(max-width: 700px)').matches;

/**
 * Alttan açılan sayfa. Telefonda tutamağından parmakla birebir sürüklenir; bırakınca hızına göre kapanır ya da yerine döner.
 * Geniş ekranda ortada açılır.
 */
export function Sheet({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  const drag = useRef<{ y: number; base: number; pts: { t: number; y: number }[] } | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d || d.open) return;
    d.showModal();
    document.documentElement.classList.add('sheet-open');
    return () => { if (!document.querySelector('dialog[open]')) document.documentElement.classList.remove('sheet-open'); };
  }, []);

  const close = useCallback((v = 0) => {
    const d = ref.current;
    if (!d || closing.current) return;
    closing.current = true;
    if (reduced()) { onClose(); return; }
    const from = getComputedStyle(d).transform;
    const ms = isPhone() ? Math.max(160, Math.min(300, v > 0 ? (d.offsetHeight / v) * 1000 : 300)) : 160;
    d.classList.add('leaving');
    const a = d.animate(isPhone() ? [{ transform: from === 'none' ? 'translateY(0)' : from }, { transform: 'translateY(100%)' }] : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.97)' }],
      { duration: ms, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' });
    a.onfinish = () => onClose();
    a.oncancel = () => onClose();
  }, [onClose]);

  function down(e: PointerEvent<HTMLElement>) {
    if (!isPhone() || closing.current || (e.target as HTMLElement).closest('button')) return;
    const d = ref.current!;
    // Hareket sürerken tutulursa ekrandaki yerinden devam eder
    const base = new DOMMatrix(getComputedStyle(d).transform).m42;
    d.getAnimations().forEach((a) => a.cancel());
    d.style.animation = 'none';
    d.style.transition = 'none';
    d.style.transform = `translateY(${base}px)`;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, base, pts: [{ t: e.timeStamp, y: e.clientY }] };
  }
  function move(e: PointerEvent<HTMLElement>) {
    const g = drag.current;
    if (!g) return;
    const raw = g.base + e.clientY - g.y;
    const h = ref.current!.offsetHeight;
    ref.current!.style.transform = `translateY(${raw >= 0 ? raw : -((-raw * h * 0.55) / (h - 0.55 * raw)) * 0.2}px)`;
    g.pts = [...g.pts.slice(-4), { t: e.timeStamp, y: e.clientY }];
  }
  function up(e: PointerEvent<HTMLElement>) {
    const g = drag.current;
    if (!g) return;
    drag.current = null;
    const a = g.pts[0], b = g.pts[g.pts.length - 1];
    const v = b.t > a.t && e.timeStamp - b.t < 80 ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0;
    const at = g.base + b.y - g.y;
    const d = ref.current!;
    if (at + (v / 1000) * (0.99 / 0.01) > d.offsetHeight / 2) { close(v); return; }
    d.style.transition = 'transform .35s cubic-bezier(.32,.72,0,1)';
    d.style.transform = 'translateY(0)';
  }

  return (
    <dialog ref={ref} className={'sheet ' + className} aria-label={title} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === ref.current) close(); }}>
      <header className="sheet-head" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <span className="grabber" aria-hidden />
        <h2>{title}</h2>
        <button type="button" className="close-btn" onClick={() => close()} aria-label="Kapat"><Icon name="close" size={16} /></button>
      </header>
      <div className="sheet-body">{children}</div>
    </dialog>
  );
}

export function confirmDelete(what: string) {
  return window.confirm(`${what} silinsin mi? Bu işlem geri alınamaz.`);
}

export const numOrUndef = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(',', '.')));
