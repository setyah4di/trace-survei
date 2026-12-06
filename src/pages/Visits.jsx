import { useState } from 'react';
import Icon from '../components/Icons.jsx';
import { Badge, Empty, Loading, Modal, notify, useFetch } from '../components/UI.jsx';
import { api, fileUrl, qs } from '../api.js';
import { fmtDate, fmtTime, statusVisit, todayKey, typeLabel } from '../utils.js';

export default function Visits({ me }) {
  const [filters, setFilters] = useState({ from: todayKey(), to: todayKey(), status: '', q: '' });
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(false);
  const query = qs(filters);
  const { data, loading, error, reload } = useFetch(`/visits${query}`, [query]);
  const rows = data?.kunjungan || [];
  const canVerify = me.user.peran === 'admin' || me.user.peran === 'pml';

  const verify = async (v) => {
    setBusy(true);
    try {
      await api(`/visits/${v.id}/verify`, { method: 'POST' });
      notify('Kunjungan berhasil diverifikasi.', 'success');
      setDetail(null);
      reload();
    } catch (e) {
      notify(e.message, 'error');
    } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Kunjungan</div>
          <div className="page-sub">{rows.length} catatan check-in · foto geotag dan verifikasi PML</div>
        </div>
        <div className="head-actions">
          <button className="btn" onClick={reload}><Icon name="refresh" /> Segarkan</button>
        </div>
      </div>

      <div className="filters">
        <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
        <span style={{ color: 'var(--muted)', fontSize: 12 }}>s.d.</span>
        <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
        <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
          <option value="">Semua status</option>
          <option value="berhasil">Berhasil</option>
          <option value="tidak_ditemui">Tidak ditemui</option>
          <option value="menolak">Menolak</option>
        </select>
        <div className="search">
          <Icon name="search" />
          <input placeholder="Cari target atau petugas…" value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
        </div>
        <button className="btn btn-sm btn-ghost" onClick={() => setFilters({ from: '', to: '', status: '', q: '' })}>Semua tanggal</button>
      </div>

      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>Waktu</th><th>Petugas</th><th>Target</th><th>Wilayah</th><th>Status</th><th>Verifikasi</th><th>Foto</th><th></th></tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan="8"><Loading /></td></tr>}
              {!loading && !rows.length && <tr><td colSpan="8"><Empty text="Tidak ada kunjungan pada filter ini." icon="clipboard" /></td></tr>}
              {rows.map((v) => {
                const st = statusVisit(v.status_kunjungan);
                return (
                  <tr key={v.id}>
                    <td>
                      <div className="td-strong">{fmtTime(v.waktu_checkin)}</div>
                      <div className="td-muted">{fmtDate(v.waktu_checkin)}</div>
                    </td>
                    <td>
                      <div className="cell-user">
                        <div className="avatar sm" style={{ width: 28, height: 28, flexBasis: 28, fontSize: 9.5 }}>{v.petugas?.split(' ').map((x) => x[0]).slice(0, 2).join('')}</div>
                        <div>
                          <div className="nm">{v.petugas}</div>
                          <div className="sub">{typeLabel[v.tipe]}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="td-strong">{v.nama_target || '—'}</div>
                      <div className="td-muted">{v.kode_target}</div>
                    </td>
                    <td><div>{v.wilayah}</div><div className="td-muted">{v.kecamatan}</div></td>
                    <td><Badge tone={st.tone}>{st.label}</Badge></td>
                    <td>{v.diverifikasi_oleh ? <Badge tone="green" dot>Terverifikasi</Badge> : <Badge tone="gray">Menunggu</Badge>}</td>
                    <td>{v.foto ? <Badge tone="blue">Ada</Badge> : <span className="td-muted">—</span>}</td>
                    <td>
                      <button className="btn btn-sm" onClick={() => setDetail(v)}>Detail</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={!!detail} onClose={() => setDetail(null)} title="Detail kunjungan"
        sub={detail ? `${detail.nama_target || detail.kode_target} · ${fmtDate(detail.waktu_checkin)}` : ''} wide
        footer={detail && canVerify && !detail.diverifikasi_oleh ? (
          <>
            <button className="btn" onClick={() => setDetail(null)}>Tutup</button>
            <button className="btn btn-success" disabled={busy} onClick={() => verify(detail)}>
              <Icon name="check" /> {busy ? 'Memproses…' : 'Verifikasi kunjungan'}
            </button>
          </>
        ) : <button className="btn" onClick={() => setDetail(null)}>Tutup</button>}>
        {detail && (
          <div className="grid modal-2col">
            <div>
              <div className="photo-box">
                {detail.foto ? <img src={fileUrl(detail.foto)} alt="Foto kunjungan" /> : <div><Icon name="camera" /><div>Foto geotag tidak tersedia</div></div>}
              </div>
              <div className="kv-grid" style={{ marginTop: 14 }}>
                <div><div className="k">Petugas</div><div className="v">{detail.petugas}</div></div>
                <div><div className="k">Status</div><div className="v"><Badge tone={statusVisit(detail.status_kunjungan).tone}>{statusVisit(detail.status_kunjungan).label}</Badge></div></div>
                <div><div className="k">Koordinat</div><div className="v">{detail.lat != null ? `${Number(detail.lat).toFixed(5)}, ${Number(detail.lng).toFixed(5)}` : '—'}</div></div>
                <div><div className="k">Waktu check-in</div><div className="v">{fmtTime(detail.waktu_checkin)}</div></div>
              </div>
            </div>
            <div>
              <div className="kv-grid">
                <div><div className="k">Wilayah</div><div className="v">{detail.wilayah}</div></div>
                <div><div className="k">Kecamatan</div><div className="v">{detail.kecamatan}</div></div>
                <div><div className="k">Survei</div><div className="v">{detail.survei}</div></div>
                <div><div className="k">Kode target</div><div className="v">{detail.kode_target}</div></div>
              </div>
              <div className="divider" />
              <div className="k" style={{ fontSize: 10.5, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.5px', fontWeight: 650 }}>Catatan</div>
              <p style={{ fontSize: 12.5, lineHeight: 1.6, marginTop: 5 }}>{detail.catatan || 'Tidak ada catatan.'}</p>
              <div className="divider" />
              <div className="detail-row"><span className="k">Verifikasi</span><span className="v">{detail.diverifikasi_oleh ? 'Sudah diverifikasi' : 'Menunggu PML'}</span></div>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
