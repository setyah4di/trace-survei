import { useState } from 'react';
import Icon from '../../components/Icons.jsx';
import { Badge, Empty, Loading, useFetch } from '../../components/UI.jsx';
import { duration, fmtDate, fmtTime, statusVisit } from '../../utils.js';

export default function History() {
  const [tab, setTab] = useState('sesi');
  const { data, loading } = useFetch('/sessions/mine');
  const { data: visitData, loading: vLoading } = useFetch('/visits');
  const sessions = data?.sesi || [];
  const visits = visitData?.kunjungan || [];

  return (
    <>
      <div style={{ marginBottom: 13 }}>
        <div style={{ fontSize: 18, fontWeight: 750, letterSpacing: '-.3px' }}>Riwayat</div>
        <div className="m-muted">Sesi tugas dan kunjungan yang pernah Anda catat.</div>
      </div>

      <div className="tabs" style={{ width: '100%', marginBottom: 13 }}>
        <button className={`tab ${tab === 'sesi' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setTab('sesi')}>Sesi tugas</button>
        <button className={`tab ${tab === 'kunjungan' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setTab('kunjungan')}>Kunjungan</button>
      </div>

      {tab === 'sesi' && (
        <>
          {loading && <Loading />}
          {!loading && !sessions.length && <div className="m-card"><Empty text="Belum ada sesi tugas." icon="clock" /></div>}
          {sessions.map((s) => (
            <div className="m-card" key={s.id}>
              <div className="m-row">
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>{s.wilayah}</div>
                  <div className="m-muted">{s.survei}</div>
                </div>
                <Badge tone={s.status === 'berjalan' ? 'green' : 'gray'} dot>{s.status === 'berjalan' ? 'Berjalan' : 'Selesai'}</Badge>
              </div>
              <div className="divider" />
              <div className="m-kv"><span className="k">Tanggal</span><span className="v">{fmtDate(s.waktu_mulai)}</span></div>
              <div className="m-kv"><span className="k">Waktu</span><span className="v">{fmtTime(s.waktu_mulai)} – {s.waktu_selesai ? fmtTime(s.waktu_selesai) : 'sekarang'}</span></div>
              <div className="m-kv"><span className="k">Durasi</span><span className="v">{duration(s.waktu_mulai, s.waktu_selesai)}</span></div>
              <div className="m-kv"><span className="k">Kunjungan</span><span className="v">{s.kunjungan}</span></div>
              <div className="m-kv"><span className="k">Perangkat</span><span className="v" style={{ fontSize: 10.5 }}>{s.perangkat}</span></div>
            </div>
          ))}
        </>
      )}

      {tab === 'kunjungan' && (
        <>
          {vLoading && <Loading />}
          {!vLoading && !visits.length && <div className="m-card"><Empty text="Belum ada kunjungan." icon="clipboard" /></div>}
          {visits.map((v) => {
            const st = statusVisit(v.status_kunjungan);
            return (
              <div className="m-card" key={v.id} style={{ padding: 12 }}>
                <div className="m-row">
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 650 }}>{v.nama_target || v.kode_target}</div>
                    <div className="m-muted">{v.kode_target} · {v.wilayah}</div>
                  </div>
                  <Badge tone={st.tone}>{st.label}</Badge>
                </div>
                <div className="m-muted" style={{ marginTop: 5 }}>
                  {fmtDate(v.waktu_checkin)} · {fmtTime(v.waktu_checkin)}
                  {v.diverifikasi_oleh ? ' · terverifikasi' : ' · menunggu verifikasi'}
                </div>
              </div>
            );
          })}
        </>
      )}

      <div className="m-card" style={{ marginTop: 12, background: '#f8faff' }}>
        <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
          <Icon name="shield" size={16} />
          <div className="m-muted">Riwayat hanya menampilkan data milik Anda. Data lokasi mengikuti masa retensi survei.</div>
        </div>
      </div>
    </>
  );
}
