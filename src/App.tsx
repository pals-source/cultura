import { useEffect, useRef, useState } from 'react';
import { Link, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import AddSearch from './components/AddSearch';
import { AddContext } from './components/add';
import JobNotice from './components/JobNotice';
import Icon from './components/Icon';
import { activeTab, MORE, NAV } from './nav';
import type { ContentType } from './db/types';
import Archive from './pages/Archive';
import Calendar from './pages/Calendar';
import Discover from './pages/Discover';
import Home from './pages/Home';
import KnowledgePage from './pages/Knowledge';
import RoadMode from './pages/RoadMode';
import Settings from './pages/Settings';
import Stats from './pages/Stats';
import Subscriptions from './pages/Subscriptions';

/** Yeni sayfa baştan açılır; geri dönünce kaldığın yer korunur. */
function ScrollMemory() {
  const { pathname, key } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    const k = `scroll:${key}:${pathname}`;
    history.scrollRestoration = 'manual';
    let raf = 0;
    if (type === 'POP') {
      const y = Number(sessionStorage.getItem(k) ?? 0);
      let n = 0;
      // Liste veritabanından geldiği için sayfa birkaç kare sonra uzar
      const go = () => { window.scrollTo(0, y); if (Math.abs(window.scrollY - y) > 2 && n++ < 30) raf = requestAnimationFrame(go); };
      go();
    } else window.scrollTo(0, 0);
    const save = () => { try { sessionStorage.setItem(k, String(window.scrollY)); } catch { /* ignore */ } };
    window.addEventListener('scroll', save, { passive: true });
    return () => { cancelAnimationFrame(raf); window.removeEventListener('scroll', save); };
  }, [pathname, key, type]);
  return null;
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
  const link = (to: string, cls = '') => ({ to, className: `nav-link${cls}${to === tab ? ' active' : ''}`, 'aria-current': to === tab ? 'page' as const : undefined });
  const [adding, setAdding] = useState<{ type?: ContentType } | null>(null);
  return (
    <AddContext.Provider value={(type) => setAdding({ type })}>
      <ScrollMemory />
      <main className="main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/kesfet" element={<Discover />} />
          <Route path="/arsiv/*" element={<Archive />} />
          <Route path="/bilgi/*" element={<KnowledgePage />} />
          <Route path="/uyelikler/*" element={<Subscriptions />} />
          <Route path="/ayarlar" element={<Settings />} />
          <Route path="/istatistik" element={<Stats />} />
          <Route path="/takvim" element={<Calendar />} />
          <Route path="/yol" element={<RoadMode />} />
        </Routes>
      </main>
      <div className="dock">
        <div className="brand">Cultura</div>
        <nav className="tabbar" aria-label="Ana menü">
          {NAV.map((n) => (
            <Link key={n.to} {...link(n.to)}><Icon name={n.icon} size={24} />{n.label}</Link>
          ))}
          <span className="side-only side-label">Daha fazla</span>
          {MORE.map((n) => <Link key={n.to} {...link(n.to, ' side-only')}><Icon name={n.icon} size={22} />{n.label}</Link>)}
        </nav>
        <button className="dock-add" onClick={() => setAdding({})} aria-label="Ara ve ekle"><Icon name="search" size={24} /><span>Ara ve ekle</span></button>
      </div>
      <JobNotice />
      {adding && <AddSearch initialType={adding.type} onClose={() => setAdding(null)} />}
    </AddContext.Provider>
  );
}
