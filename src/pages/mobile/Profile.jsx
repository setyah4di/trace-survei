import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../components/Icons.jsx';
import { Avatar, Badge, Loading, Modal, notify, useFetch } from '../../components/UI.jsx';
import { api } from '../../api.js';
import { fmtDate, fmtTime, roleLabel, typeLabel } from '../../utils.js';

export default function Profile({ me, onLogout, refreshMe }) {
  const { data, loading, reload } = useFetch('/me');
  const [consentOpen, setConsentOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState({ lama: '', baru: '', ulang: '' });
  const current = data || me;
  const consent = current?.persetujuan;

  const agree = async () => {
    setBusy(true);
    try {
      await api('/consent', { method: 'POST', body: { versi: '1.0' } });
      notify('Persetujuan diperbarui.', 'success');
      setConsentOpen(false);
      reload();
      refreshMe?.();
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    if (pw.baru.length < 8) { notify('Kata sandi baru minimal 8 karakter.', 'error'); return; }
    if (pw.baru !== pw.ulang) { notify('Konfirmasi kata sandi tidak sama.', 'error'); return; }
    setBusy(true);
    try {
      await api('/password', { method: 'POST', body: { lama: pw.lama, baru: pw.baru } });
      notify('Kata sandi berhasil diubah.', 'success');
      setPw({ lama: '', baru: '', ulang: '' });
    } catch (err) { notify(err.message, 'error'); } finally { setBusy(false); }
  };

  if (loading && !data) return <Loading />;

  return (
    <>
      <div className="m-card" style={{ textAlign: 'center', padding: '20px 16px' }}>
        <div style={{ display: 'flex', justifyContent: 'center' }}><Avatar name={current.user.nama} /></div>
        <div style={{ fontSize: 15, fontWeight: 750, marginTop: 8 }}>{current.user.nama}</div>
        <div className="m-muted">{roleLabel[current.user.peran]} · {typeLabel[current.user.tipe]}</div>
        <div style={{ display: 'flex', gap: 6, justifyContent: 'center', marginTop: 8 }}>
          <Badge tone="indigo">{current.pml?.nama || 'Belum ada PML'}</Badge>
          <Badge tone="green" dot>Aktif</Badge>
        </div>
      </div>

      <div className="m-card">
        <div className="m-card-title"><Icon name="user" /> Data diri</div>
        <div className="divider" />
        <div className="m-kv"><span className="k">NIP / ID Mitra</span><span className="v">{current.user.nip_atau_id_mitra || '—'}</span></div>
        <div className="m-kv"><span className="k">Email</span><span className="v" style={{ fontSize: 10.8 }}>{current.user.email}</span></div>
        <div className="m-kv"><span className="k">No. HP</span><span className="v">{current.user.no_hp || '—'}</span></div>
        <div className="m-kv"><span className="k">PML</span><span className="v">{current.pml?.nama || '—'}</span></div>
      </div>

      <div className="m-card">
        <div className="m-row">
          <div className="m-card-title"><Icon name="shield" /> Persetujuan lokasi</div>
          {consent ? <Badge tone="green" dot>Disetujui</Badge> : <Badge tone="red">Belum</Badge>}
        </div>
        <div className="divider" />
        {consent ? (
          <>
            <div className="m-kv"><span className="k">Versi pernyataan</span><span className="v">{consent.versi_pernyataan}</span></div>
            <div className="m-kv"><span className="k">Disetujui pada</span><span className="v">{fmtDate(consent.disetujui_pada)} {fmtTime(consent.disetujui_pada)}</span></div>
            <div className="m-kv"><span className="k">Berlaku sampai</span><span className="v">{fmtDate(consent.berlaku_sampai)}</span></div>
            {consent.berkas_bukti && <div className="m-kv"><span className="k">Bukti</span><span className="v">{consent.berkas_bukti}</span></div>}
            <button className="btn btn-sm" style={{ marginTop: 10 }} onClick={() => setConsentOpen(true)}>Baca pernyataan</button>
          </>
        ) : (
          <>
            <div className="m-muted">Anda belum menyetujui penggunaan data lokasi sehingga belum dapat memulai tugas.</div>
            <button className="btn btn-primary btn-block" style={{ marginTop: 10 }} onClick={() => setConsentOpen(true)}>Baca & setujui</button>
          </>
        )}
      </div>

      <div className="m-card">
        <div className="m-card-title"><Icon name="lock" /> Ubah kata sandi</div>
        <form onSubmit={changePassword} style={{ marginTop: 10 }}>
          <div className="field" style={{ marginBottom: 9 }}>
            <label>Kata sandi lama</label>
            <input type="password" value={pw.lama} onChange={(e) => setPw({ ...pw, lama: e.target.value })} required />
          </div>
          <div className="field" style={{ marginBottom: 9 }}>
            <label>Kata sandi baru</label>
            <input type="password" value={pw.baru} onChange={(e) => setPw({ ...pw, baru: e.target.value })} required />
          </div>
          <div className="field" style={{ marginBottom: 11 }}>
            <label>Ulangi kata sandi baru</label>
            <input type="password" value={pw.ulang} onChange={(e) => setPw({ ...pw, ulang: e.target.value })} required />
          </div>
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan kata sandi'}</button>
        </form>
      </div>

      <div className="m-card" style={{ padding: 6 }}>
        <Link to="/app/sinkron" className="toggle-row" style={{ padding: '11px 10px' }}>
          <span style={{ display: 'flex', gap: 9, alignItems: 'center' }}><Icon name="sync" size={15} /> Antrean sinkron</span>
          <Icon name="chevron" size={15} />
        </Link>
        <Link to="/app/bantuan" className="toggle-row" style={{ padding: '11px 10px' }}>
          <span style={{ display: 'flex', gap: 9, alignItems: 'center' }}><Icon name="help" size={15} /> Bantuan & kontak</span>
          <Icon name="chevron" size={15} />
        </Link>
      </div>

      <button className="btn btn-block" style={{ color: 'var(--red)', borderColor: '#fecdd3', background: '#fff' }} onClick={onLogout}>
        <Icon name="logout" /> Keluar dari akun
      </button>

      <Modal open={consentOpen} onClose={() => setConsentOpen(false)} title="Persetujuan penggunaan data lokasi"
        sub="Versi 1.0"
        footer={<>
          <button className="btn" onClick={() => setConsentOpen(false)}>Tutup</button>
          <button className="btn btn-primary" disabled={busy} onClick={agree}>{busy ? 'Menyimpan…' : consent ? 'Setujui ulang' : 'Saya setuju'}</button>
        </>}>
        <div className="consent-box">
          <h4>Tujuan</h4>
          <p>Data lokasi digunakan untuk memverifikasi kehadiran petugas di wilayah kerja selama kegiatan survei BPS, menghitung jarak tempuh, dan menyusun rekap kehadiran lapangan.</p>
          <h4>Kapan direkam</h4>
          <p>Hanya saat Anda menekan <b>Mulai Tugas</b> hingga <b>Selesai Tugas</b>. Di luar periode itu aplikasi tidak merekam lokasi.</p>
          <h4>Data yang dikumpulkan</h4>
          <p>Titik lintang/bujur, akurasi GPS, sisa baterai, penanda lokasi palsu, waktu perekaman, serta check-in kunjungan dan foto geotag.</p>
          <h4>Penyimpanan dan akses</h4>
          <p>Data disimpan di server BPS dan hanya dapat diakses Admin Sistem, Pimpinan, serta PML sesuai cakupan. Data lokasi dihapus setelah masa retensi berakhir.</p>
          <h4>Hak Anda</h4>
          <p>Anda dapat melihat riwayat sendiri, menanyakan data Anda kepada Admin, dan menolak pelacakan. Penolakan berarti fitur Mulai Tugas tidak dapat digunakan dan akan dilaporkan kepada Admin.</p>
        </div>
      </Modal>
    </>
  );
}
