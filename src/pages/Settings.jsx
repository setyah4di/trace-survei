import { useEffect, useState } from 'react';
import Icon from '../components/Icons.jsx';
import { Loading, Modal, notify, useFetch } from '../components/UI.jsx';
import { api } from '../api.js';

export default function Settings() {
  const { data, loading, error, reload } = useFetch('/settings');
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [retention, setRetention] = useState(180);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (data?.pengaturan) {
      const v = {};
      data.pengaturan.forEach((p) => { v[p.kunci] = p.nilai; });
      setValues(v);
      if (v.masa_retensi_hari) setRetention(Number(v.masa_retensi_hari));
    }
  }, [data]);

  const save = async () => {
    setBusy(true);
    try {
      const pengaturan = (data?.pengaturan || []).map((p) => ({ ...p, nilai: values[p.kunci] }));
      await api('/settings', { method: 'PUT', body: { pengaturan } });
      notify('Pengaturan disimpan.', 'success');
      reload();
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };

  const purge = async () => {
    setBusy(true);
    try {
      const res = await api('/retention/purge', { method: 'POST', body: { hari: Number(retention) } });
      setResult(res);
      setConfirmOpen(false);
      notify(`${res.titik_dihapus} titik lokasi dihapus.`, 'success');
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Pengaturan & Retensi</div>
          <div className="page-sub">Ambang peringatan, interval lokasi, dan masa simpan data</div>
        </div>
        <div className="head-actions">
          <button className="btn btn-primary" disabled={busy || loading} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan pengaturan'}</button>
        </div>
      </div>

      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="grid settings-grid">
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Parameter sistem</div>
              <div className="card-sub">Berlaku untuk semua survei kecuali diatur khusus</div>
            </div>
          </div>
          <div className="card-body">
            {loading && <Loading />}
            {(data?.pengaturan || []).map((p) => (
              <div className="field" key={p.kunci} style={{ marginBottom: 14 }}>
                <label style={{ textTransform: 'capitalize' }}>{p.kunci.replaceAll('_', ' ')}</label>
                <input value={values[p.kunci] ?? ''} onChange={(e) => setValues({ ...values, [p.kunci]: e.target.value })} />
                <span className="hint">{p.keterangan}</span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-head">
              <div>
                <div className="card-title">Retensi & penghapusan data</div>
                <div className="card-sub">Sesuai kebijakan masa simpan</div>
              </div>
            </div>
            <div className="card-body">
              <p style={{ fontSize: 12.2, color: 'var(--muted)', lineHeight: 1.65, marginBottom: 12 }}>
                Setiap survei memakai masa retensi sendiri, diatur pada menu <b>Survei & Wilayah</b>.
                Data titik lokasi dihapus untuk sesi tugas yang sudah selesai dan periode surveinya
                sudah lewat lebih lama dari masa retensi survei tersebut. Kunjungan dan rekap tetap
                disimpan untuk pelaporan.
              </p>
              <div className="field" style={{ marginBottom: 12 }}>
                <label>Masa retensi bawaan (hari)</label>
                <input type="number" min="1" value={retention} onChange={(e) => setRetention(e.target.value)} />
                <span className="hint">Dipakai hanya bila sebuah survei belum mengisi masa retensi.</span>
              </div>
              <button className="btn btn-danger btn-block" onClick={() => setConfirmOpen(true)}>
                <Icon name="trash" /> Hapus data lokasi kedaluwarsa
              </button>
              {result && (
                <div className="form-error" style={{ marginTop: 12, background: 'var(--green-soft)', color: '#087a54' }}>
                  {result.sesi} sesi · {result.titik_dihapus} titik lokasi dihapus. Masa retensi mengikuti tiap survei.
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-head"><div className="card-title">Kebijakan pelacakan</div></div>
            <div className="card-body" style={{ fontSize: 12.1, color: 'var(--muted)', lineHeight: 1.7 }}>
              <p>• Pelacakan hanya aktif antara tombol <b>Mulai Tugas</b> dan <b>Selesai Tugas</b>.</p>
              <p style={{ marginTop: 8 }}>• Titik dikirim mengikuti interval lokasi pada survei yang sedang dikerjakan.</p>
              <p style={{ marginTop: 8 }}>• Persetujuan lokasi disimpan dengan versi dan waktu.</p>
            </div>
          </div>
        </div>
      </div>

      <Modal open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Hapus data lokasi kedaluwarsa?"
        sub="Tindakan ini tidak dapat dibatalkan"
        footer={<>
          <button className="btn" onClick={() => setConfirmOpen(false)}>Batal</button>
          <button className="btn btn-danger" disabled={busy} onClick={purge}>{busy ? 'Menghapus…' : 'Ya, hapus data'}</button>
        </>}>
        <p style={{ fontSize: 12.8, lineHeight: 1.7 }}>
          Sistem akan menghapus titik lokasi dari sesi tugas yang sudah selesai dan surveinya berakhir
          lebih dari <b>{retention} hari</b> yang lalu. Data kunjungan, foto, dan rekap harian tidak dihapus.
        </p>
      </Modal>
    </>
  );
}
