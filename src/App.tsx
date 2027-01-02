import { useEffect, useRef, useState, type RefObject } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import AddSearch from './components/AddSearch';
import { watchKeyboard } from './lib/keyboard';
import { AddContext } from './components/add';
import JobNotice from './components/JobNotice';
import Icon from './components/Icon';
import { BarSlot } from './components/ui';
import { activeTab, NAV } from './nav';
import type { ContentType } from './db/types';
import Archive from './pages/Archive';
import Calendar from './pages/Calendar';
import Discover from './pages/Discover';
import Home from './pages/Home';
import KnowledgePage from './pages/Knowledge';
import PostDetail from './pages/PostDetail';
import Profile from './pages/Profile';
import RoadMode from './pages/RoadMode';
import Settings from './pages/Settings';
import Talks from './pages/Talks';
import Suggestions from './pages/Suggestions';
import Stats from './pages/Stats';
import Subscriptions from './pages/Subscriptions';

/** Yeni sayfa baştan açılır; geri dönünce kaldığın yer korunur. */
function ScrollMemory({ area }: { area: RefObject<HTMLDivElement | null> }) {
  const { pathname, key } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    // Klavyeyle kaydırma çalışsın diye odak boştaysa kayan alana geçer
    if (document.activeElement === document.body) el.focus({ preventScroll: true });
    const k = `scroll:${key}:${pathname}`;
    history.scrollRestoration = 'manual';
    let raf = 0;
    if (type === 'POP') {
      const y = Number(sessionStorage.getItem(k) ?? 0);
      let n = 0;
      // Liste veritabanından geldiği için sayfa birkaç kare sonra uzar
      const go = () => { el.scrollTop = y; if (Math.abs(el.scrollTop - y) > 2 && n++ < 30) raf = requestAnimationFrame(go); };
      go();
    } else el.scrollTop = 0;
    const save = () => { try { sessionStorage.setItem(k, String(el.scrollTop)); } catch { /* ignore */ } };
    el.addEventListener('scroll', save, { passive: true });
    return () => { cancelAnimationFrame(raf); el.removeEventListener('scroll', save); };
  }, [pathname, key, type, area]);
  return null;
}

/** iOS klavye için pencereyi yukarı iter ve kapanınca bazen geri almaz; belge kaymadığından her zaman 0'da durmalı. */
function useKeyboardReset() {
  useEffect(() => {
    let t = 0;
    const reset = () => {
      clearTimeout(t);
      t = window.setTimeout(() => { if (!document.activeElement?.matches('input, textarea, select') && window.scrollY) window.scrollTo(0, 0); }, 120);
    };
    document.addEventListener('focusout', reset);
    return () => { clearTimeout(t); document.removeEventListener('focusout', reset); };
  }, []);
}

/** İçerik sayfası hangi sekmeden açıldıysa o sekme seçili kalır; geri dönülen sayfa da kendi sekmesini hatırlar. */
function useTab() {
  const { pathname, key } = useLocation();
  const seen = useRef(new Map<string, string>());
  const last = useRef<string | undefined>(undefined);
  const tab = seen.current.get(key + pathname) ?? activeTab(pathname, last.current);
  useEffect(() => { seen.current.set(key + pathname, tab); last.current = tab; }, [key, pathname, tab]);
  return tab;
}

export default function App() {
  const tab = useTab();
  const area = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  useKeyboardReset();
  useEffect(watchKeyboard, []);
  const link = (to: string) => ({ to, className: `nav-link${to === tab ? ' active' : ''}`, 'aria-current': to === tab ? 'page' as const : undefined });
  const [adding, setAdding] = useState<{ type?: ContentType; query?: string } | null>(null);
  return (
    <AddContext.Provider value={(type, query) => setAdding({ type, query })}>
      <BarSlot.Provider value={bar}>
      <ScrollMemory area={area} />
      {/* Yalnızca .scroller kayar. Çubuklar onun dışında durduğu için iOS kaydırırken onları yerinden oynatamaz. */}
      <div className="topslot" ref={setBar} />
      <div className="scroller" ref={area} tabIndex={-1}><main className="main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/kesfet" element={<Discover />} />
          <Route path="/kesfet/oneriler" element={<Suggestions />} />
          <Route path="/kesfet/oneriler/:id" element={<PostDetail />} />
          <Route path="/ozetler" element={<Talks />} />
          <Route path="/ozetler/:id" element={<PostDetail talk />} />
          <Route path="/arsiv/*" element={<Archive />} />
          <Route path="/bilgi/*" element={<KnowledgePage />} />
          <Route path="/uyelikler/*" element={<Subscriptions />} />
          <Route path="/profil" element={<Profile />} />
          <Route path="/ayarlar/:bolum" element={<Settings />} />
          <Route path="/ayarlar" element={<Navigate to="/profil" replace />} />
          <Route path="/istatistik" element={<Stats />} />
          <Route path="/takvim" element={<Calendar />} />
          <Route path="/yol" element={<RoadMode />} />
        </Routes>
      </main></div>
      <div className="dock">
        <div className="brand">Cultura</div>
        <nav className="tabbar" aria-label="Ana menü">
          {NAV.map((n) => (
            <Link key={n.to} {...link(n.to)}><Icon name={n.icon} size={24} />{n.label}</Link>
          ))}
        </nav>
        <button className="dock-add" onClick={() => setAdding({})} aria-label="Ara ve ekle"><Icon name="search" size={24} /><span>Ara ve ekle</span></button>
      </div>
      <JobNotice />
      {adding && <AddSearch initialType={adding.type} initialQuery={adding.query} onClose={() => setAdding(null)} />}
      </BarSlot.Provider>
    </AddContext.Provider>
  );
}
