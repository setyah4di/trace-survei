import { useState } from 'react';
import Icon from '../components/Icons.jsx';
import { Badge, Empty, Loading, Modal, notify, useFetch } from '../components/UI.jsx';
import { api } from '../api.js';
import { alertLabel, fmtDate, fmtTime, statusAlert, timeAgo } from '../utils.js';

const TABS = [
  ['', 'Semua'],
  ['baru', 'Baru'],
  ['ditindaklanjuti', 'Ditindaklanjuti'],
  ['selesai', 'Selesai'],
];

export default function Alerts({ me }) {
  const [tab, setTab] = useState('');
  const [edit, setEdit] = useState(null);
  const [form, setForm] = useState({ status: 'ditindaklanjuti', catatan: '' });
  const [busy, setBusy] = useState(false);
  const { data, loading, error, reload } = useFetch('/alerts');
  const all = data?.peringatan || [];
  const rows = tab ? all.filter((a) => a.status === tab) : all;
  const canHandle = me.user.peran === 'admin' || me.user.peran === 'pml';

  const open = (a) => {
    setEdit(a);
    setForm({ status: a.status === 'baru' ? 'ditindaklanjuti' : a.status, catatan: a.catatan_tindak_lanjut || '' });
  };

  const save = async () => {
    setBusy(true);
    try {
      await api(`/alerts/${edit.id}`, { method: 'PATCH', body: form });
      notify('Tindak lanjut peringatan disimpan.', 'success');
      setEdit(null);
      reload();
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };

  const count = (s) => all.filter((a) => a.status === s).length;

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Peringatan</div>
          <div className="page-sub">{count('baru')} baru · {count('ditindaklanjuti')} ditindaklanjuti · {count('selesai')} selesai</div>
        </div>
        <div className="head-actions">
          <button className="btn" onClick={reload}><Icon name="refresh" /> Segarkan</button>
        </div>
      </div>

      <div className="filters">
        <div className="tabs">
          {TABS.map(([v, l]) => (
            <button key={v} className={`tab ${tab === v ? 'active' : ''}`} onClick={() => setTab(v)}>{l}</button>
          ))}
        </div>
      </div>

      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="card">
        <div className="card-body flush">
          {loading && <Loading />}
          {!loading && !rows.length && <Empty text="Tidak ada peringatan pada filter ini." icon="check" />}
          {rows.map((a) => {
            const st = statusAlert(a.status);
            return (
              <div className="list-row" key={a.id} style={{ padding: '14px 18px' }}>
                <div className={`alert-icon ${a.status === 'baru' ? 'red' : a.status === 'selesai' ? 'gray' : 'amber'}`}>
                  <Icon name={a.jenis === 'baterai_rendah' ? 'battery' : a.jenis === 'gps_mati' ? 'wifiOff' : 'alert'} />
                </div>
                <div className="body">
                  <div className="ttl" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {a.petugas}
                    <Badge tone="indigo">{alertLabel[a.jenis] || a.jenis}</Badge>
                  </div>
                  <div className="sub">{a.keterangan}</div>
                  <div className="sub" style={{ marginTop: 4 }}>
                    {fmtDate(a.waktu)} {fmtTime(a.waktu)} · {timeAgo(a.waktu)}
                    {a.ditangani_nama && <> · Ditangani {a.ditangani_nama}</>}
                  </div>
                  {a.catatan_tindak_lanjut && <div className="sub" style={{ marginTop: 5, color: 'var(--ink-2)' }}>Catatan: {a.catatan_tindak_lanjut}</div>}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7, alignItems: 'flex-end' }}>
                  <Badge tone={st.tone} dot>{st.label}</Badge>
                  {canHandle && <button className="btn btn-sm" onClick={() => open(a)}>Tindak lanjut</button>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <Modal open={!!edit} onClose={() => setEdit(null)} title="Tindak lanjut peringatan"
        sub={edit ? `${edit.petugas} · ${alertLabel[edit.jenis]}` : ''}
        footer={<>
          <button className="btn" onClick={() => setEdit(null)}>Batal</button>
          <button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan tindak lanjut'}</button>
        </>}>
        {edit && (
          <>
            <div className="form-error" style={{ background: 'var(--amber-soft)', color: '#92400e', marginBottom: 14 }}>
              {edit.keterangan}
            </div>
            <div className="field" style={{ marginBottom: 12 }}>
              <label>Status penanganan</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="baru">Baru</option>
                <option value="ditindaklanjuti">Ditindaklanjuti</option>
                <option value="selesai">Selesai</option>
              </select>
            </div>
            <div className="field">
              <label>Catatan tindak lanjut</label>
              <textarea value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })}
                placeholder="Contoh: sudah dihubungi, petugas sedang di area tanpa sinyal." />
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
