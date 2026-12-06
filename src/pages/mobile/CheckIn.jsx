import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../components/Icons.jsx';
import { Badge, Empty, Loading, notify, useFetch } from '../../components/UI.jsx';
import { api } from '../../api.js';
import { enqueue } from '../../offline.js';
import { fmtTime, statusVisit, todayKey } from '../../utils.js';

function getPosition() {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 12000, maximumAge: 3000 });
  });
}

function compress(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 900;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function CheckIn({ me }) {
  const { data: meData, reload: reloadMe } = useFetch('/me');
  const today = todayKey();
  const { data: visitData, reload: reloadVisits } = useFetch(`/visits?from=${today}&to=${today}`);
  const session = (meData || me)?.sesi_aktif;
  const [form, setForm] = useState({ kode_target: '', nama_target: '', status_kunjungan: 'berhasil', catatan: '' });
  const [photo, setPhoto] = useState(null);
  const [pos, setPos] = useState(null);
  const [geoError, setGeoError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const visits = visitData?.kunjungan || [];

  const locate = async () => {
    try {
      const p = await getPosition();
      setPos({ lat: p.coords.latitude, lng: p.coords.longitude, akurasi: Math.round(p.coords.accuracy) });
      setGeoError('');
    } catch (e) {
      setGeoError(e.code === 1 ? 'Izin lokasi ditolak. Aktifkan izin lokasi di pengaturan browser.' : 'Lokasi belum tersedia.');
    }
  };

  useEffect(() => { locate(); }, []);

  const pickPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try { setPhoto(await compress(file)); } catch { notify('Gagal membaca foto.', 'error'); }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.kode_target.trim()) { notify('Kode target wajib diisi.', 'error'); return; }
    setBusy(true);
    try {
      let p = pos;
      if (!p) {
        const g = await getPosition();
        p = { lat: g.coords.latitude, lng: g.coords.longitude };
        setPos({ ...p, akurasi: Math.round(g.coords.accuracy) });
      }
      const body = {
        ...form,
        kode_target: form.kode_target.trim(),
        nama_target: form.nama_target.trim(),
        lat: p.lat,
        lng: p.lng,
        foto: photo || undefined,
      };
      try {
        await api('/visits', { method: 'POST', body });
        notify('Kunjungan tersimpan.', 'success');
      } catch (err) {
        if (!navigator.onLine || err.name === 'TypeError') {
          enqueue({ url: '/visits', body });
          notify('Offline — kunjungan disimpan di antrean HP.', 'success');
        } else {
          throw err;
        }
      }
      setForm({ kode_target: '', nama_target: '', status_kunjungan: 'berhasil', catatan: '' });
      setPhoto(null);
      if (fileRef.current) fileRef.current.value = '';
      reloadVisits();
      reloadMe();
    } catch (err) {
      notify(err.message || 'Gagal menyimpan kunjungan.', 'error');
    } finally { setBusy(false); }
  };

  if (!session) {
    return (
      <>
        <div style={{ marginBottom: 13 }}>
          <div style={{ fontSize: 18, fontWeight: 750 }}>Check-in Kunjungan</div>
          <div className="m-muted">Catat kunjungan responden atau usaha.</div>
        </div>
        <div className="m-card" style={{ textAlign: 'center', padding: '28px 18px' }}>
          <Icon name="play" size={26} />
          <div style={{ fontSize: 14, fontWeight: 700, marginTop: 8 }}>Belum ada tugas aktif</div>
          <div className="m-muted" style={{ marginTop: 4 }}>Tekan Mulai Tugas di Beranda sebelum mencatat kunjungan.</div>
          <Link to="/app" className="btn btn-primary btn-block" style={{ marginTop: 14 }}>Ke Beranda</Link>
        </div>
      </>
    );
  }

  return (
    <>
      <div style={{ marginBottom: 13 }}>
        <div style={{ fontSize: 18, fontWeight: 750, letterSpacing: '-.3px' }}>Check-in Kunjungan</div>
        <div className="m-muted">Sesi aktif sejak {fmtTime(session.waktu_mulai)} · foto & lokasi ikut tersimpan.</div>
      </div>

      <form className="m-card" onSubmit={submit}>
        <div className="field" style={{ marginBottom: 11 }}>
          <label>Kode target / responden *</label>
          <input value={form.kode_target} onChange={(e) => setForm({ ...form, kode_target: e.target.value })}
            placeholder="Contoh: T-0123 atau kode usaha" required />
        </div>
        <div className="field" style={{ marginBottom: 11 }}>
          <label>Nama responden / usaha</label>
          <input value={form.nama_target} onChange={(e) => setForm({ ...form, nama_target: e.target.value })}
            placeholder="Contoh: Warung Sederhana" />
        </div>

        <label style={{ fontSize: 11.3, fontWeight: 650, color: 'var(--ink-2)' }}>Status kunjungan</label>
        <div className="radio-cards" style={{ margin: '6px 0 12px' }}>
          {[['berhasil', 'Berhasil'], ['tidak_ditemui', 'Tidak ditemui'], ['menolak', 'Menolak']].map(([v, l]) => (
            <label key={v} className="radio-card">
              <input type="radio" name="status" value={v} checked={form.status_kunjungan === v}
                onChange={() => setForm({ ...form, status_kunjungan: v })} />
              {l}
            </label>
          ))}
        </div>

        <div className="field" style={{ marginBottom: 11 }}>
          <label>Catatan</label>
          <textarea value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })}
            placeholder="Kondisi responden, alasan menolak, rencana kunjungan ulang…" style={{ minHeight: 64 }} />
        </div>

        <label style={{ fontSize: 11.3, fontWeight: 650, color: 'var(--ink-2)' }}>Foto geotag</label>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={pickPhoto} style={{ display: 'none' }} />
        <div className="photo-drop" style={{ margin: '6px 0 12px' }} onClick={() => fileRef.current?.click()}>
          {photo ? <img src={photo} alt="Pratinjau" /> : (
            <>
              <Icon name="camera" />
              <div>Ambil foto atau pilih dari galeri</div>
            </>
          )}
        </div>

        <div style={{ background: '#f8faff', border: '1px solid var(--line)', borderRadius: 10, padding: 10, marginBottom: 12 }}>
          <div className="m-row">
            <div style={{ fontSize: 11.3, fontWeight: 650 }}>
              <Icon name="pin" size={13} /> {pos ? `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}` : 'Mencari lokasi…'}
            </div>
            <button type="button" className="btn btn-sm" onClick={locate}>Perbarui</button>
          </div>
          <div className="m-muted" style={{ marginTop: 3 }}>
            {pos ? `Akurasi ±${pos.akurasi} m` : geoError || 'Lokasi digunakan untuk verifikasi kunjungan.'}
          </div>
        </div>

        <button className="btn btn-primary btn-block" disabled={busy} style={{ padding: 11 }}>
          {busy ? 'Menyimpan…' : 'Simpan kunjungan'}
        </button>
      </form>

      <div className="m-section-title">Kunjungan hari ini ({visits.length})</div>
      <div className="m-card">
        {!visits.length && <Empty text="Belum ada kunjungan hari ini." icon="clipboard" />}
        {visits.map((v) => {
          const st = statusVisit(v.status_kunjungan);
          return (
            <div className="m-list-item" key={v.id}>
              <div>
                <div className="t">{v.nama_target || v.kode_target}</div>
                <div className="s">{v.kode_target} · {v.wilayah}</div>
                <div className="s">{fmtTime(v.waktu_checkin)} {v.diverifikasi_oleh ? '· terverifikasi' : ''}</div>
              </div>
              <div className="right"><Badge tone={st.tone}>{st.label}</Badge></div>
            </div>
          );
        })}
      </div>
    </>
  );
}
