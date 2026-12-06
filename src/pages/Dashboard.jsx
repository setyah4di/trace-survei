import { Link } from 'react-router-dom';
import Icon from '../components/Icons.jsx';
import { Avatar, Badge, Empty, Loading, Progress, StatCard, useFetch } from '../components/UI.jsx';
import { alertLabel, fmtDateLong, numberFmt, roleLabel, statusAlert, timeAgo } from '../utils.js';

export default function Dashboard({ me }) {
  const { data, loading, error, reload } = useFetch('/dashboard');
  const hour = new Date().getHours();
  const greet = hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 18 ? 'Selamat sore' : 'Selamat malam';
  const r = data?.ringkasan || {};
  const week = data?.mingguan || [];
  const maxVisit = Math.max(1, ...week.map((w) => w.kunjungan));
  const progress = r.target_hari_ini ? Math.round((r.kunjungan_hari_ini / r.target_hari_ini) * 100) : 0;

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">{greet}, {me.user.nama.split(' ')[0]} 👋</div>
          <div className="page-sub">{fmtDateLong(new Date())} · {roleLabel[me.user.peran]}</div>
        </div>
        <div className="head-actions">
          <button className="btn" onClick={reload}><Icon name="refresh" /> Segarkan</button>
          <Link className="btn btn-primary" to="/peta"><Icon name="map" /> Buka Peta Langsung</Link>
        </div>
      </div>

      {error && <div className="form-error" style={{ marginBottom: 14 }}>{error}</div>}

      <div className="stat-grid">
        <StatCard label="Petugas aktif" value={loading ? '…' : numberFmt(r.petugas_aktif)}
          icon="users" tone="green" foot={<><b>{numberFmt(r.total_petugas)}</b> petugas & mitra terdaftar</>} />
        <StatCard label="Kunjungan hari ini" value={loading ? '…' : numberFmt(r.kunjungan_hari_ini)}
          icon="clipboard" tone="blue" foot={<><b>{progress}%</b> dari target harian {numberFmt(r.target_hari_ini)}</>} />
        <StatCard label="Peringatan baru" value={loading ? '…' : numberFmt(r.peringatan_baru)}
          icon="alert" tone="red" foot={<>Perlu ditindaklanjuti PML</>} />
        <StatCard label="Sesi berjalan" value={loading ? '…' : numberFmt(r.petugas_aktif)}
          icon="pin" tone="amber" foot={<>Pelacakan aktif hanya selama tugas</>} />
      </div>

      <div className="grid dash-grid" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Kunjungan 7 hari terakhir</div>
              <div className="card-sub">Total check-in responden per hari</div>
            </div>
            <Badge tone="indigo" dot>{numberFmt(week.reduce((a, w) => a + w.kunjungan, 0))} kunjungan</Badge>
          </div>
          <div className="card-body">
            {loading ? <Loading /> : (
              <div className="bars">
                {[...week].sort((a, b) => b.offset - a.offset).map((w, i) => {
                  const d = new Date();
                  d.setDate(d.getDate() - w.offset);
                  return (
                    <div className="bar-col" key={i}>
                      <div className="bar-val">{w.kunjungan}</div>
                      <div className="bar-track">
                        <div className="bar-fill" style={{ height: `${(w.kunjungan / maxVisit) * 100}%` }} />
                      </div>
                      <div className="bar-label">{d.toLocaleDateString('id-ID', { weekday: 'short' })}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Progres per PCL</div>
              <div className="card-sub">Kunjungan hari ini vs target{me.user.peran === 'pml' ? ' · hanya PCL Anda' : ''}</div>
            </div>
          </div>
          <div className="card-body">
            {(data?.petugas_progres || []).map((t) => {
              const pct = t.target ? Math.round((t.kunjungan / t.target) * 100) : 0;
              return (
                <div key={t.id} style={{ marginBottom: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 12.4, fontWeight: 650 }}>{t.nama}</div>
                      <div style={{ fontSize: 10.8, color: 'var(--muted)', marginTop: 2 }}>
                        {t.tipe === 'mitra' ? 'Mitra' : 'Pegawai'} · {t.aktif ? 'sedang bertugas' : 'tidak aktif'} · {t.kunjungan}/{t.target} kunjungan
                      </div>
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>{pct}%</div>
                  </div>
                  <Progress value={pct} tone={pct >= 70 ? 'green' : pct >= 40 ? '' : 'amber'} />
                </div>
              );
            })}
            {!data?.petugas_progres?.length && !loading && <Empty text="Belum ada PCL." />}
          </div>
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Peringatan terbaru</div>
              <div className="card-sub">Geofence, GPS, baterai, dan lokasi palsu</div>
            </div>
            <Link className="card-link" to="/peringatan">Lihat semua</Link>
          </div>
          <div className="card-body flush" style={{ paddingTop: 8 }}>
            {loading && <Loading />}
            {!loading && !(data?.peringatan_terbaru || []).length && <Empty text="Tidak ada peringatan." icon="check" />}
            {(data?.peringatan_terbaru || []).map((a) => {
              const st = statusAlert(a.status);
              return (
                <div className="list-row" key={a.id}>
                  <div className={`alert-icon ${st.tone}`}><Icon name="alert" /></div>
                  <div className="body">
                    <div className="ttl">{a.nama} · {alertLabel[a.jenis] || a.jenis}</div>
                    <div className="sub">{a.keterangan}</div>
                    <div className="sub" style={{ marginTop: 4 }}>{timeAgo(a.waktu)}</div>
                  </div>
                  <Badge tone={st.tone}>{st.label}</Badge>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Petugas paling produktif hari ini</div>
              <div className="card-sub">Berdasarkan jumlah kunjungan</div>
            </div>
            <Link className="card-link" to="/laporan">Rekap</Link>
          </div>
          <div className="card-body flush" style={{ paddingTop: 8 }}>
            {loading && <Loading />}
            {(data?.petugas_teratas || []).map((p, i) => (
              <div className="list-row" key={p.id} style={{ alignItems: 'center' }}>
                <div style={{ width: 18, fontSize: 11.5, fontWeight: 700, color: 'var(--muted)' }}>{i + 1}</div>
                <Avatar name={p.nama} sm tone={i === 0 ? 'green' : ''} />
                <div className="body">
                  <div className="ttl">{p.nama}</div>
                  <div className="sub">{p.tipe === 'mitra' ? 'Mitra' : 'Pegawai'}</div>
                </div>
                <Badge tone={i === 0 ? 'green' : 'gray'}>{p.kunjungan} kunjungan</Badge>
              </div>
            ))}
            {!loading && !(data?.petugas_teratas || []).length && <Empty text="Belum ada kunjungan hari ini." />}
          </div>
        </div>
      </div>
    </>
  );
}
