import { useState } from 'react';
import Icon from '../components/Icons.jsx';
import ImportExcel from '../components/ImportExcel.jsx';
import { Badge, Empty, Loading, Modal, notify, useFetch } from '../components/UI.jsx';
import { api, qs } from '../api.js';
import { fmtDate, typeLabel } from '../utils.js';

const emptyForm = {
  survei_id: '', pengguna_id: '', pml_id: '', wilayah_id: '', target_responden: 0,
};

export default function Assignments({ me }) {
  const [status, setStatus] = useState('');
  const [surveiFilter, setSurveiFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const { data, loading, error, reload } = useFetch(
    `/assignments${qs({ status, survei_id: surveiFilter })}`,
    [status, surveiFilter],
  );
  const { data: options } = useFetch('/options');
  const rows = data?.penugasan || [];
  const isAdmin = me.user.peran === 'admin';
  const surveyRegions = (options?.wilayah || []).filter((w) => !form.survei_id || w.survei_id === form.survei_id);
  const selectedSurvey = (options?.survei || []).find((s) => s.id === form.survei_id);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/assignments', { method: 'POST', body: form });
      notify('Penugasan berhasil dibuat.', 'success');
      setOpen(false);
      setForm(emptyForm);
      reload();
    } catch (err) { notify(err.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Penugasan</div>
          <div className="page-sub">
            Setiap penugasan otomatis berstatus selesai setelah seluruh target responden SLS selesai didata
          </div>
        </div>
        <div className="head-actions">
          <select value={surveiFilter} onChange={(e) => setSurveiFilter(e.target.value)}>
            <option value="">Semua survei</option>
            {(options?.survei || []).map((s) => <option key={s.id} value={s.id}>{s.nama}</option>)}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Semua status</option>
            <option value="aktif">Aktif</option>
            <option value="selesai">Selesai</option>
          </select>
          {isAdmin && (
            <button className="btn btn-sm" onClick={() => setImportOpen(true)}>
              <Icon name="download" /> Import Excel
            </button>
          )}
          {isAdmin && <button className="btn btn-primary" onClick={() => setOpen(true)}><Icon name="plus" /> Buat Penugasan</button>}
        </div>
      </div>

      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>PCL</th><th>PML</th><th>Survei</th><th>Wilayah (SLS)</th><th>Periode</th><th>Responden</th><th>Status</th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan="7"><Loading /></td></tr>}
              {!loading && !rows.length && <tr><td colSpan="7"><Empty text="Belum ada penugasan." icon="target" /></td></tr>}
              {rows.map((a) => {
                const target = Number(a.target_responden) || 0;
                const selesai = Number(a.responden_selesai) || 0;
                const persen = target > 0 ? Math.min(100, Math.round((selesai / target) * 100)) : 0;
                return (
                  <tr key={a.id}>
                    <td>
                      <div className="td-strong">{a.petugas}</div>
                      <div className="td-muted">{typeLabel[a.tipe]}</div>
                    </td>
                    <td className="td-muted">{a.pml || '—'}</td>
                    <td>
                      <div>{a.survei}</div>
                    </td>
                    <td>
                      <div>{a.desa || a.wilayah}</div>
                      <div className="td-muted">{a.kecamatan} · {a.kode_wilayah}</div>
                    </td>
                    <td className="td-muted">{fmtDate(a.tanggal_mulai)} – {fmtDate(a.tanggal_selesai)}</td>
                    <td>
                      {target > 0 ? (
                        <>
                          <div className="td-strong">{selesai} / {target}</div>
                          <div className="td-muted">{persen}% selesai</div>
                        </>
                      ) : <span className="td-muted">Tanpa target</span>}
                    </td>
                    <td><Badge tone={a.status === 'aktif' ? 'green' : 'gray'}>{a.status}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Buat penugasan baru"
        sub="Petugas akan melihat wilayah ini di aplikasi mobile"
        footer={<>
          <button className="btn" onClick={() => setOpen(false)}>Batal</button>
          <button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Menyimpan…' : 'Simpan penugasan'}</button>
        </>}>
        <form className="form-grid" onSubmit={submit}>
          <div className="field full">
            <label>PCL (Petugas / Mitra)</label>
            <select required value={form.pengguna_id} onChange={(e) => setForm({ ...form, pengguna_id: e.target.value })}>
              <option value="">Pilih PCL…</option>
              {(options?.petugas || []).map((p) => <option key={p.id} value={p.id}>{p.nama} ({typeLabel[p.tipe]})</option>)}
            </select>
          </div>
          <div className="field full">
            <label>PML penanggung jawab</label>
            <select required value={form.pml_id} onChange={(e) => setForm({ ...form, pml_id: e.target.value })}>
              <option value="">Pilih PML…</option>
              {(options?.pml || []).map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}
            </select>
          </div>
          <div className="field full">
            <label>Survei</label>
            <select required value={form.survei_id} onChange={(e) => setForm({ ...form, survei_id: e.target.value, wilayah_id: '' })}>
              <option value="">Pilih survei…</option>
              {(options?.survei || []).map((s) => <option key={s.id} value={s.id}>{s.nama}</option>)}
            </select>
          </div>
          <div className="field full">
            <label>Wilayah (SLS)</label>
            <select required disabled={!form.survei_id} value={form.wilayah_id} onChange={(e) => setForm({ ...form, wilayah_id: e.target.value })}>
              <option value="">{!form.survei_id ? 'Pilih survei terlebih dahulu…' : surveyRegions.length ? 'Pilih wilayah…' : 'Belum ada wilayah untuk survei ini'}</option>
              {surveyRegions.map((w) => <option key={w.id} value={w.id}>{w.kode_wilayah} · {w.desa || w.nama} ({w.kecamatan})</option>)}
            </select>
          </div>
          <div className="field full">
            <label>Periode penugasan</label>
            <div className="td-muted" style={{ padding: '9px 0' }}>
              {selectedSurvey
                ? `${fmtDate(selectedSurvey.tanggal_mulai)} – ${fmtDate(selectedSurvey.tanggal_selesai)} (otomatis mengikuti periode survei)`
                : 'Otomatis mengikuti periode survei yang dipilih.'}
            </div>
          </div>
          <div className="field full">
            <label>Target responden</label>
            <input type="number" min="0" value={form.target_responden}
              onChange={(e) => setForm({ ...form, target_responden: e.target.value })} />
            <div className="td-muted" style={{ marginTop: 4 }}>
              Penugasan otomatis berstatus selesai saat jumlah responden yang dikunjungi mencapai target ini. Isi 0 bila tidak memakai target.
            </div>
          </div>
        </form>
      </Modal>

      <ImportExcel
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import penugasan dari Excel"
        sub="Satu baris untuk satu penugasan PCL pada wilayah SLS tertentu"
        templateHref="/api/assignments/template"
        uploadPath="/assignments/import"
        petunjuk={[
          'Satu baris mewakili satu penugasan PCL.',
          'Survei diisi nama atau kode survei yang sudah ada.',
          'PCL dan PML diisi email akun (boleh NIP/ID mitra atau nama lengkap).',
          'Kode Wilayah adalah kode SLS; bila kosong isi Kecamatan dan Desa/Kelurahan.',
          'Periode penugasan otomatis mengikuti tanggal mulai dan selesai survei yang dipilih.',
          'Target responden dipakai untuk menutup penugasan otomatis setelah semua responden selesai didata.',
        ]}
        onDone={reload}
      />
    </>
  );
}
