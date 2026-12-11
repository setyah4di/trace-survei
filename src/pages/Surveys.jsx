import { useState } from 'react';
import Icon from '../components/Icons.jsx';
import ImportExcel from '../components/ImportExcel.jsx';
import { Badge, Empty, Loading, Modal, notify, useFetch } from '../components/UI.jsx';
import { api } from '../api.js';
import { fmtDate, typeLabel } from '../utils.js';

const emptySurvey = { nama: '', tanggal_mulai: '', tanggal_selesai: '', interval_lokasi_detik: 300, masa_retensi_hari: 180 };
const emptyRegion = { survei_id: '', kode_wilayah: '', kecamatan: '', desa: '', pusat_lat: '', pusat_lng: '', radius_meter: 800 };

export default function Surveys({ me }) {
  const [surveyModal, setSurveyModal] = useState(false);
  const [regionModal, setRegionModal] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [detailRegion, setDetailRegion] = useState(null);
  const [surveyFilter, setSurveyFilter] = useState('');
  const [form, setForm] = useState(emptySurvey);
  const [region, setRegion] = useState(emptyRegion);
  const [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false);
  const { data, loading, error, reload } = useFetch('/surveys');
  const { data: regionData, reload: reloadRegions } = useFetch(`/regions${surveyFilter ? `?survei_id=${surveyFilter}` : ''}`, [surveyFilter]);
  const { data: master } = useFetch('/wilayah-master');
  const isAdmin = me.user.peran === 'admin';
  const kecamatanList = master?.kecamatan || [];
  const desaList = kecamatanList.find((k) => k.nama === region.kecamatan)?.desa || [];

  const openEdit = (s) => {
    setEditId(s.id);
    setForm({ ...emptySurvey, ...s });
    setSurveyModal(true);
  };

  const saveSurvey = async () => {
    setBusy(true);
    try {
      if (editId) await api(`/surveys/${editId}`, { method: 'PUT', body: form });
      else await api('/surveys', { method: 'POST', body: form });
      notify('Survei disimpan.', 'success');
      setSurveyModal(false);
      setEditId(null);
      setForm(emptySurvey);
      reload();
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };

  const saveRegion = async () => {
    setBusy(true);
    try {
      await api('/regions', { method: 'POST', body: region });
      notify('Wilayah SLS ditambahkan.', 'success');
      setRegionModal(false);
      setRegion(emptyRegion);
      reloadRegions();
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Survei & Wilayah</div>
          <div className="page-sub">Atur periode survei, interval lokasi, dan batas wilayah SLS</div>
        </div>
        <div className="head-actions">
          {isAdmin && <button className="btn btn-primary" onClick={() => { setEditId(null); setForm(emptySurvey); setSurveyModal(true); }}><Icon name="plus" /> Survei Baru</button>}
        </div>
      </div>

      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}

      {loading && <Loading />}
      <div className="grid grid-2" style={{ marginBottom: 22 }}>
        {(data?.survei || []).map((s) => (
          <div className="card" key={s.id}>
            <div className="card-body">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>{s.nama}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>{fmtDate(s.tanggal_mulai)} – {fmtDate(s.tanggal_selesai)}</div>
                </div>
                {isAdmin && <button className="icon-btn" onClick={() => openEdit(s)}><Icon name="edit" /></button>}
              </div>
              <div className="divider" />
              <div className="kv-grid">
                <div><div className="k">Interval lokasi</div><div className="v">{Math.round(s.interval_lokasi_detik / 60)} menit</div></div>
                <div><div className="k">Masa retensi</div><div className="v">{s.masa_retensi_hari} hari</div></div>
                <div><div className="k">Status</div><div className="v"><Badge tone="green" dot>Aktif</Badge></div></div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Wilayah kerja (SLS)</div>
            <div className="card-sub">{regionData?.wilayah?.length || 0} wilayah dengan batas geofence khusus per survei</div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select value={surveyFilter} onChange={(e) => setSurveyFilter(e.target.value)} style={{ fontSize: 12.5, padding: '6px 10px' }}>
              <option value="">Semua survei</option>
              {(data?.survei || []).map((s) => <option key={s.id} value={s.id}>{s.nama}</option>)}
            </select>
            {isAdmin && (
              <>
                <button className="btn btn-sm" onClick={() => setImportOpen(true)}>
                  <Icon name="download" /> Import Excel
                </button>
                <button className="btn btn-sm" onClick={() => {
                  setRegion({ ...emptyRegion, survei_id: surveyFilter || data?.survei?.[0]?.id || '' });
                  setRegionModal(true);
                }}>
                  <Icon name="plus" /> Tambah Wilayah
                </button>
              </>
            )}
          </div>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Survei</th><th>Kode SLS</th><th>Kecamatan</th><th>Desa/Kelurahan · SLS</th><th>Petugas aktif</th><th>Titik pusat</th></tr></thead>
            <tbody>
              {(regionData?.wilayah || []).map((w) => (
                <tr key={w.id}>
                  <td><Badge tone="indigo">{w.survei}</Badge></td>
                  <td className="td-strong">{w.kode_wilayah}</td>
                  <td>{w.kecamatan}</td>
                  <td className="td-muted">{w.nama}</td>
                  <td>
                    {w.petugas ? (
                      <button className="btn btn-sm" style={{ padding: '3px 7px', gap: 6 }}
                        onClick={() => setDetailRegion(w)} title="Lihat detail petugas aktif">
                        <Badge tone="green">{w.petugas} petugas</Badge>
                        <Icon name="eye" />
                      </button>
                    ) : <Badge tone="gray">Belum ada</Badge>}
                  </td>
                  <td className="td-muted">{Number(w.pusat_lat).toFixed(4)}, {Number(w.pusat_lng).toFixed(4)}</td>
                </tr>
              ))}
              {!regionData?.wilayah?.length && <tr><td colSpan="6"><Empty text="Belum ada wilayah." icon="layers" /></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={surveyModal} onClose={() => setSurveyModal(false)} title={editId ? 'Ubah survei' : 'Survei baru'}
        footer={<>
          <button className="btn" onClick={() => setSurveyModal(false)}>Batal</button>
          <button className="btn btn-primary" disabled={busy} onClick={saveSurvey}>{busy ? 'Menyimpan…' : 'Simpan'}</button>
        </>}>
        <div className="form-grid">
          <div className="field full"><label>Nama survei</label><input value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} /></div>
          <div className="field"><label>Tanggal mulai</label><input type="date" value={form.tanggal_mulai} onChange={(e) => setForm({ ...form, tanggal_mulai: e.target.value })} /></div>
          <div className="field"><label>Tanggal selesai</label><input type="date" value={form.tanggal_selesai} onChange={(e) => setForm({ ...form, tanggal_selesai: e.target.value })} /></div>
          <div className="field">
            <label>Interval lokasi (detik)</label>
            <input type="number" min="60" value={form.interval_lokasi_detik} onChange={(e) => setForm({ ...form, interval_lokasi_detik: e.target.value })} />
            <span className="hint">Jarak waktu pengiriman titik GPS saat tugas. 300 detik = tiap 5 menit.</span>
          </div>
          <div className="field">
            <label>Masa retensi (hari)</label>
            <input type="number" min="1" value={form.masa_retensi_hari} onChange={(e) => setForm({ ...form, masa_retensi_hari: e.target.value })} />
            <span className="hint">Lama penyimpanan titik lokasi setelah periode survei berakhir.</span>
          </div>
        </div>
      </Modal>

      <Modal open={regionModal} onClose={() => setRegionModal(false)} title="Tambah wilayah SLS"
        sub="Batas wilayah dibuat otomatis dari titik pusat dan radius"
        footer={<>
          <button className="btn" onClick={() => setRegionModal(false)}>Batal</button>
          <button className="btn btn-primary" disabled={busy} onClick={saveRegion}>{busy ? 'Menyimpan…' : 'Simpan wilayah'}</button>
        </>}>
        <div className="form-grid">
          <div className="field full">
            <label>Survei</label>
            <select required value={region.survei_id} onChange={(e) => setRegion({ ...region, survei_id: e.target.value })}>
              <option value="">Pilih survei…</option>
              {(data?.survei || []).map((s) => <option key={s.id} value={s.id}>{s.nama}</option>)}
            </select>
          </div>
          <div className="field"><label>Kode wilayah SLS</label><input value={region.kode_wilayah} onChange={(e) => setRegion({ ...region, kode_wilayah: e.target.value })} placeholder="1506022003" /></div>
          <div className="field">
            <label>Kecamatan</label>
            <select required value={region.kecamatan} onChange={(e) => setRegion({ ...region, kecamatan: e.target.value, desa: '', pusat_lat: '', pusat_lng: '' })}>
              <option value="">Pilih kecamatan…</option>
              {kecamatanList.map((k) => <option key={k.nama} value={k.nama}>{k.nama}</option>)}
            </select>
          </div>
          <div className="field full">
            <label>Desa/Kelurahan</label>
            <select required disabled={!region.kecamatan} value={region.desa} onChange={(e) => {
              const picked = desaList.find((d) => d.nama === e.target.value);
              setRegion({ ...region, desa: e.target.value, pusat_lat: picked?.lat ?? '', pusat_lng: picked?.lng ?? '' });
            }}>
              <option value="">{region.kecamatan ? 'Pilih desa/kelurahan…' : 'Pilih kecamatan terlebih dahulu…'}</option>
              {desaList.map((d) => <option key={d.nama} value={d.nama}>{d.nama}</option>)}
            </select>
          </div>
          <div className="field"><label>Lintang pusat</label><input type="number" step="0.000001" value={region.pusat_lat} onChange={(e) => setRegion({ ...region, pusat_lat: e.target.value })} /></div>
          <div className="field"><label>Bujur pusat</label><input type="number" step="0.000001" value={region.pusat_lng} onChange={(e) => setRegion({ ...region, pusat_lng: e.target.value })} /></div>
          <div className="field full"><label>Radius geofence (meter)</label><input type="number" min="100" value={region.radius_meter} onChange={(e) => setRegion({ ...region, radius_meter: e.target.value })} /></div>
        </div>
      </Modal>

      <Modal
        open={!!detailRegion}
        onClose={() => setDetailRegion(null)}
        title="Petugas aktif"
        sub={detailRegion
          ? `${detailRegion.survei} · ${detailRegion.kode_wilayah} · ${detailRegion.desa}`
          : ''}
        footer={<button className="btn" onClick={() => setDetailRegion(null)}>Tutup</button>}
      >
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Nama petugas</th><th>Tipe</th><th>Status</th></tr></thead>
            <tbody>
              {(detailRegion?.petugas_detail || []).map((p) => (
                <tr key={p.penugasan_id}>
                  <td className="td-strong">{p.nama}</td>
                  <td className="td-muted">{typeLabel[p.tipe] || p.tipe}</td>
                  <td>
                    {p.sedang_tugas
                      ? <Badge tone="green" dot>Sedang bertugas</Badge>
                      : <Badge tone="gray">Belum mulai</Badge>}
                  </td>
                </tr>
              ))}
              {!detailRegion?.petugas_detail?.length && (
                <tr><td colSpan="3"><Empty text="Belum ada petugas aktif." icon="users" /></td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="td-muted" style={{ marginTop: 10 }}>
          “Sedang bertugas” berarti PCL memiliki sesi tugas yang sedang berjalan pada wilayah ini.
        </div>
      </Modal>

      <ImportExcel
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import wilayah SLS dari Excel"
        sub={surveyFilter
          ? 'Seluruh baris akan dimasukkan ke survei yang sedang difilter.'
          : 'Survei pada setiap baris menentukan wilayah masuk ke survei mana.'}
        templateHref="/api/regions/template"
        uploadPath="/regions/import"
        extraBody={surveyFilter ? { survei_id: surveyFilter } : {}}
        petunjuk={[
          'Satu baris mewakili satu wilayah SLS.',
          'Kolom Survei diisi nama atau kode survei yang sudah ada (diabaikan bila survei sedang difilter).',
          'Kecamatan dan Desa/Kelurahan harus sesuai master Kabupaten Tanjung Jabung Barat.',
          'Lintang/Bujur boleh dikosongkan; sistem memakai koordinat desa dari master.',
          'Kode wilayah SLS yang sudah ada pada survei yang sama akan dilewati.',
        ]}
        onDone={() => { reloadRegions(); reload(); }}
      />
    </>
  );
}
