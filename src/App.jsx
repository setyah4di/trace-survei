import { useEffect, useState } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { api } from './api.js';
import Layout from './components/Layout.jsx';
import MobileLayout from './components/MobileLayout.jsx';
import { Toaster } from './components/UI.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import LiveMap from './pages/LiveMap.jsx';
import RouteHistory from './pages/RouteHistory.jsx';
import Visits from './pages/Visits.jsx';
import Alerts from './pages/Alerts.jsx';
import Assignments from './pages/Assignments.jsx';
import Surveys from './pages/Surveys.jsx';
import Users from './pages/Users.jsx';
import Reports from './pages/Reports.jsx';
import Settings from './pages/Settings.jsx';
import MobileHome from './pages/mobile/Home.jsx';
import MyTasks from './pages/mobile/MyTasks.jsx';
import CheckIn from './pages/mobile/CheckIn.jsx';
import MobileHistory from './pages/mobile/History.jsx';
import SyncQueue from './pages/mobile/SyncQueue.jsx';
import Profile from './pages/mobile/Profile.jsx';
import Help from './pages/mobile/Help.jsx';

export default function App() {
  const [me, setMe] = useState(null);
  const [checking, setChecking] = useState(true);

  const loadMe = async () => {
    try { setMe(await api('/me')); } catch { setMe(null); }
  };

  useEffect(() => {
    loadMe().finally(() => setChecking(false));
    const onUnauth = () => setMe(null);
    window.addEventListener('ts-unauthorized', onUnauth);
    return () => window.removeEventListener('ts-unauthorized', onUnauth);
  }, []);

  const logout = async () => {
    try { await api('/logout', { method: 'POST' }); } catch { /* tetap keluar */ }
    setMe(null);
  };

  if (checking) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0b1220' }}>
        <div style={{ color: '#a5b4fc', fontSize: 13, textAlign: 'center' }}>
          <div className="brand-mark" style={{ margin: '0 auto 14px' }}>◈</div>
          Menyiapkan TraceSurvei…
        </div>
      </div>
    );
  }

  if (!me) {
    return (<><Login onLogin={async () => { await loadMe(); }} /><Toaster /></>);
  }

  if (me.user.peran === 'pcl') {
    return (
      <>
        <Routes>
          <Route element={<MobileLayout me={me} onLogout={logout} />}>
            <Route path="/app" element={<MobileHome me={me} refreshMe={loadMe} />} />
            <Route path="/app/tugas" element={<MyTasks me={me} />} />
            <Route path="/app/kunjungan" element={<CheckIn me={me} refreshMe={loadMe} />} />
            <Route path="/app/riwayat" element={<MobileHistory me={me} />} />
            <Route path="/app/sinkron" element={<SyncQueue />} />
            <Route path="/app/profil" element={<Profile me={me} onLogout={logout} refreshMe={loadMe} />} />
            <Route path="/app/bantuan" element={<Help me={me} />} />
            <Route path="*" element={<Navigate to="/app" replace />} />
          </Route>
        </Routes>
        <Toaster />
      </>
    );
  }

  return (
    <>
      <Routes>
        <Route element={<Layout me={me} onLogout={logout} />}>
          <Route path="/" element={<Dashboard me={me} />} />
          <Route path="/peta" element={<LiveMap me={me} />} />
          <Route path="/rute" element={<RouteHistory me={me} />} />
          <Route path="/kunjungan" element={<Visits me={me} />} />
          <Route path="/peringatan" element={<Alerts me={me} />} />
          <Route path="/penugasan" element={<Assignments me={me} />} />
          <Route path="/survei" element={<Surveys me={me} />} />
          <Route path="/laporan" element={<Reports me={me} />} />
          <Route path="/pengguna" element={<Users me={me} />} />
          <Route path="/pengaturan" element={<Settings me={me} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      <Toaster />
    </>
  );
}
