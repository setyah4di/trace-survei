import { useState } from 'react';
import Icon from '../components/Icons.jsx';
import { Avatar, Badge, Empty, Loading, Modal, notify, useFetch } from '../components/UI.jsx';
import { api } from '../api.js';
import { roleLabel, typeLabel } from '../utils.js';

const empty = { nama: '', email: '', nip_atau_id_mitra: '', no_hp: '', tipe: 'pegawai', peran: 'pcl', aktif: true, password: '' };

export default function Users() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const { data, loading, error, reload } = useFetch('/users');
  const rows = (data?.pengguna || []).filter((u) =>
    !q || `${u.nama} ${u.email} ${u.nip_atau_id_mitra || ''}`.toLowerCase().includes(q.toLowerCase()));

  const openEdit = (u) => {
    setEditId(u.id);
    setForm({ ...empty, ...u, password: '', aktif: !!u.aktif });
    setOpen(true);
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...form, tim_id: null, password: form.password || undefined };
      if (editId) await api(`/users/${editId}`, { method: 'PUT', body });
      else await api('/users', { method: 'POST', body });
      notify(editId ? 'Akun diperbarui.' : 'Akun baru dibuat.', 'success');
      setOpen(false);
      reload();
    } catch (err) { notify(err.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Manajemen Pengguna</div>
          <div className="page-sub">{rows.length} akun pegawai dan mitra</div>
        </div>
        <div className="head-actions">
          <div className="search">
            <Icon name="search" />
            <input placeholder="Cari nama atau email…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <button className="btn btn-primary" onClick={() => { setEditId(null); setForm(empty); setOpen(true); }}><Icon name="plus" /> Tambah Akun</button>
        </div>
      </div>

      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Nama</th><th>NIP / ID Mitra</th><th>Tipe</th><th>Peran</th><th>PML</th><th>Persetujuan lokasi</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan="8"><Loading /></td></tr>}
              {!loading && !rows.length && <tr><td colSpan="8"><Empty text="Tidak ada akun." icon="users" /></td></tr>}
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="cell-user">
                      <Avatar name={u.nama} sm tone={u.peran === 'pcl' ? 'green' : ''} />
                      <div>
                        <div className="nm">{u.nama}</div>
                        <div className="sub">{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="td-muted">{u.nip_atau_id_mitra || '—'}</td>
                  <td><Badge tone={u.tipe === 'mitra' ? 'amber' : 'blue'}>{typeLabel[u.tipe]}</Badge></td>
                  <td><Badge tone={u.peran === 'admin' ? 'indigo' : u.peran === 'pimpinan' ? 'blue' : u.peran === 'pml' ? 'amber' : 'gray'}>{roleLabel[u.peran]}</Badge></td>
                  <td className="td-muted">{u.peran === 'pcl' ? (u.pml_nama || '—') : '—'}</td>
                  <td>{u.persetujuan_ada ? <Badge tone="green" dot>Sudah</Badge> : <Badge tone="red">Belum</Badge>}</td>
                  <td>{u.aktif ? <Badge tone="green">Aktif</Badge> : <Badge tone="gray">Nonaktif</Badge>}</td>
                  <td><button className="btn btn-sm" onClick={() => openEdit(u)}>Ubah</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={editId ? 'Ubah akun' : 'Tambah akun baru'}
        sub="Akun pegawai memakai NIP, mitra memakai ID mitra"
        footer={<>
          <button className="btn" onClick={() => setOpen(false)}>Batal</button>
          <button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Menyimpan…' : 'Simpan akun'}</button>
        </>}>
        <form className="form-grid" onSubmit={submit}>
          <div className="field full"><label>Nama lengkap</label><input required value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} /></div>
          <div className="field"><label>Email</label><input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          <div className="field"><label>No. HP</label><input value={form.no_hp || ''} onChange={(e) => setForm({ ...form, no_hp: e.target.value })} /></div>
          <div className="field"><label>NIP / ID Mitra</label><input value={form.nip_atau_id_mitra || ''} onChange={(e) => setForm({ ...form, nip_atau_id_mitra: e.target.value })} /></div>
          <div className="field"><label>Tipe</label>
            <select value={form.tipe} onChange={(e) => setForm({ ...form, tipe: e.target.value })}>
              <option value="pegawai">Pegawai BPS</option>
              <option value="mitra">Mitra Statistik</option>
            </select>
          </div>
          <div className="field"><label>Peran</label>
            <select value={form.peran} onChange={(e) => setForm({ ...form, peran: e.target.value })}>
              <option value="pcl">PCL (Petugas / Mitra)</option>
              <option value="pml">PML (Penanggung Jawab PCL)</option>
              <option value="pimpinan">Pimpinan</option>
              <option value="admin">Admin Sistem</option>
            </select>
          </div>
          <div className="field full">
            <label>{editId ? 'Kata sandi baru (opsional)' : 'Kata sandi awal'}</label>
            <input type="password" value={form.password || ''} onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder={editId ? 'Kosongkan bila tidak diubah' : 'Default: Bps2026!'} />
          </div>
          {editId && (
            <div className="toggle-row full">
              <div><div style={{ fontWeight: 600 }}>Akun aktif</div><div className="td-muted">Akun nonaktif tidak dapat login.</div></div>
              <label className="switch">
                <input type="checkbox" checked={!!form.aktif} onChange={(e) => setForm({ ...form, aktif: e.target.checked })} />
                <span />
              </label>
            </div>
          )}
        </form>
      </Modal>
    </>
  );
}
