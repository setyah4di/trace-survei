import { useState } from 'react';
import Icon from '../components/Icons.jsx';
import { Badge, Empty, Loading, StatCard, useFetch } from '../components/UI.jsx';
import { api } from '../api.js';
import { fmtDate, monthKey, numberFmt, typeLabel } from '../utils.js';

export default function Reports() {
  const [month, setMonth] = useState(monthKey());
  const [tab, setTab] = useState('ringkasan');
  const { data, loading, error } = useFetch(`/reports?month=${month}`, [month]);
  const r = data?.ringkasan || {};

  const exportCsv = () => {
    api('/audit/event', { method: 'POST', body: { aksi: 'ekspor_laporan', objek: 'rekap_harian', detail: { bulan: month } } }).catch(() => {});
    window.location.href = `/api/reports/export?month=${month}`;
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Rekap & Laporan</div>
          <div className="page-sub">Kehadiran lapangan, jarak tempuh, dan jumlah kunjungan</div>
        </div>
        <div className="head-actions">
          <input type="month" value={month} max={monthKey()} onChange={(e) => setMonth(e.target.value)} />
          <button className="btn btn-primary" onClick={exportCsv}><Icon name="download" /> Ekspor Excel/CSV</button>
        </div>
      </div>

      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="stat-grid">
        <StatCard label="Petugas aktif" value={loading ? '…' : numberFmt(r.petugas)} icon="users" tone="blue" foot={<>bulan {month}</>} />
        <StatCard label="Hari tercatat" value={loading ? '…' : numberFmt(r.hari)} icon="calendar" foot={<>hari kerja lapangan</>} />
        <StatCard label="Total kunjungan" value={loading ? '…' : numberFmt(r.kunjungan)} icon="clipboard" tone="green" />
        <StatCard label="Jarak tempuh" value={loading ? '…' : `${r.jarak ?? 0} km`} icon="route" tone="amber" foot={<>{Math.round((r.durasi || 0) / 60)} jam aktif</>} />
      </div>

      <div className="filters">
        <div className="tabs">
          <button className={`tab ${tab === 'ringkasan' ? 'active' : ''}`} onClick={() => setTab('ringkasan')}>Ringkasan per petugas</button>
          <button className={`tab ${tab === 'rincian' ? 'active' : ''}`} onClick={() => setTab('rincian')}>Rincian harian</button>
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          {tab === 'ringkasan' ? (
            <table className="data">
              <thead><tr><th>Petugas</th><th>PML</th><th>Hari</th><th>Kunjungan</th><th>Rata-rata/hari</th><th>Jarak</th><th>Durasi aktif</th></tr></thead>
              <tbody>
                {loading && <tr><td colSpan="7"><Loading /></td></tr>}
                {!loading && !(data?.perPetugas || []).length && <tr><td colSpan="7"><Empty text="Belum ada rekap pada bulan ini." icon="chart" /></td></tr>}
                {(data?.perPetugas || []).sort((a, b) => b.kunjungan - a.kunjungan).map((p) => (
                  <tr key={p.pengguna_id}>
                    <td>
                      <div className="td-strong">{p.nama}</div>
                      <div className="td-muted">{typeLabel[p.tipe]}</div>
                    </td>
                    <td>{p.pml || '—'}</td>
                    <td>{p.hari}</td>
                    <td><Badge tone="green">{p.kunjungan}</Badge></td>
                    <td>{(p.kunjungan / p.hari).toFixed(1)}</td>
                    <td>{p.jarak.toFixed(1)} km</td>
                    <td>{Math.floor(p.durasi / 60)}j {p.durasi % 60}m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="data">
              <thead><tr><th>Tanggal</th><th>Petugas</th><th>Jam tugas</th><th>Kunjungan</th><th>Jarak</th><th>Durasi</th></tr></thead>
              <tbody>
                {loading && <tr><td colSpan="6"><Loading /></td></tr>}
                {!loading && !(data?.rows || []).length && <tr><td colSpan="6"><Empty text="Belum ada rincian harian." icon="calendar" /></td></tr>}
                {(data?.rows || []).map((row) => (
                  <tr key={row.id}>
                    <td className="td-strong">{fmtDate(row.tanggal)}</td>
                    <td>{row.petugas}</td>
                    <td className="td-muted">{row.jam_mulai || '—'} – {row.jam_selesai || 'berjalan'}</td>
                    <td>{row.jumlah_kunjungan}</td>
                    <td>{Number(row.jarak_tempuh_km || 0).toFixed(1)} km</td>
                    <td>{Math.floor((row.durasi_aktif_menit || 0) / 60)}j {(row.durasi_aktif_menit || 0) % 60}m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}
