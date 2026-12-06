import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icons.jsx';
import { Avatar, useFetch } from './UI.jsx';
import { roleLabel } from '../utils.js';

const NAV = {
  admin: [
    { group: 'Pemantauan', items: [
      { to: '/', label: 'Dashboard', icon: 'dashboard' },
      { to: '/peta', label: 'Peta Langsung', icon: 'map' },
      { to: '/rute', label: 'Riwayat Rute', icon: 'route' },
      { to: '/kunjungan', label: 'Kunjungan', icon: 'clipboard' },
      { to: '/peringatan', label: 'Peringatan', icon: 'bell', badge: true },
    ] },
    { group: 'Operasional', items: [
      { to: '/penugasan', label: 'Penugasan', icon: 'target' },
      { to: '/survei', label: 'Survei & Wilayah', icon: 'layers' },
      { to: '/laporan', label: 'Rekap & Laporan', icon: 'chart' },
    ] },
    { group: 'Sistem', items: [
      { to: '/pengguna', label: 'Manajemen Pengguna', icon: 'users' },
      { to: '/pengaturan', label: 'Pengaturan & Retensi', icon: 'settings' },
    ] },
  ],
  pimpinan: [
    { group: 'Pemantauan', items: [
      { to: '/', label: 'Dashboard', icon: 'dashboard' },
      { to: '/peta', label: 'Peta Langsung', icon: 'map' },
      { to: '/rute', label: 'Riwayat Rute', icon: 'route' },
      { to: '/kunjungan', label: 'Kunjungan', icon: 'clipboard' },
      { to: '/peringatan', label: 'Peringatan', icon: 'bell', badge: true },
    ] },
    { group: 'Laporan', items: [
      { to: '/survei', label: 'Survei & Wilayah', icon: 'layers' },
      { to: '/laporan', label: 'Rekap & Laporan', icon: 'chart' },
    ] },
  ],
  pml: [
    { group: 'Pemantauan', items: [
      { to: '/', label: 'Dashboard', icon: 'dashboard' },
      { to: '/peta', label: 'Peta Langsung', icon: 'map' },
      { to: '/rute', label: 'Riwayat Rute', icon: 'route' },
      { to: '/kunjungan', label: 'Kunjungan', icon: 'clipboard' },
      { to: '/peringatan', label: 'Peringatan', icon: 'bell', badge: true },
    ] },
    { group: 'Operasional', items: [
      { to: '/penugasan', label: 'Penugasan PCL', icon: 'target' },
      { to: '/survei', label: 'Survei & Wilayah', icon: 'layers' },
      { to: '/laporan', label: 'Rekap PCL', icon: 'chart' },
    ] },
  ],
};

const TITLES = {
  '/': ['Dashboard', 'Ringkasan aktivitas lapangan hari ini'],
  '/peta': ['Peta Langsung', 'Posisi terakhir petugas yang sedang bertugas'],
  '/rute': ['Riwayat Rute', 'Jejak perjalanan dan titik kunjungan'],
  '/kunjungan': ['Kunjungan', 'Catatan check-in responden dan verifikasi'],
  '/peringatan': ['Peringatan', 'Kejadian yang perlu ditindaklanjuti'],
  '/penugasan': ['Penugasan', 'Pasangan petugas, wilayah SLS, dan survei'],
  '/survei': ['Survei & Wilayah', 'Pengaturan survei dan batas wilayah kerja'],
  '/laporan': ['Rekap & Laporan', 'Kehadiran lapangan dan ekspor laporan'],
  '/pengguna': ['Manajemen Pengguna', 'Akun pegawai, mitra, peran, dan persetujuan'],
  '/pengaturan': ['Pengaturan & Retensi', 'Ambang peringatan dan masa simpan data'],
};

export default function Layout({ me, onLogout }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [title, sub] = TITLES[pathname] || ['TraceSurvei', ''];
  const nav = NAV[me.user.peran] || NAV.admin;
  const alerts = useFetch('/alerts?status=baru');
  const count = alerts.data?.peringatan?.length || 0;

  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><Icon name="pin" size={21} /></div>
          <div>
            <div className="brand-name">TraceSurvei</div>
            <div className="brand-sub">BPS · Pelacakan Petugas</div>
          </div>
        </div>
        {nav.map((g) => (
          <div className="nav-group" key={g.group}>
            <div className="nav-label">{g.group}</div>
            {g.items.map((it) => (
              <NavLink key={it.to} to={it.to} end={it.to === '/'}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setOpen(false)}>
                <Icon name={it.icon} />
                <span>{it.label}</span>
                {it.badge && count > 0 && <span className="nav-badge">{count}</span>}
              </NavLink>
            ))}
          </div>
        ))}
        <div className="sidebar-foot">
          <div className="side-user">
            <Avatar name={me.user.nama} />
            <div>
              <div className="name">{me.user.nama}</div>
              <div className="role">{roleLabel[me.user.peran]}</div>
            </div>
          </div>
          <button className="logout-link" onClick={onLogout}><Icon name="logout" /> Keluar</button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="icon-btn ts-mobile-menu" onClick={() => setOpen(!open)} aria-label="Menu">
            <Icon name="menu" />
          </button>
          <div>
            <div className="topbar-title">{title}</div>
            <div className="topbar-crumb">TraceSurvei BPS / {sub}</div>
          </div>
          <div className="topbar-right">
            <span className="live-chip"><span className="pulse-dot" /> Sistem aktif</span>
            <button className="icon-btn" onClick={() => navigate('/peringatan')} aria-label="Peringatan">
              <Icon name="bell" />
            </button>
            <Avatar name={me.user.nama} sm />
          </div>
        </header>
        <main className="page"><Outlet /></main>
      </div>
    </div>
  );
}
