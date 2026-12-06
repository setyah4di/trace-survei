import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../components/Icons.jsx';
import MapView from '../../components/MapView.jsx';
import { Badge, Empty, Loading, useFetch } from '../../components/UI.jsx';
import { fmtDate, typeLabel } from '../../utils.js';

export default function MyTasks() {
  const { data, loading } = useFetch('/assignments?status=aktif');
  const { data: regionData } = useFetch('/regions');
  const assignments = data?.penugasan || [];
  const [selected, setSelected] = useState(null);
  const active = assignments.find((a) => a.id === selected) || assignments[0];
  const regions = regionData?.wilayah || [];

  const polygons = useMemo(() => {
    if (!regions.length) return [];
    return regions
      .filter((r) => !active || r.id === active.wilayah_id || r.kecamatan === active.kecamatan)
      .map((r) => ({
        geometri: r.geometri,
        label: r.nama,
        color: active?.wilayah_id === r.id ? '#4f46e5' : '#94a3b8',
        weight: active?.wilayah_id === r.id ? 2.6 : 1,
        fillOpacity: active?.wilayah_id === r.id ? 0.13 : 0.03,
      }));
  }, [regions, active]);

  const markers = active ? [{ lat: active.wilayah_id ? regions.find((r) => r.id === active.wilayah_id)?.pusat_lat : null, lng: regions.find((r) => r.id === active.wilayah_id)?.pusat_lng, online: true, popup: active.wilayah }].filter((m) => m.lat != null) : [];

  return (
    <>
      <div style={{ marginBottom: 13 }}>
        <div style={{ fontSize: 18, fontWeight: 750, letterSpacing: '-.3px' }}>Tugas Saya</div>
        <div className="m-muted">Wilayah SLS dan periode survei yang ditetapkan untuk Anda.</div>
      </div>

      {loading && <Loading />}
      {!loading && !assignments.length && (
        <div className="m-card"><Empty text="Belum ada penugasan aktif. Hubungi PML atau Admin." icon="target" /></div>
      )}

      {assignments.map((a) => (
        <button key={a.id} className="m-card" onClick={() => setSelected(a.id)}
          style={{ display: 'block', width: '100%', textAlign: 'left', borderColor: active?.id === a.id ? '#a5b4fc' : undefined }}>
          <div className="m-row">
            <Badge tone="indigo">{a.kode}</Badge>
            <Badge tone="green" dot>Aktif</Badge>
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, marginTop: 8 }}>{a.wilayah}</div>
          <div className="m-muted" style={{ marginTop: 2 }}>{a.survei} · {a.kecamatan}</div>
          <div className="divider" />
          <div className="m-kv"><span className="k">Kode SLS</span><span className="v">{a.kode_wilayah}</span></div>
          <div className="m-kv"><span className="k">Periode</span><span className="v">{fmtDate(a.tanggal_mulai)} – {fmtDate(a.tanggal_selesai)}</span></div>
          <div className="m-kv"><span className="k">PML</span><span className="v">{a.pml || '—'}</span></div>
        </button>
      ))}

      {active && (
        <>
          <div className="m-section-title">Peta wilayah tugas</div>
          <div className="m-card" style={{ padding: 0, overflow: 'hidden' }}>
            <MapView polygons={polygons} markers={markers} fitKey={`task-${active.id}`} height={240} showAttribution={false} />
          </div>
          <div className="m-muted" style={{ marginTop: 8 }}>
            Garis ungu adalah batas wilayah tugas Anda. Check-in di luar batas ini akan memicu peringatan.
          </div>
        </>
      )}

      <div className="m-card" style={{ marginTop: 14, background: '#eef2ff', borderColor: '#dbe2ff' }}>
        <div style={{ fontSize: 11.3, color: '#3730a3', lineHeight: 1.6 }}>
          Penugasan ditetapkan oleh Admin. Setiap penugasan diawasi oleh PML. Jika wilayah tidak sesuai, hubungi PML
          sebelum melakukan kunjungan.
        </div>
      </div>

      <Link to="/app/kunjungan" className="btn btn-primary btn-block" style={{ marginTop: 14 }}>
        <Icon name="camera" /> Catat kunjungan
      </Link>
    </>
  );
}
