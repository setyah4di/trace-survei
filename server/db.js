// Muat berkas .env bila ada (tanpa dependensi tambahan).
try { process.loadEnvFile(); } catch { /* .env opsional */ }

import pg from 'pg';

const { Pool, types } = pg;

// COUNT()/SUM() di Postgres dikembalikan sebagai int8 (string). Aplikasi memakai
// angka, jadi parser diubah agar hasilnya number seperti pada SQLite.
types.setTypeParser(20, (v) => Number(v));
types.setTypeParser(1700, (v) => Number(v));

const connectionString = process.env.DATABASE_URL
  || `postgresql://${process.env.PGUSER || process.env.USER || 'postgres'}@${process.env.PGHOST || 'localhost'}:${process.env.PGPORT || 5432}/${process.env.PGDATABASE || 'trace_survei'}`;

// Supabase/Neon/Render memakai TLS. DATABASE_SSL=false memaksa tanpa TLS.
const ssl = process.env.DATABASE_SSL === 'false'
  ? false
  : process.env.DATABASE_SSL === 'true'
    || /sslmode=require|supabase\.(co|com)|neon\.tech|render\.com|azure\.com/i.test(connectionString)
    ? { rejectUnauthorized: false }
    : undefined;

const serverless = Boolean(process.env.VERCEL);

export const pool = new Pool({
  connectionString,
  ssl,
  // Di Vercel satu instance fungsi cukup satu koneksi; pooler Supabase yang
  // mengatur sisanya. Lokal tetap memakai pool lebih besar.
  max: Number(process.env.PG_POOL_MAX || (serverless ? 1 : 10)),
  idleTimeoutMillis: serverless ? 5000 : 30000,
  connectionTimeoutMillis: serverless ? 10000 : 15000,
  allowExitOnIdle: serverless,
});

pool.on('error', (err) => console.error('Postgres pool error:', err.message));

// Query ditulis dengan placeholder `?` seperti versi SQLite; di sini diubah
// menjadi $1, $2, ... agar seluruh query lama tidak perlu diubah.
export function toPgPlaceholders(sql) {
  let n = 0;
  let out = '';
  let quote = null;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    const next = sql[i + 1];
    if (lineComment) { out += c; if (c === '\n') lineComment = false; continue; }
    if (blockComment) { out += c; if (c === '*' && next === '/') { out += next; i++; blockComment = false; } continue; }
    if (!quote && c === '-' && next === '-') { lineComment = true; out += c; continue; }
    if (!quote && c === '/' && next === '*') { blockComment = true; out += c; continue; }
    if (quote) {
      out += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"') { quote = c; out += c; continue; }
    if (c === '?') { n += 1; out += `$${n}`; continue; }
    out += c;
  }
  return out;
}

export function query(text, params = []) {
  return pool.query(toPgPlaceholders(text), params);
}

export async function all(text, params = []) {
  return (await query(text, params)).rows;
}

export async function one(text, params = []) {
  return (await query(text, params)).rows[0] ?? null;
}

export function run(text, params = []) {
  return query(text, params);
}

export function exec(text) {
  return pool.query(text);
}

const SCHEMA_SQL = `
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
  pusat_lat DOUBLE PRECISION NOT NULL,
  pusat_lng DOUBLE PRECISION NOT NULL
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
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  sesi_id TEXT NOT NULL REFERENCES sesi_tugas(id),
  pengguna_id TEXT NOT NULL REFERENCES pengguna(id),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  akurasi_meter DOUBLE PRECISION,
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
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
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
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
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
  jarak_tempuh_km DOUBLE PRECISION DEFAULT 0,
  durasi_aktif_menit INTEGER DEFAULT 0,
  UNIQUE (pengguna_id, tanggal)
);

CREATE TABLE IF NOT EXISTS log_audit (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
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
`;

let schemaReady = null;

/**
 * Membuat tabel bila belum ada. Aman dipanggil berulang; hasilnya di-cache
 * per proses agar cold start berikutnya tidak menjalankan DDL lagi.
 */
export function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await exec(SCHEMA_SQL);

      // Data lama dipetakan ke survei yang sudah tercatat pada penugasan.
      await run(
        `INSERT INTO wilayah_survei (wilayah_id,survei_id,dibuat_pada)
         SELECT a.wilayah_id, MIN(a.survei_id), ? FROM penugasan a GROUP BY a.wilayah_id
         ON CONFLICT (wilayah_id) DO NOTHING`,
        [new Date().toISOString()]
      );
    })().catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

export async function audit(userId, aksi, objek = null, detail = null, ip = null) {
  try {
    await run(
      'INSERT INTO log_audit (pengguna_id, aksi, objek, detail, alamat_ip, waktu) VALUES (?,?,?,?,?,?)',
      [userId, aksi, objek, detail ? JSON.stringify(detail) : null, ip, new Date().toISOString()]
    );
  } catch (e) {
    console.error('Gagal menulis audit:', e.message);
  }
}

export async function getSetting(kunci, fallback = null) {
  const row = await one('SELECT nilai FROM pengaturan WHERE kunci = ?', [kunci]);
  return row ? row.nilai : fallback;
}

export function closePool() {
  return pool.end();
}
