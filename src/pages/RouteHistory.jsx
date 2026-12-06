import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../components/Icons.jsx';
import MapView from '../components/MapView.jsx';
import { Badge, Empty, Loading, StatCard, useFetch } from '../components/UI.jsx';
import { api, qs } from '../api.js';
import { fmtDate, fmtTime, statusVisit, todayKey } from '../utils.js';

export default function RouteHistory() {
  const [params] = useSearchParams();
  const [officerId, setOfficerId] = useState(params.get('petugas') || '');
  const [date, setDate] = useState(params.get('tanggal') || '');
  const { data: officersData } = useFetch('/officers');
  const officers = officersData?.petugas || [];

  useEffect(() => {
    if (!officerId && officers.length) setOfficerId(officers[0].id);
  }, [officers, officerId]);

  const path = officerId ? `/officers/${officerId}/route${qs(date ? { date } : {})}` : null;
  const { data, loading, error } = useFetch(path, [path]);

  // Bila tanggal belum dipilih, server mengembalikan tanggal terakhir yang memiliki sesi.
  useEffect(() => {
    if (data?.tanggal && data?.petugas?.id === officerId && !date) setDate(data.tanggal);
  }, [data?.tanggal, data?.petugas?.id, officerId, date]);

  useEffect(() => {
    if (officerId) api('/audit/event', { method: 'POST', body: { aksi: 'lihat_rute', objek: officerId } }).catch(() => {});
  }, [officerId, date]);

  const tanggalAktif = date || data?.tanggal;
  const tanggalTersedia = data?.tanggal_tersedia || [];
  const route = (data?.log || []).map((l) => [l.lat, l.lng]);
  const visits = data?.kunjungan || [];
  const markers = [];
  if (route.length) {
    markers.push({ lat: route[0][0], lng: route[0][1], online: true, radius: 7, popup: 'Titik mulai tugas' });
    markers.push({ lat: route[route.length - 1][0], lng: route[route.length - 1][1], online: false, radius: 7, popup: 'Titik terakhir' });
  }
  const polygons = data?.penugasan?.geometri
    ? [{ geometri: data.penugasan.geometri, label: data.penugasan.wilayah, color: '#4f46e5', weight: 2, fillOpacity: 0.08 }]
    : [];

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Riwayat Rute</div>
          <div className="page-sub">Jejak perjalanan petugas per tanggal, hanya dari sesi tugas yang tercatat</div>
        </div>
        <div className="head-actions">
          <select value={officerId} onChange={(e) => { setOfficerId(e.target.value); setDate(''); }} style={{ minWidth: 190 }}>
            <option value="">Pilih petugas</option>
            {officers.map((o) => <option key={o.id} value={o.id}>{o.nama}</option>)}
          </select>
          <input type="date" value={tanggalAktif || ''} max={todayKey()} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      {tanggalTersedia.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          <span className="m-muted" style={{ fontSize: 12 }}>Tanggal dengan data:</span>
          {tanggalTersedia.slice(0, 10).map((d) => (
            <button
              key={d}
              className={`btn btn-sm ${d === tanggalAktif ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setDate(d)}
            >
              {fmtDate(d)}
            </button>
          ))}
        </div>
      )}

      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="stat-grid">
        <StatCard label="Jarak tempuh" value={`${data?.ringkasan?.jarak_km ?? 0} km`} icon="route" />
        <StatCard label="Titik lokasi" value={data?.ringkasan?.titik ?? 0} icon="pin" tone="blue" />
        <StatCard label="Kunjungan" value={data?.ringkasan?.kunjungan ?? 0} icon="clipboard" tone="green" />
        <StatCard label="Durasi aktif" value={`${Math.round((data?.ringkasan?.durasi_menit || 0) / 60 * 10) / 10} jam`} icon="clock" tone="amber" />
      </div>

      <div className="map-layout">
        <div className="map-card">
          {loading ? <Loading /> : (
            <MapView route={route} visits={visits} markers={markers} polygons={polygons}
              fitKey={`${officerId}-${date}-${data?.ringkasan?.titik || 0}`} height={500} />
          )}
          {!loading && !route.length && (
            <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,.75)' }}>
              <Empty text={tanggalTersedia.length
                ? 'Tidak ada titik lokasi pada tanggal ini. Pilih salah satu tanggal dengan data di atas.'
                : 'Petugas ini belum memiliki sesi tugas yang tercatat.'} icon="route" />
            </div>
          )}
        </div>

        <div className="card" style={{ maxHeight: 500, overflowY: 'auto' }}>
          <div className="card-head">
            <div>
              <div className="card-title">{data?.petugas?.nama || 'Pilih petugas'}</div>
              <div className="card-sub">{fmtDate(tanggalAktif)} · {data?.penugasan?.wilayah || '—'}</div>
            </div>
          </div>
          <div className="card-body">
            {(data?.sesi || []).map((s) => (
              <div className="detail-row" key={s.id} style={{ marginBottom: 6 }}>
                <span className="k">{fmtTime(s.waktu_mulai)} – {s.waktu_selesai ? fmtTime(s.waktu_selesai) : 'berjalan'}</span>
                <Badge tone={s.status === 'berjalan' ? 'green' : 'gray'}>{s.status}</Badge>
              </div>
            ))}
            <div className="divider" />
            <div className="card-title" style={{ fontSize: 12, marginBottom: 10 }}>Kunjungan ({visits.length})</div>
            {!visits.length && <div className="m-muted">Belum ada kunjungan.</div>}
            <div className="timeline">
              {visits.map((v) => {
                const st = statusVisit(v.status_kunjungan);
                return (
                  <div className="tl-item" key={v.id}>
                    <div className="time">{fmtTime(v.waktu_checkin)}</div>
                    <div className="t">{v.nama_target || v.kode_target}</div>
                    <div className="s">{v.kode_target} · <Badge tone={st.tone}>{st.label}</Badge></div>
                    {v.catatan && <div className="s">{v.catatan}</div>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <div className="card-title">Detail sesi tugas</div>
            <div className="card-sub">Perangkat dan status sesi</div>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Mulai</th><th>Selesai</th><th>Perangkat</th><th>Versi</th><th>Status</th><th>Kunjungan</th></tr></thead>
            <tbody>
              {(data?.sesi || []).map((s) => (
                <tr key={s.id}>
                  <td>{fmtTime(s.waktu_mulai)}</td>
                  <td>{s.waktu_selesai ? fmtTime(s.waktu_selesai) : '—'}</td>
                  <td className="td-muted">{s.perangkat || '—'}</td>
                  <td className="td-muted">{s.versi_aplikasi}</td>
                  <td><Badge tone={s.status === 'berjalan' ? 'green' : 'gray'}>{s.status}</Badge></td>
                  <td>{(data.kunjungan || []).filter((k) => k.sesi_id === s.id).length}</td>
                </tr>
              ))}
              {!data?.sesi?.length && <tr><td colSpan="6"><Empty text="Tidak ada sesi." icon="clock" /></td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
