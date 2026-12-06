import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = join(__dirname, 'data');
mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(join(dataDir, 'trace.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS tim (
  id TEXT PRIMARY KEY,
  nama_tim TEXT NOT NULL,
  kecamatan TEXT,
  pml_id TEXT
);

CREATE TABLE IF NOT EXISTS pengguna (
  id TEXT PRIMARY KEY,
  nip_atau_id_mitra TEXT,
  nama TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  no_hp TEXT,
  tipe TEXT NOT NULL CHECK (tipe IN ('pegawai','mitra')),
  peran TEXT NOT NULL CHECK (peran IN ('admin','pimpinan','pml','pcl')),
  tim_id TEXT REFERENCES tim(id),
  aktif INTEGER NOT NULL DEFAULT 1,
  password_hash TEXT NOT NULL,
  dibuat_pada TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS persetujuan_lokasi (
  id TEXT PRIMARY KEY,
  pengguna_id TEXT NOT NULL REFERENCES pengguna(id),
  versi_pernyataan TEXT NOT NULL,
  disetujui_pada TEXT NOT NULL,
  berlaku_sampai TEXT,
  berkas_bukti TEXT
);

CREATE TABLE IF NOT EXISTS survei (
  id TEXT PRIMARY KEY,
  kode TEXT NOT NULL,
  nama TEXT NOT NULL,
  tanggal_mulai TEXT NOT NULL,
  tanggal_selesai TEXT NOT NULL,
  jam_tugas_mulai TEXT NOT NULL DEFAULT '00:00',
  jam_tugas_selesai TEXT NOT NULL DEFAULT '23:59',
  interval_lokasi_detik INTEGER NOT NULL DEFAULT 300,
  masa_retensi_hari INTEGER NOT NULL DEFAULT 180
);

CREATE TABLE IF NOT EXISTS wilayah (
  id TEXT PRIMARY KEY,
  kode_wilayah TEXT NOT NULL,
  nama TEXT NOT NULL,
  kecamatan TEXT,
  desa TEXT,
  geometri TEXT NOT NULL,
  pusat_lat REAL NOT NULL,
  pusat_lng REAL NOT NULL
);

-- Satu wilayah kerja dimiliki oleh satu survei. Ini mencegah wilayah dari
-- survei A dipilih saat membuat penugasan untuk survei B.
CREATE TABLE IF NOT EXISTS wilayah_survei (
  wilayah_id TEXT PRIMARY KEY REFERENCES wilayah(id),
  survei_id TEXT NOT NULL REFERENCES survei(id),
  dibuat_pada TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS penugasan (
  id TEXT PRIMARY KEY,
  survei_id TEXT NOT NULL REFERENCES survei(id),
  pengguna_id TEXT NOT NULL REFERENCES pengguna(id),
  wilayah_id TEXT NOT NULL REFERENCES wilayah(id),
  pml_id TEXT REFERENCES pengguna(id),
  target_responden INTEGER NOT NULL DEFAULT 0,
  tanggal_mulai TEXT NOT NULL,
  tanggal_selesai TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','selesai','dibatalkan')),
  dibuat_pada TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sesi_tugas (
  id TEXT PRIMARY KEY,
  pengguna_id TEXT NOT NULL REFERENCES pengguna(id),
  penugasan_id TEXT NOT NULL REFERENCES penugasan(id),
  waktu_mulai TEXT NOT NULL,
  waktu_selesai TEXT,
  perangkat TEXT,
  versi_aplikasi TEXT,
  status TEXT NOT NULL DEFAULT 'berjalan' CHECK (status IN ('berjalan','selesai','terputus'))
);

CREATE TABLE IF NOT EXISTS log_lokasi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sesi_id TEXT NOT NULL REFERENCES sesi_tugas(id),
  pengguna_id TEXT NOT NULL REFERENCES pengguna(id),
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  akurasi_meter REAL,
  baterai_persen INTEGER,
  mock_location INTEGER NOT NULL DEFAULT 0,
  di_dalam_wilayah INTEGER NOT NULL DEFAULT 1,
  direkam_pada TEXT NOT NULL,
  diterima_pada TEXT NOT NULL,
  idempotency_key TEXT
);

CREATE TABLE IF NOT EXISTS kunjungan (
  id TEXT PRIMARY KEY,
  sesi_id TEXT REFERENCES sesi_tugas(id),
  pengguna_id TEXT NOT NULL REFERENCES pengguna(id),
  penugasan_id TEXT NOT NULL REFERENCES penugasan(id),
  kode_target TEXT NOT NULL,
  nama_target TEXT,
  lat REAL,
  lng REAL,
  status_kunjungan TEXT NOT NULL CHECK (status_kunjungan IN ('berhasil','tidak_ditemui','menolak')),
  catatan TEXT,
  waktu_checkin TEXT NOT NULL,
  diverifikasi_oleh TEXT,
  diverifikasi_pada TEXT
);

CREATE TABLE IF NOT EXISTS foto_kunjungan (
  id TEXT PRIMARY KEY,
  kunjungan_id TEXT NOT NULL REFERENCES kunjungan(id),
  path_berkas TEXT,
  lat REAL,
  lng REAL,
  diambil_pada TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS peringatan (
  id TEXT PRIMARY KEY,
  pengguna_id TEXT NOT NULL REFERENCES pengguna(id),
  sesi_id TEXT REFERENCES sesi_tugas(id),
  jenis TEXT NOT NULL CHECK (jenis IN ('luar_wilayah','tanpa_data','gps_mati','mock_location','baterai_rendah')),
  keterangan TEXT,
  waktu TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'baru' CHECK (status IN ('baru','ditindaklanjuti','selesai')),
  ditangani_oleh TEXT,
  catatan_tindak_lanjut TEXT
);

CREATE TABLE IF NOT EXISTS rekap_harian (
  id TEXT PRIMARY KEY,
  pengguna_id TEXT NOT NULL REFERENCES pengguna(id),
  tanggal TEXT NOT NULL,
  jam_mulai TEXT,
  jam_selesai TEXT,
  jumlah_kunjungan INTEGER DEFAULT 0,
  jarak_tempuh_km REAL DEFAULT 0,
  durasi_aktif_menit INTEGER DEFAULT 0,
  UNIQUE (pengguna_id, tanggal)
);

CREATE TABLE IF NOT EXISTS log_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pengguna_id TEXT,
  aksi TEXT NOT NULL,
  objek TEXT,
  detail TEXT,
  alamat_ip TEXT,
  waktu TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pengaturan (
  kunci TEXT PRIMARY KEY,
  nilai TEXT,
  keterangan TEXT
);

CREATE TABLE IF NOT EXISTS sesi_login (
  token TEXT PRIMARY KEY,
  pengguna_id TEXT NOT NULL REFERENCES pengguna(id),
  dibuat_pada TEXT NOT NULL,
  kedaluwarsa TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_log_sesi ON log_lokasi (sesi_id, direkam_pada);
CREATE INDEX IF NOT EXISTS idx_log_pengguna ON log_lokasi (pengguna_id, direkam_pada);
CREATE INDEX IF NOT EXISTS idx_kunjungan_waktu ON kunjungan (waktu_checkin);
CREATE INDEX IF NOT EXISTS idx_sesi_pengguna ON sesi_tugas (pengguna_id, waktu_mulai);
`);

// Migrasi dari rancangan lama: Ketua Tim → PML dan Petugas → PCL.
// SQLite tidak dapat mengubah CHECK constraint secara langsung, sehingga
// tabel pengguna lama dibuat ulang sekali tanpa menghapus data relasionalnya.
const timColumns = db.prepare("PRAGMA table_info('tim')").all().map((c) => c.name);
if (timColumns.includes('ketua_id') && !timColumns.includes('pml_id')) {
  db.exec('ALTER TABLE tim RENAME COLUMN ketua_id TO pml_id');
}

// Konsep tim dihapus: setiap penugasan kini menunjuk satu PML yang
// bertanggung jawab atas PCL tersebut pada survei terkait.
const penugasanColumns = db.prepare("PRAGMA table_info('penugasan')").all().map((c) => c.name);
if (!penugasanColumns.includes('pml_id')) {
  db.exec('ALTER TABLE penugasan ADD COLUMN pml_id TEXT');
  db.exec(`
    UPDATE penugasan SET pml_id = (
      SELECT t.pml_id FROM pengguna p JOIN tim t ON t.id = p.tim_id WHERE p.id = penugasan.pengguna_id
    ) WHERE pml_id IS NULL
  `);
}
if (!penugasanColumns.includes('target_responden')) {
  db.exec('ALTER TABLE penugasan ADD COLUMN target_responden INTEGER NOT NULL DEFAULT 0');
}

const penggunaSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='pengguna'").get()?.sql || '';
if (penggunaSchema.includes("'ketua_tim'") || penggunaSchema.includes("'petugas'")) {
  db.exec(`
    PRAGMA foreign_keys = OFF;
    BEGIN;
    CREATE TABLE pengguna_baru (
      id TEXT PRIMARY KEY,
      nip_atau_id_mitra TEXT,
      nama TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      no_hp TEXT,
      tipe TEXT NOT NULL CHECK (tipe IN ('pegawai','mitra')),
      peran TEXT NOT NULL CHECK (peran IN ('admin','pimpinan','pml','pcl')),
      tim_id TEXT REFERENCES tim(id),
      aktif INTEGER NOT NULL DEFAULT 1,
      password_hash TEXT NOT NULL,
      dibuat_pada TEXT NOT NULL
    );
    INSERT INTO pengguna_baru
      SELECT id,nip_atau_id_mitra,nama,email,no_hp,tipe,
        CASE peran WHEN 'ketua_tim' THEN 'pml' WHEN 'petugas' THEN 'pcl' ELSE peran END,
        tim_id,aktif,password_hash,dibuat_pada
      FROM pengguna;
    DROP TABLE pengguna;
    ALTER TABLE pengguna_baru RENAME TO pengguna;
    COMMIT;
    PRAGMA foreign_keys = ON;
  `);
}

// Data lama dipetakan ke survei yang sudah tercatat pada penugasan. Data demo
// terbaru selalu memakai relasi ini sejak proses seed.
db.prepare(
  `INSERT OR IGNORE INTO wilayah_survei (wilayah_id,survei_id,dibuat_pada)
   SELECT a.wilayah_id, MIN(a.survei_id), ? FROM penugasan a GROUP BY a.wilayah_id`
).run(new Date().toISOString());

export function audit(userId, aksi, objek = null, detail = null, ip = null) {
  db.prepare(
    'INSERT INTO log_audit (pengguna_id, aksi, objek, detail, alamat_ip, waktu) VALUES (?,?,?,?,?,?)'
  ).run(userId, aksi, objek, detail ? JSON.stringify(detail) : null, ip, new Date().toISOString());
}

export function getSetting(kunci, fallback = null) {
  const row = db.prepare('SELECT nilai FROM pengaturan WHERE kunci = ?').get(kunci);
  return row ? row.nilai : fallback;
}
