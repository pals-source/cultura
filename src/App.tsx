import { NavLink, Route, Routes } from 'react-router-dom';
import Home from './pages/Home';
import Archive from './pages/Archive';
import KnowledgePage from './pages/Knowledge';
import Subscriptions from './pages/Subscriptions';
import Settings from './pages/Settings';
import Stats from './pages/Stats';
import Calendar from './pages/Calendar';
import RoadMode from './pages/RoadMode';

const NAV = [
  { to: '/', label: 'Ana sayfa', icon: '⌂' },
  { to: '/arsiv', label: 'Arşiv', icon: '▤' },
  { to: '/bilgi', label: 'Bilgi', icon: '✦' },
  { to: '/uyelikler', label: 'Üyelikler', icon: '◎' },
  { to: '/ayarlar', label: 'Ayarlar', icon: '⚙' },
];

export default function App() {
  return (
    <div className="shell">
      <nav className="nav" aria-label="Ana menü">
        <div className="brand">Cultura</div>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'} className="nav-link">
            <span className="nav-icon" aria-hidden>{n.icon}</span>
            <span className="nav-label">{n.label}</span>
          </NavLink>
        ))}
      </nav>
      <main className="main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/arsiv/*" element={<Archive />} />
          <Route path="/bilgi/*" element={<KnowledgePage />} />
          <Route path="/uyelikler/*" element={<Subscriptions />} />
          <Route path="/ayarlar" element={<Settings />} />
          <Route path="/istatistik" element={<Stats />} />
          <Route path="/takvim" element={<Calendar />} />
          <Route path="/yol" element={<RoadMode />} />
        </Routes>
      </main>
    </div>
  );
}
