import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icons.jsx';
import { initials } from '../utils.js';

const TITLES = {
  '/app': 'Beranda',
  '/app/tugas': 'Tugas Saya',
  '/app/kunjungan': 'Check-in Kunjungan',
  '/app/riwayat': 'Riwayat',
  '/app/sinkron': 'Antrean Sinkron',
  '/app/profil': 'Profil & Persetujuan',
  '/app/bantuan': 'Bantuan',
};

const NAV = [
  ['/app', 'Beranda', 'dashboard'],
  ['/app/tugas', 'Tugas', 'target'],
  ['/app/kunjungan', 'Check-in', 'camera'],
  ['/app/riwayat', 'Riwayat', 'clock'],
  ['/app/profil', 'Profil', 'user'],
];

export default function MobileLayout({ me, onLogout }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [online, setOnline] = useState(navigator.onLine);
  const title = TITLES[pathname] || 'TraceSurvei';

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);

  return (
    <div className="mobile-stage">
      <div className="mobile-shell">
        <header className="m-top">
          <div className="m-top-row">
            <div className="brand-mark" style={{ width: 32, height: 32, flexBasis: 32, borderRadius: 9 }}>
              <Icon name="pin" size={17} />
            </div>
            <div>
              <div style={{ fontSize: 10, color: '#93a4c0' }}>TraceSurvei BPS</div>
              <div style={{ fontSize: 14.5, fontWeight: 700 }}>{title}</div>
            </div>
            <button className="avatar" style={{ marginLeft: 'auto', border: 0, cursor: 'pointer' }}
              onClick={() => navigate('/app/profil')} aria-label="Profil">
              {initials(me.user.nama)}
            </button>
          </div>
          {!online && (
            <div className="offline-banner" style={{ marginTop: 12, marginBottom: 0 }}>
              <Icon name="wifiOff" size={14} /> Mode offline — data disimpan di antrean HP.
            </div>
          )}
        </header>

        <div className="m-content"><Outlet /></div>

        <nav className="bottom-nav">
          {NAV.map(([to, label, icon]) => (
            <NavLink key={to} to={to} end={to === '/app'}
              className={({ isActive }) => (isActive ? 'active' : '')}>
              <Icon name={icon} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
