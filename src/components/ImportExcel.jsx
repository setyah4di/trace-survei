import { useRef, useState } from 'react';
import Icon from './Icons.jsx';
import { Modal, notify } from './UI.jsx';
import { api } from '../api.js';

const bacaBerkas = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('Gagal membaca berkas.'));
  reader.readAsDataURL(file);
});

const toneStatus = { berhasil: 'green', dilewati: 'amber', gagal: 'red' };

export default function ImportExcel({
  open, onClose, title, sub, templateHref, uploadPath, extraBody = {}, petunjuk = [], onDone,
}) {
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [hasil, setHasil] = useState(null);

  const reset = () => {
    setFile(null);
    setHasil(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const submit = async () => {
    if (!file) { notify('Pilih berkas Excel terlebih dahulu.', 'error'); return; }
    setBusy(true);
    try {
      const body = { ...extraBody, file: await bacaBerkas(file) };
      const data = await api(uploadPath, { method: 'POST', body });
      setHasil(data);
      if (data.berhasil) {
        notify(`${data.berhasil} baris berhasil diimpor.`, 'success');
        onDone?.();
      } else {
        notify('Tidak ada baris yang berhasil diimpor.', 'error');
      }
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      sub={sub}
      wide
      footer={<>
        <button className="btn" onClick={close} disabled={busy}>Tutup</button>
        <button className="btn btn-primary" onClick={submit} disabled={busy || !file}>
          {busy ? 'Mengimpor…' : 'Mulai impor'}
        </button>
      </>}
    >
      <div className="field">
        <label>Berkas Excel (.xlsx/.xls)</label>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          onChange={(e) => { setFile(e.target.files?.[0] || null); setHasil(null); }}
        />
      </div>

      {templateHref && (
        <a className="btn btn-sm" href={templateHref} style={{ marginTop: 10 }} download>
          <Icon name="download" /> Unduh template Excel
        </a>
      )}

      {petunjuk.length > 0 && (
        <div className="card" style={{ marginTop: 14, boxShadow: 'none', background: 'var(--bg-soft, #f8fafc)' }}>
          <div className="card-body" style={{ padding: 12 }}>
            <div className="card-title" style={{ fontSize: 12, marginBottom: 6 }}>Petunjuk</div>
            <ol style={{ margin: 0, paddingLeft: 18, color: 'var(--muted)', fontSize: 12.5, lineHeight: 1.7 }}>
              {petunjuk.map((p) => <li key={p}>{p}</li>)}
            </ol>
          </div>
        </div>
      )}

      {hasil && (
        <div style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <span className="badge green">Berhasil: {hasil.berhasil}</span>
            <span className="badge amber">Dilewati: {hasil.dilewati}</span>
            <span className="badge red">Gagal: {hasil.gagal}</span>
            <span className="badge gray">Total: {hasil.total}</span>
          </div>
          <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
            <table className="data">
              <thead><tr><th>Baris</th><th>Status</th><th>Keterangan</th></tr></thead>
              <tbody>
                {(hasil.hasil || []).map((r) => (
                  <tr key={`${r.baris}-${r.pesan}`}>
                    <td>{r.baris}</td>
                    <td><span className={`badge ${toneStatus[r.status] || 'gray'}`}>{r.status}</span></td>
                    <td className="td-muted">{r.pesan}</td>
                  </tr>
                ))}
                {!hasil.hasil?.length && <tr><td colSpan="3" className="td-muted">Tidak ada baris yang diproses.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}
