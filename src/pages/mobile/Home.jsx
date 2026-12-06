import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../components/Icons.jsx';
import { Badge, Empty, Loading, Modal, notify, useFetch } from '../../components/UI.jsx';
import { api } from '../../api.js';
import { enqueue, queueSize } from '../../offline.js';
import { fmtDate, fmtTime, statusVisit, todayKey, typeLabel } from '../../utils.js';

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Perangkat tidak mendukung GPS.'));
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 });
  });
}

async function getBattery() {
  try {
    if (!navigator.getBattery) return null;
    const b = await navigator.getBattery();
    return Math.round(b.level * 100);
  } catch { return null; }
}

export default function Home({ me, refreshMe }) {
  const { data: meData, reload: reloadMe } = useFetch('/me');
  const { data: assignData, reload: reloadAssign } = useFetch('/assignments?status=aktif');
  const { data: sessionsData, reload: reloadSessions } = useFetch('/sessions/mine');
  const today = todayKey();
  const { data: visitData, reload: reloadVisits } = useFetch(`/visits?from=${today}&to=${today}`);
  const [consentOpen, setConsentOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState(queueSize());
  const [sent, setSent] = useState(0);
  const [geoError, setGeoError] = useState('');
  const [assignId, setAssignId] = useState('');
  const [now, setNow] = useState(Date.now());
  const intervalRef = useRef(null);
  const sendingRef = useRef(false);

  const current = meData || me;
  const session = current?.sesi_aktif;
  const assignments = assignData?.penugasan || [];
  const activeAssignment = (session && assignments.find((a) => a.id === session.penugasan_id))
    || assignments.find((a) => a.id === assignId) || assignments[0];
  const visits = visitData?.kunjungan || [];
  const consent = current?.persetujuan;
  const intervalDetik = Math.max(60, Number(session?.interval_lokasi_detik) || 300);

  useEffect(() => {
    const onQ = () => setQueue(queueSize());
    window.addEventListener('ts-queue', onQ);
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => { window.removeEventListener('ts-queue', onQ); clearInterval(t); };
  }, []);

  useEffect(() => {
    if (activeAssignment && !assignId) setAssignId(activeAssignment.id);
  }, [activeAssignment, assignId]);

  const sendPoint = async (sesiId) => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      const pos = await getPosition();
      const baterai = await getBattery();
      const point = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        akurasi: Math.round(pos.coords.accuracy || 0),
        baterai,
        mock: false,
        direkam_pada: new Date().toISOString(),
        key: `${sesiId}-${Date.now()}`,
      };
      try {
        await api(`/sessions/${sesiId}/points`, { method: 'POST', body: { points: [point] } });
        setSent((s) => s + 1);
        setGeoError('');
      } catch {
        enqueue({ url: `/sessions/${sesiId}/points`, body: { points: [point] } });
        setQueue(queueSize());
      }
    } catch (e) {
      setGeoError(e.code === 1 ? 'Izin lokasi ditolak. Aktifkan izin lokasi untuk browser ini.' : 'Lokasi belum tersedia. Pastikan GPS aktif.');
    } finally {
      sendingRef.current = false;
    }
  };

  useEffect(() => {
    if (!session) {
      clearInterval(intervalRef.current);
      return;
    }
    sendPoint(session.id);
    intervalRef.current = setInterval(() => sendPoint(session.id), intervalDetik * 1000);
    return () => clearInterval(intervalRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, intervalDetik]);

  const start = async () => {
    if (!consent) { setConsentOpen(true); return; }
    if (!activeAssignment) { notify('Belum ada penugasan aktif. Hubungi Admin atau PML.', 'error'); return; }
    setBusy(true);
    setGeoError('');
    try {
      await getPosition();
      await api('/sessions/start', {
        method: 'POST',
        body: {
          penugasan_id: activeAssignment.id,
          perangkat: navigator.userAgent.includes('Android') ? 'Android · Browser' : 'Browser desktop',
          versi_aplikasi: '1.0.0',
        },
      });
      notify('Tugas dimulai. Pelacakan lokasi aktif.', 'success');
      reloadMe(); reloadSessions(); reloadAssign();
    } catch (e) {
      if (e?.code === 1) setGeoError('Izin lokasi diperlukan untuk memulai tugas. Aktifkan izin lokasi di pengaturan browser.');
      else notify(e.message || 'Gagal memulai tugas.', 'error');
    } finally { setBusy(false); }
  };

  const stop = async () => {
    setBusy(true);
    try {
      if (session) await sendPoint(session.id);
      await api('/sessions/stop', { method: 'POST' });
      clearInterval(intervalRef.current);
      notify('Tugas selesai. Pelacakan lokasi dihentikan.', 'success');
      reloadMe(); reloadSessions(); reloadVisits();
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };

  const agree = async () => {
    setBusy(true);
    try {
      await api('/consent', { method: 'POST', body: { versi: '1.0' } });
      notify('Persetujuan tersimpan. Anda dapat memulai tugas.', 'success');
      setConsentOpen(false);
      reloadMe();
      refreshMe?.();
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };

  const durationText = useMemo(() => {
    if (!session) return '—';
    const mins = Math.max(0, Math.round((now - new Date(session.waktu_mulai).getTime()) / 60000));
    return `${Math.floor(mins / 60)}j ${String(mins % 60).padStart(2, '0')}m`;
  }, [session, now]);

  return (
    <>
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{fmtDate(new Date(), { weekday: 'long' })}</div>
        <div style={{ fontSize: 19, fontWeight: 750, letterSpacing: '-.4px', marginTop: 2 }}>
          Halo, {current?.user?.nama?.split(' ')[0] || 'Petugas'} 👋
        </div>
      </div>

      {!consent && (
        <div className="m-card" style={{ borderColor: '#fcd34d', background: '#fffbeb' }}>
          <div className="m-card-title" style={{ color: '#92400e' }}><Icon name="shield" /> Persetujuan lokasi diperlukan</div>
          <div className="m-muted" style={{ marginTop: 5 }}>
            Baca dan setujui pernyataan penggunaan data lokasi sebelum dapat memulai tugas.
          </div>
          <button className="btn btn-primary btn-block" style={{ marginTop: 10 }} onClick={() => setConsentOpen(true)}>Baca pernyataan</button>
        </div>
      )}

      {geoError && <div className="offline-banner">{geoError}</div>}

      <div className="m-card track-card">
        <div className="m-row" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="track-state">
              <span className={`status-dot ${session ? 'on' : 'off'}`} style={{ background: session ? '#34d399' : '#64748b' }} />
              {session ? 'Pelacakan aktif' : 'Pelacakan nonaktif'}
            </div>
            <div className="track-big">{session ? 'Sedang bertugas' : 'Belum mulai tugas'}</div>
            <div className="m-muted" style={{ marginTop: 4 }}>
              {session ? `Mulai ${fmtTime(session.waktu_mulai)} · ${durationText}` : 'Lokasi hanya direkam setelah menekan Mulai Tugas.'}
            </div>
            {session && (
              <div className="m-muted" style={{ marginTop: 2 }}>
                Titik lokasi dikirim tiap {Math.max(1, Math.round(intervalDetik / 60))} menit.
              </div>
            )}
          </div>
          <span className={`status-pill ${session ? 'live' : 'off'}`}>
            {session ? <><span className="pulse-dot" /> LIVE</> : 'OFF'}
          </span>
        </div>

        {activeAssignment && (
          <div style={{ background: 'rgba(255,255,255,.06)', borderRadius: 11, padding: 11, marginTop: 13 }}>
            <div style={{ fontSize: 11.8, fontWeight: 650 }}>{activeAssignment.wilayah}</div>
            <div style={{ fontSize: 10.5, color: '#93a4c0', marginTop: 2 }}>
              {activeAssignment.survei} · {activeAssignment.kecamatan}
            </div>
          </div>
        )}

        {session ? (
          <button className="big-btn stop" disabled={busy} onClick={stop}>
            <Icon name="stop" /> {busy ? 'Menyelesaikan…' : 'Selesai Tugas'}
          </button>
        ) : (
          <button className="big-btn start" disabled={busy || !consent} onClick={start}>
            <Icon name="play" /> {busy ? 'Memulai…' : 'Mulai Tugas'}
          </button>
        )}
        {!session && (
          <div style={{ fontSize: 10, color: '#7d90ae', textAlign: 'center', marginTop: 8 }}>
            Interval demo 20 detik · produksi 5–10 menit
          </div>
        )}
      </div>

      {assignments.length > 1 && !session && (
        <div className="m-card">
          <div className="m-card-title"><Icon name="target" /> Pilih penugasan</div>
          <select style={{ width: '100%', marginTop: 8 }} value={assignId} onChange={(e) => setAssignId(e.target.value)}>
            {assignments.map((a) => <option key={a.id} value={a.id}>{a.survei} · {a.wilayah}</option>)}
          </select>
        </div>
      )}

      {!activeAssignment && (
        <div className="m-card">
          <Empty text="Belum ada penugasan aktif. Hubungi Admin atau PML." icon="target" />
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11, marginBottom: 13 }}>
        <div className="m-card" style={{ margin: 0 }}>
          <div className="m-muted">Kunjungan hari ini</div>
          <div style={{ fontSize: 24, fontWeight: 760, marginTop: 2 }}>{visits.length}</div>
          <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>{sent > 0 ? `${sent} titik terkirim` : 'titik lokasi otomatis'}</div>
        </div>
        <div className="m-card" style={{ margin: 0 }}>
          <div className="m-muted">Antrean offline</div>
          <div style={{ fontSize: 24, fontWeight: 760, marginTop: 2 }}>{queue}</div>
          <Link to="/app/sinkron" style={{ fontSize: 10.5, color: 'var(--brand)', fontWeight: 600 }}>Kelola antrean →</Link>
        </div>
      </div>

      <div className="m-section-title">Aksi cepat</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 9, marginBottom: 14 }}>
        <Link to="/app/kunjungan" className="m-card" style={{ margin: 0, textAlign: 'center', padding: '13px 6px' }}>
          <Icon name="camera" size={20} /><div style={{ fontSize: 10.8, fontWeight: 650, marginTop: 5 }}>Check-in</div>
        </Link>
        <Link to="/app/tugas" className="m-card" style={{ margin: 0, textAlign: 'center', padding: '13px 6px' }}>
          <Icon name="map" size={20} /><div style={{ fontSize: 10.8, fontWeight: 650, marginTop: 5 }}>Tugas Saya</div>
        </Link>
        <Link to="/app/bantuan" className="m-card" style={{ margin: 0, textAlign: 'center', padding: '13px 6px' }}>
          <Icon name="help" size={20} /><div style={{ fontSize: 10.8, fontWeight: 650, marginTop: 5 }}>Bantuan</div>
        </Link>
      </div>

      <div className="m-section-title">Kunjungan terakhir</div>
      <div className="m-card">
        {!visits.length && <Empty text="Belum ada kunjungan hari ini." icon="clipboard" />}
        {visits.slice(0, 3).map((v) => {
          const st = statusVisit(v.status_kunjungan);
          return (
            <div className="m-list-item" key={v.id}>
              <div className={`alert-icon ${st.tone}`} style={{ width: 30, height: 30, flexBasis: 30 }}>
                <Icon name={v.status_kunjungan === 'berhasil' ? 'check' : 'x'} size={14} />
              </div>
              <div>
                <div className="t">{v.nama_target || v.kode_target}</div>
                <div className="s">{v.wilayah} · {fmtTime(v.waktu_checkin)}</div>
              </div>
              <div className="right"><Badge tone={st.tone}>{st.label}</Badge></div>
            </div>
          );
        })}
      </div>

      <div className="m-card" style={{ background: '#eef2ff', borderColor: '#dbe2ff' }}>
        <div style={{ fontSize: 11.3, color: '#3730a3', lineHeight: 1.6 }}>
          <b>Privasi:</b> lokasi hanya direkam selama tugas aktif. Anda dapat melihat riwayat dan menghentikan
          pelacakan dengan menekan Selesai Tugas.
        </div>
      </div>

      <Modal open={consentOpen} onClose={() => setConsentOpen(false)} title="Persetujuan penggunaan data lokasi"
        sub="Versi 1.0 · wajib sebelum memulai tugas"
        footer={<>
          <button className="btn" onClick={() => setConsentOpen(false)}>Nanti</button>
          <button className="btn btn-primary" disabled={busy} onClick={agree}>{busy ? 'Menyimpan…' : 'Saya setuju'}</button>
        </>}>
        <div className="consent-box">
          <h4>Tujuan</h4>
          <p>Data lokasi digunakan untuk memverifikasi kehadiran petugas di wilayah kerja selama kegiatan survei BPS, menghitung jarak tempuh, dan menyusun rekap kehadiran lapangan.</p>
          <h4>Kapan direkam</h4>
          <p>Hanya saat Anda menekan <b>Mulai Tugas</b> hingga <b>Selesai Tugas</b>. Di luar periode itu aplikasi tidak merekam lokasi.</p>
          <h4>Data yang dikumpulkan</h4>
          <p>Titik lintang/bujur, akurasi GPS, sisa baterai, penanda lokasi palsu, waktu perekaman, serta check-in kunjungan dan foto geotag.</p>
          <h4>Penyimpanan dan akses</h4>
          <p>Data disimpan di server BPS dan hanya dapat diakses Admin Sistem, Pimpinan, serta PML sesuai cakupan. Data lokasi dihapus setelah masa retensi berakhir.</p>
          <h4>Hak Anda</h4>
          <p>Anda dapat melihat riwayat sendiri, menanyakan data Anda kepada Admin, dan menolak pelacakan. Penolakan berarti fitur Mulai Tugas tidak dapat digunakan dan akan dilaporkan kepada Admin.</p>
        </div>
        <div className="m-muted" style={{ marginTop: 10 }}>
          Persetujuan disimpan beserta versi teks dan waktu persetujuan.
        </div>
      </Modal>
    </>
  );
}
