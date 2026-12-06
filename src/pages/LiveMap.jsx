import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icons.jsx';
import MapView from '../components/MapView.jsx';
import { Avatar, Badge, Empty, Loading, useFetch } from '../components/UI.jsx';
import { api, qs } from '../api.js';
import { alertLabel, fmtTime, timeAgo, typeLabel } from '../utils.js';

export default function LiveMap() {
  const [filters, setFilters] = useState({ kecamatan: '', q: '' });
  const [selected, setSelected] = useState(null);
  const [focus, setFocus] = useState(null);
  const [lastUpdate, setLastUpdate] = useState(new Date());

  const query = qs(filters);
  const { data, loading, error, reload } = useFetch(`/officers${query}`, [query]);
  const { data: regionsData } = useFetch('/regions');

  useEffect(() => {
    const t = setInterval(() => { reload(); setLastUpdate(new Date()); }, 30000);
    return () => clearInterval(t);
  }, [reload]);

  useEffect(() => {
    api('/audit/event', { method: 'POST', body: { aksi: 'lihat_peta', objek: 'peta_langsung' } }).catch(() => {});
  }, []);

  const officers = data?.petugas || [];
  const regions = regionsData?.wilayah || [];
  const kecamatan = useMemo(() => [...new Set(regions.map((r) => r.kecamatan))].filter(Boolean), [regions]);
  const selectedOfficer = officers.find((o) => o.id === selected) || null;

  const markers = officers.filter((o) => o.lat != null).map((o) => ({
    id: o.id,
    lat: o.lat,
    lng: o.lng,
    online: o.online,
    alert: !o.online || !o.di_dalam_wilayah || o.mock_location,
    popup: `<b>${o.nama}</b><br/>${o.online ? 'Sedang bertugas' : 'Tidak aktif'}<br/>${o.wilayah_nama || '—'}<br/><span style="color:#64748b">${timeAgo(o.direkam_pada)}</span>`,
  }));

  const polygons = regions.map((r) => ({
    geometri: r.geometri,
    label: `${r.nama} · ${r.petugas} petugas`,
    color: selectedOfficer?.wilayah_id === r.id ? '#4f46e5' : '#6366f1',
    weight: selectedOfficer?.wilayah_id === r.id ? 3 : 1.4,
    fillOpacity: selectedOfficer?.wilayah_id === r.id ? 0.14 : 0.05,
  }));

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Peta Langsung</div>
          <div className="page-sub">Posisi terakhir {officers.length} petugas · diperbarui {fmtTime(lastUpdate)}</div>
        </div>
        <div className="head-actions">
          <span className="pill-note"><span className="pulse-dot" style={{ background: '#0f9f6e' }} /> {officers.filter((o) => o.online).length} sedang bertugas</span>
          <button className="btn" onClick={() => { reload(); setLastUpdate(new Date()); }}><Icon name="refresh" /> Segarkan</button>
        </div>
      </div>

      <div className="filters">
        <select value={filters.kecamatan} onChange={(e) => setFilters({ ...filters, kecamatan: e.target.value })}>
          <option value="">Semua kecamatan</option>
          {kecamatan.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <div className="search">
          <Icon name="search" />
          <input placeholder="Cari nama petugas…" value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
        </div>
        {(filters.kecamatan || filters.q) && (
          <button className="btn btn-sm btn-ghost" onClick={() => setFilters({ kecamatan: '', q: '' })}>Reset</button>
        )}
      </div>

      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="map-layout">
        <div className="map-card" style={{ position: 'relative' }}>
          <MapView markers={markers} polygons={polygons} focus={focus} fitKey="live"
            onMarkerClick={(m) => setSelected(m.id)} height={560} />
          <div className="map-overlay map-legend">
            <span className="legend-item"><span className="legend-dot" style={{ background: '#0f9f6e' }} /> Bertugas</span>
            <span className="legend-item"><span className="legend-dot" style={{ background: '#64748b' }} /> Tidak aktif</span>
            <span className="legend-item"><span className="legend-dot" style={{ background: '#e11d48' }} /> Perlu perhatian</span>
          </div>
        </div>

        <div className="map-side">
          {loading && <Loading />}
          {!loading && !officers.length && <div className="card"><Empty text="Tidak ada petugas pada filter ini." icon="users" /></div>}
          {officers.map((o) => {
            const alert = !o.online || !o.di_dalam_wilayah || o.mock_location;
            return (
              <div key={o.id} className={`officer-item ${selected === o.id ? 'active' : ''}`}
                onClick={() => {
                  setSelected(o.id);
                  if (o.lat != null) setFocus({ lat: o.lat, lng: o.lng, zoom: 15 });
                }}>
                <Avatar name={o.nama} sm tone={o.online ? 'green' : ''} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="nm">
                    <span className={`status-dot ${alert ? 'alert' : o.online ? 'on' : 'off'}`} />
                    {o.nama}
                  </div>
                  <div className="meta">
                    {o.wilayah_nama || 'Belum ada penugasan aktif'}<br />
                    {o.online ? `Aktif · ${timeAgo(o.direkam_pada)}` : o.direkam_pada ? `Terakhir ${timeAgo(o.direkam_pada)}` : 'Belum ada lokasi'}
                    {o.baterai_persen != null && <> · 🔋 {o.baterai_persen}%</>}
                  </div>
                </div>
                {o.mock_location ? <Badge tone="red">Mock</Badge> : !o.di_dalam_wilayah && o.lat != null ? <Badge tone="amber">Luar</Badge> : null}
              </div>
            );
          })}
        </div>
      </div>

      {selectedOfficer && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-head">
            <div style={{ display: 'flex', gap: 11, alignItems: 'center' }}>
              <Avatar name={selectedOfficer.nama} tone="green" />
              <div>
                <div className="card-title">{selectedOfficer.nama}</div>
                <div className="card-sub">{typeLabel[selectedOfficer.tipe]} · {selectedOfficer.wilayah_nama || 'Tanpa wilayah'}</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Link className="btn btn-sm" to={`/rute?petugas=${selectedOfficer.id}`}><Icon name="route" /> Riwayat rute</Link>
              {selectedOfficer.no_hp && <a className="btn btn-sm" href={`tel:${selectedOfficer.no_hp}`}><Icon name="phone" /> Hubungi</a>}
            </div>
          </div>
          <div className="card-body">
            <div className="kv-grid">
              <div><div className="k">Status sesi</div><div className="v">{selectedOfficer.online ? <Badge tone="green" dot>Sedang bertugas</Badge> : <Badge tone="gray">Tidak aktif</Badge>}</div></div>
              <div><div className="k">Lokasi terakhir</div><div className="v">{selectedOfficer.direkam_pada ? `${timeAgo(selectedOfficer.direkam_pada)} · ${fmtTime(selectedOfficer.direkam_pada)}` : '—'}</div></div>
              <div><div className="k">Baterai</div><div className="v">{selectedOfficer.baterai_persen != null ? `${selectedOfficer.baterai_persen}%` : '—'}</div></div>
              <div><div className="k">Akurasi GPS</div><div className="v">{selectedOfficer.akurasi_meter != null ? `±${selectedOfficer.akurasi_meter} m` : '—'}</div></div>
              <div><div className="k">Di dalam wilayah</div><div className="v">{selectedOfficer.di_dalam_wilayah === null ? '—' : selectedOfficer.di_dalam_wilayah ? <Badge tone="green">Ya</Badge> : <Badge tone="red">Tidak</Badge>}</div></div>
              <div><div className="k">Kunjungan hari ini</div><div className="v">{selectedOfficer.kunjungan_hari_ini} kunjungan</div></div>
              <div><div className="k">Koordinat</div><div className="v">{selectedOfficer.lat != null ? `${selectedOfficer.lat.toFixed(5)}, ${selectedOfficer.lng.toFixed(5)}` : '—'}</div></div>
              <div><div className="k">Wilayah tugas</div><div className="v">{selectedOfficer.wilayah_nama || '—'}</div></div>
            </div>
            {(selectedOfficer.mock_location || !selectedOfficer.di_dalam_wilayah) && (
              <div className="form-error" style={{ marginTop: 12, background: 'var(--amber-soft)', color: '#92400e' }}>
                {selectedOfficer.mock_location ? 'Terdeteksi lokasi palsu.' : 'Posisi terakhir berada di luar batas wilayah penugasan.'} Tindak lanjuti melalui menu Peringatan.
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
