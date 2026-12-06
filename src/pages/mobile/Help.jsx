import Icon from '../../components/Icons.jsx';
import { useFetch } from '../../components/UI.jsx';

const TIPS = [
  ['Izin lokasi', 'pin', 'Saat pertama membuka aplikasi, pilih "Izinkan" ketika browser meminta akses lokasi. Jika pernah ditolak, buka pengaturan situs di browser → Izin → Lokasi → Izinkan, lalu muat ulang halaman.'],
  ['GPS dan akurasi', 'target', 'Aktifkan GPS dengan mode akurasi tinggi. Tunggu beberapa detik di area terbuka sampai akurasi di bawah ±30 m sebelum check-in.'],
  ['Baterai', 'battery', 'Bawa power bank untuk tugas seharian. Aplikasi mengirim titik lokasi secara berkala; baterai lemah akan memicu peringatan ke PML.'],
  ['Tanpa sinyal', 'wifiOff', 'Data lokasi dan kunjungan disimpan di antrean HP. Saat sinyal kembali, buka Antrean Sinkron lalu tekan "Kirim semua sekarang".'],
  ['Lokasi palsu', 'alert', 'Jangan memakai aplikasi pengubah lokasi. Sistem mendeteksi mock location dan mencatatnya sebagai peringatan.'],
];

export default function Help({ me }) {
  const { data } = useFetch('/me');
  const pml = data?.pml;

  return (
    <>
      <div style={{ marginBottom: 13 }}>
        <div style={{ fontSize: 18, fontWeight: 750, letterSpacing: '-.3px' }}>Bantuan</div>
        <div className="m-muted">Panduan singkat dan kontak yang bisa dihubungi.</div>
      </div>

      <div className="m-card">
        <div className="m-card-title"><Icon name="help" /> Panduan lapangan</div>
        {TIPS.map(([title, icon, text]) => (
          <div className="help-item" key={title}>
            <div className="ic"><Icon name={icon} /></div>
            <div>
              <div className="t">{title}</div>
              <div className="s">{text}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="m-card">
        <div className="m-card-title"><Icon name="phone" /> Kontak</div>
        <div className="divider" />
        {pml ? (
          <>
            <div className="m-kv"><span className="k">PML</span><span className="v">{pml.nama}</span></div>
            {pml.no_hp && (
              <a className="btn btn-primary btn-block" style={{ marginTop: 10 }} href={`tel:${pml.no_hp}`}>
                <Icon name="phone" /> Hubungi {pml.no_hp}
              </a>
            )}
            {pml.email && (
              <a className="btn btn-block" style={{ marginTop: 8 }} href={`mailto:${pml.email}`}>
                <Icon name="mail" /> {pml.email}
              </a>
            )}
          </>
        ) : (
          <div className="m-muted">Anda belum memiliki PML pada penugasan aktif. Hubungi Admin Sistem BPS.</div>
        )}
      </div>

      <div className="m-card">
        <div className="m-card-title"><Icon name="building" /> Admin Sistem BPS</div>
        <div className="divider" />
        <div className="m-muted" style={{ marginTop: 6 }}>
          Untuk masalah akun, penugasan, atau data yang tidak sesuai.
        </div>
        <a className="btn btn-block" style={{ marginTop: 10 }} href="mailto:admin@bps.go.id">
          <Icon name="mail" /> admin@bps.go.id
        </a>
      </div>

      <div className="m-card" style={{ background: '#eef2ff', borderColor: '#dbe2ff' }}>
        <div style={{ fontSize: 11.3, color: '#3730a3', lineHeight: 1.6 }}>
          Aplikasi ini hanya merekam lokasi selama tugas aktif. Jika Anda merasa pelacakan berjalan
          padahal tugas sudah selesai, segera hubungi PML dan Admin.
        </div>
      </div>
    </>
  );
}
