import { useState } from 'react';
import Icon from '../components/Icons.jsx';
import { api } from '../api.js';

const DEMO = [
  ['admin@bps.go.id', 'Admin Sistem'],
  ['pimpinan@bps.go.id', 'Pimpinan'],
  ['rina@bps.go.id', 'PML'],
  ['joko@mitra.bps.go.id', 'PCL'],
];

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('admin@bps.go.id');
  const [password, setPassword] = useState('Bps2026!');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const d = await api('/login', { method: 'POST', body: { email, password } });
      onLogin(d.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="login-art">
        <div className="login-brand">
          <div className="brand-mark"><Icon name="pin" size={21} /></div>
          <div>
            <div>TraceSurvei</div>
            <div style={{ fontSize: 10, color: '#8194b3', fontWeight: 500, letterSpacing: '.4px' }}>BADAN PUSAT STATISTIK</div>
          </div>
        </div>

        <div className="login-hero">
          <h1>Pantau petugas lapangan, <span>tanpa mengawasi berlebihan.</span></h1>
          <p>
            Pelacakan lokasi hanya aktif selama petugas menekan <b>Mulai Tugas</b> dan berhenti saat
            <b> Selesai Tugas</b> — dengan persetujuan tertulis, batas wilayah kerja, dan masa retensi data.
          </p>
          <div className="login-points">
            <div className="login-point"><span className="tick"><Icon name="check" size={12} /></span> Peta posisi terakhir dan peringatan otomatis</div>
            <div className="login-point"><span className="tick"><Icon name="check" size={12} /></span> Check-in kunjungan dengan foto geotag</div>
            <div className="login-point"><span className="tick"><Icon name="check" size={12} /></span> Rekap harian dan ekspor laporan lapangan</div>
          </div>
        </div>

        <div className="login-foot">Dokumen internal · Rancangan sistem pelacakan petugas BPS</div>
      </div>

      <div className="login-form-wrap">
        <form className="login-form" onSubmit={submit}>
          <h2>Masuk ke dashboard</h2>
          <p className="lead">Gunakan akun BPS atau akun mitra yang diberikan Admin Sistem.</p>

          {error && <div className="login-error">{error}</div>}

          <div className="field">
            <label>Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
          </div>
          <div className="field">
            <label>Kata sandi</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
          </div>

          <button className="btn btn-primary btn-block" style={{ marginTop: 8, padding: '11px' }} disabled={busy}>
            {busy ? 'Memeriksa…' : 'Masuk'}
          </button>

          <div className="demo-box">
            <div className="t">Akun demo — kata sandi Bps2026!</div>
            {DEMO.map(([mail, label]) => (
              <div className="demo-row" key={mail}>
                <div>
                  <div style={{ fontWeight: 600 }}>{label}</div>
                  <div className="r">{mail}</div>
                </div>
                <button type="button" onClick={() => { setEmail(mail); setPassword('Bps2026!'); }}>Isi</button>
              </div>
            ))}
          </div>
        </form>
      </div>
    </div>
  );
}
