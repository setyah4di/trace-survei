import express from 'express';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';
import { all, one, run, exec, audit, getSetting, ensureSchema } from './db.js';
import { hashPassword, newToken, verifyPassword } from './auth.js';
import { circlePolygon, haversine, pointInPolygon } from './geo.js';
import { WILAYAH_MASTER, cariDesa } from './wilayah.js';
import { recomputeRekap, seedDatabase } from './seed.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
const serverless = Boolean(process.env.VERCEL);
const uploadDir = join(__dirname, 'uploads');

// Di Vercel filesystem hanya-baca; foto disimpan di Supabase Storage.
if (!serverless) {
  mkdirSync(uploadDir, { recursive: true });
  app.use('/uploads', express.static(uploadDir));
}

const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
const SUPABASE_BUCKET = process.env.SUPABASE_BUCKET || 'foto-kunjungan';
const pakaiStorage = Boolean(SUPABASE_URL && SUPABASE_KEY);

// Vercel membatasi body permintaan ±4,5 MB (foto sudah dikompres di browser).
app.use(express.json({ limit: serverless ? '4mb' : '10mb' }));

// Hanya aktif bila frontend dipisah (mis. Vercel). Isi WEB_ORIGIN=https://app.vercel.app
const WEB_ORIGIN = String(process.env.WEB_ORIGIN || '').replace(/\/$/, '');
if (WEB_ORIGIN) {
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', WEB_ORIGIN);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      return res.sendStatus(204);
    }
    next();
  });
}
const cookieFlags = WEB_ORIGIN ? 'SameSite=None; Secure' : 'SameSite=Lax';

const empty = async () => (await one('SELECT COUNT(*) c FROM pengguna', [])).c === 0;
await ensureSchema();
// Data demo hanya diisi saat dijalankan lokal; di Vercel pakai `npm run db:init -- --seed`.
if (!serverless && await empty()) await seedDatabase();

function parseCookies(header = '') {
  return Object.fromEntries(
    header.split(';').map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i).trim(), decodeURIComponent(p.slice(i + 1))];
    }).filter(([k]) => k)
  );
}

function publicUser(u) {
  if (!u) return null;
  const { password_hash, ...rest } = u;
  return { ...rest, aktif: !!rest.aktif };
}

async function consentFor(userId) {
  return (await one('SELECT * FROM persetujuan_lokasi WHERE pengguna_id = ? ORDER BY disetujui_pada DESC LIMIT 1', [userId]));
}

async function activeSession(userId) {
  return (await one(`SELECT s.*, sv.interval_lokasi_detik, sv.masa_retensi_hari
     FROM sesi_tugas s
     LEFT JOIN penugasan a ON a.id = s.penugasan_id
     LEFT JOIN survei sv ON sv.id = a.survei_id
     WHERE s.pengguna_id = ? AND s.status = 'berjalan'
     ORDER BY s.waktu_mulai DESC LIMIT 1`, [userId]));
}

async function visibleUserIds(user) {
  if (user.peran === 'admin' || user.peran === 'pimpinan') {
    return (await all("SELECT id FROM pengguna WHERE peran = 'pcl'", [])).map((r) => r.id);
  }
  if (user.peran === 'pml') {
    // PML bertanggung jawab atas PCL yang tercatat pada penugasan yang ia pegang.
    return (await all('SELECT DISTINCT pengguna_id FROM penugasan WHERE pml_id = ?', [user.id])).map((r) => r.pengguna_id);
  }
  return [user.id];
}

async function scopedIds(user, alias = 'pengguna_id') {
  const ids = await visibleUserIds(user);
  if (!ids.length) return { sql: '1=0', params: [] };
  return { sql: `${alias} IN (${ids.map(() => '?').join(',')})`, params: ids };
}

async function canSeeUser(user, targetId) {
  if (user.peran === 'admin' || user.peran === 'pimpinan') return true;
  if (user.peran === 'pml') {
    const pcl = (await one("SELECT peran FROM pengguna WHERE id = ?", [targetId]));
    if (pcl?.peran !== 'pcl') return false;
    return !!(await one('SELECT 1 x FROM penugasan WHERE pengguna_id = ? AND pml_id = ? LIMIT 1', [targetId, user.id]));
  }
  return targetId === user.id;
}

function normKey(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function pickCell(row, aliases) {
  const map = {};
  for (const [k, v] of Object.entries(row)) map[normKey(k)] = v;
  for (const alias of aliases) {
    const v = map[normKey(alias)];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return '';
}

function bacaSheetExcel(base64) {
  const buf = Buffer.from(String(base64 || '').replace(/^data:[^;]+;base64,/, ''), 'base64');
  if (!buf.length) throw new Error('Berkas kosong atau tidak terbaca.');
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error('Berkas Excel tidak memiliki lembar data.');
  return XLSX.utils.sheet_to_json(ws, { defval: '', raw: true });
}

async function cariSurvei(nilai) {
  const key = String(nilai || '').trim().toLowerCase();
  if (!key) return null;
  let row = (await one('SELECT * FROM survei WHERE lower(kode) = ? OR lower(nama) = ?', [key, key]));
  if (row) return row;
  const rows = (await all('SELECT * FROM survei WHERE lower(nama) LIKE ? OR lower(kode) LIKE ?', [`%${key}%`, `%${key}%`]));
  return rows.length === 1 ? rows[0] : null;
}

async function cariPengguna(nilai, peran) {
  const key = String(nilai || '').trim().toLowerCase();
  if (!key) return null;
  let row = (await one(`SELECT * FROM pengguna WHERE peran = ? AND (lower(email) = ? OR lower(nip_atau_id_mitra) = ? OR lower(nama) = ?)`, [peran, key, key, key]));
  if (row) return row;
  const rows = (await all(`SELECT * FROM pengguna WHERE peran = ? AND (lower(nama) LIKE ? OR lower(email) LIKE ?)`, [peran, `%${key}%`, `%${key}%`]));
  return rows.length === 1 ? rows[0] : null;
}

async function cariWilayahSurvei(surveiId, kodeWilayah, kecamatan, desa) {
  const kode = String(kodeWilayah || '').trim();
  if (kode) {
    const row = (await one(`SELECT w.* FROM wilayah w JOIN wilayah_survei ws ON ws.wilayah_id = w.id
       WHERE ws.survei_id = ? AND lower(w.kode_wilayah) = lower(?) LIMIT 1`, [surveiId, kode]));
    if (row) return row;
  }
  if (kecamatan && desa) {
    return (await one(`SELECT w.* FROM wilayah w JOIN wilayah_survei ws ON ws.wilayah_id = w.id
       WHERE ws.survei_id = ? AND lower(w.kecamatan) = lower(?) AND lower(w.desa) = lower(?) LIMIT 1`, [surveiId, String(kecamatan).trim(), String(desa).trim()])) || null;
  }
  return null;
}

function kirimXlsx(res, filename, rows, petunjuk = []) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Data');
  if (petunjuk.length) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(petunjuk), 'Petunjuk');
  }
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buf);
}

async function hitungResponden(penugasanId) {
  return (await one(`SELECT COUNT(DISTINCT kode_target) c FROM kunjungan WHERE penugasan_id = ?`, [penugasanId])).c;
}

async function syncStatusPenugasan(penugasanId) {
  const a = (await one('SELECT * FROM penugasan WHERE id = ?', [penugasanId]));
  if (!a || a.status !== 'aktif' || !a.target_responden) return a;
  if (await hitungResponden(a.id) >= a.target_responden) {
    (await run("UPDATE penugasan SET status = 'selesai' WHERE id = ?", [a.id]));
    return { ...a, status: 'selesai' };
  }
  return a;
}

async function syncSemuaStatusPenugasan() {
  const rows = (await all("SELECT id FROM penugasan WHERE status = 'aktif' AND target_responden > 0", []));
  for (const r of rows) await syncStatusPenugasan(r.id);
}

async function sweepAlerts() {
  const threshold = Number(await getSetting('ambang_tanpa_data_menit', '30'));
  const sessions = (await all("SELECT * FROM sesi_tugas WHERE status = 'berjalan'", []));
  for (const s of sessions) {
    const last = (await one('SELECT direkam_pada FROM log_lokasi WHERE sesi_id = ? ORDER BY direkam_pada DESC LIMIT 1', [s.id]));
    const lastTime = last ? new Date(last.direkam_pada).getTime() : new Date(s.waktu_mulai).getTime();
    if (Date.now() - lastTime < threshold * 60000) continue;
    const open = (await one("SELECT id FROM peringatan WHERE sesi_id = ? AND jenis = 'tanpa_data' AND status <> 'selesai'", [s.id]));
    if (open) continue;
    (await run(`INSERT INTO peringatan (id,pengguna_id,sesi_id,jenis,keterangan,waktu,status) VALUES (?,?,?,?,?,?,?)`, [randomUUID(), s.pengguna_id, s.id, 'tanpa_data', `Tidak ada titik lokasi masuk lebih dari ${threshold} menit saat sesi berjalan.`, new Date().toISOString(), 'baru']));
  }
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sesi berakhir. Silakan login kembali.' });
  next();
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Sesi berakhir. Silakan login kembali.' });
    if (!roles.includes(req.user.peran)) return res.status(403).json({ error: 'Anda tidak memiliki akses untuk tindakan ini.' });
    next();
  };
}

app.use(async (req, res, next) => {
  const token = parseCookies(req.headers.cookie).ts_token;
  if (token) {
    const row = (await one(`SELECT p.*, s.token, s.kedaluwarsa FROM sesi_login s JOIN pengguna p ON p.id = s.pengguna_id
       WHERE s.token = ? AND s.kedaluwarsa > ?`, [token, new Date().toISOString()]));
    if (row && row.aktif) req.user = row;
  }
  next();
});

/* ---------- FOTO (Supabase Storage / disk lokal) ---------- */
async function simpanFoto(id, ext, buffer) {
  if (pakaiStorage) {
    const path = `kunjungan/${id}.${ext}`;
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/${path}`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        'Content-Type': ext === 'jpg' ? 'image/jpeg' : `image/${ext}`,
        'x-upsert': 'true',
      },
      body: buffer,
    });
    if (!res.ok) throw new Error(`Storage ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return `/api/photos/${path}`;
  }
  const file = `${id}.${ext}`;
  writeFileSync(join(uploadDir, file), buffer);
  return `/uploads/${file}`;
}

// Foto disajikan lewat API agar bucket Supabase tetap privat.
app.get(/^\/api\/photos\/(.+)$/, requireAuth, async (req, res) => {
  const path = req.params[0];
  if (!pakaiStorage) return res.status(404).json({ error: 'Foto tidak tersedia.' });
  if (path.includes('..') || !/^[\w.\-\/]+$/.test(path)) {
    return res.status(400).json({ error: 'Nama berkas tidak valid.' });
  }
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/${path}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!r.ok) return res.status(404).json({ error: 'Foto tidak ditemukan.' });
  res.setHeader('Content-Type', r.headers.get('content-type') || 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.send(Buffer.from(await r.arrayBuffer()));
});

/* ---------- AUTH ---------- */
app.get('/api/health', (req, res) => res.json({ ok: true, waktu: new Date().toISOString() }));

const loginAttempts = new Map();
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body || {};
  const key = String(email || '').toLowerCase().trim();
  const attempt = loginAttempts.get(key);
  if (attempt && attempt.count >= 8 && attempt.until > Date.now()) {
    return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 10 menit.' });
  }
  const user = (await one('SELECT * FROM pengguna WHERE lower(email) = ?', [key]));
  if (!user || !verifyPassword(password, user.password_hash)) {
    const next = { count: (attempt?.count || 0) + 1, until: Date.now() + 10 * 60000 };
    loginAttempts.set(key, next);
    return res.status(401).json({ error: 'Email atau kata sandi salah.' });
  }
  if (!user.aktif) return res.status(403).json({ error: 'Akun dinonaktifkan. Hubungi Admin Sistem.' });
  loginAttempts.delete(key);
  const token = newToken();
  const now = new Date();
  const exp = new Date(now.getTime() + 7 * 86400000);
  (await run('INSERT INTO sesi_login (token,pengguna_id,dibuat_pada,kedaluwarsa) VALUES (?,?,?,?)', [token, user.id, now.toISOString(), exp.toISOString()]));
  res.setHeader('Set-Cookie', `ts_token=${token}; HttpOnly; Path=/; ${cookieFlags}; Max-Age=604800`);
  audit(user.id, 'login', 'auth', { email: user.email }, req.ip);
  res.json({ user: publicUser(user) });
});

app.post('/api/logout', requireAuth, async (req, res) => {
  const token = parseCookies(req.headers.cookie).ts_token;
  (await run('DELETE FROM sesi_login WHERE token = ?', [token]));
  res.setHeader('Set-Cookie', `ts_token=; HttpOnly; Path=/; ${cookieFlags}; Max-Age=0`);
  audit(req.user.id, 'logout', 'auth', null, req.ip);
  res.json({ ok: true });
});

app.get('/api/me', requireAuth, async (req, res) => {
  const u = (await one('SELECT * FROM pengguna WHERE id = ?', [req.user.id]));
  const tim = u.tim_id ? (await one('SELECT * FROM tim WHERE id = ?', [u.tim_id])) : null;
  const pml = u.peran === 'pcl'
    ? (await one(`SELECT pm.nama, pm.no_hp, pm.email FROM penugasan a
         JOIN pengguna pm ON pm.id = a.pml_id
         WHERE a.pengguna_id = ? AND a.pml_id IS NOT NULL
         ORDER BY a.tanggal_mulai DESC LIMIT 1`, [u.id]))
    : null;
  const sesi = await activeSession(u.id);
  const today = (await one("SELECT COUNT(*) c FROM kunjungan WHERE pengguna_id = ? AND ((waktu_checkin)::timestamptz AT TIME ZONE 'Asia/Jakarta')::date = (now() AT TIME ZONE 'Asia/Jakarta')::date", [u.id])).c;
  res.json({
    user: { ...publicUser(u), tim_nama: tim?.nama_tim || null },
    tim: tim || null,
    pml: pml || null,
    persetujuan: await consentFor(u.id) || null,
    sesi_aktif: sesi || null,
    kunjungan_hari_ini: today,
  });
});

app.post('/api/consent', requireAuth, async (req, res) => {
  const versi = req.body?.versi || await getSetting('versi_pernyataan', '1.0');
  const now = new Date().toISOString();
  (await run(`INSERT INTO persetujuan_lokasi (id,pengguna_id,versi_pernyataan,disetujui_pada,berlaku_sampai,berkas_bukti)
     VALUES (?,?,?,?,?,?)`, [randomUUID(), req.user.id, versi, now, '2027-12-31', null]));
  audit(req.user.id, 'setujui_persetujuan_lokasi', `pengguna/${req.user.id}`, { versi }, req.ip);
  res.json({ ok: true, persetujuan: await consentFor(req.user.id) });
});

app.post('/api/password', requireAuth, async (req, res) => {
  const { lama, baru } = req.body || {};
  if (!baru || String(baru).length < 8) return res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
  const u = (await one('SELECT * FROM pengguna WHERE id = ?', [req.user.id]));
  if (!verifyPassword(lama || '', u.password_hash)) return res.status(400).json({ error: 'Kata sandi lama tidak sesuai.' });
  (await run('UPDATE pengguna SET password_hash = ? WHERE id = ?', [hashPassword(baru), req.user.id]));
  audit(req.user.id, 'ubah_kata_sandi', `pengguna/${req.user.id}`, null, req.ip);
  res.json({ ok: true });
});

/* ---------- DASHBOARD ---------- */
app.get('/api/dashboard', requireAuth, async (req, res) => {
  await sweepAlerts();
  const scope = await scopedIds(req.user);
  const petugasScope = await scopedIds(req.user, 'p.id');
  const petugas = (await all(`SELECT p.id,p.nama,p.tipe FROM pengguna p
     WHERE p.peran = 'pcl' AND p.aktif = 1 AND ${petugasScope.sql} ORDER BY p.nama`, [...petugasScope.params]));

  const activeScope = await scopedIds(req.user, 's.pengguna_id');
  const activeRows = (await all(`SELECT s.pengguna_id, MAX(l.diterima_pada) terakhir FROM sesi_tugas s
     LEFT JOIN log_lokasi l ON l.sesi_id = s.id
     WHERE s.status = 'berjalan' AND ${activeScope.sql} GROUP BY s.pengguna_id`, [...activeScope.params]));
  const activeIds = new Set(activeRows.map((r) => r.pengguna_id));

  const visitsToday = (await one(`SELECT COUNT(*) c FROM kunjungan WHERE ((waktu_checkin)::timestamptz AT TIME ZONE 'Asia/Jakarta')::date = (now() AT TIME ZONE 'Asia/Jakarta')::date AND ${scope.sql}`, [...scope.params])).c;

  const alertsBaru = (await one(`SELECT COUNT(*) c FROM peringatan WHERE status = 'baru' AND ${scope.sql}`, [...scope.params])).c;

  const week = [];
  for (let i = 6; i >= 0; i--) {
    const row = (await one(`SELECT COUNT(*) c FROM kunjungan WHERE ((waktu_checkin)::timestamptz AT TIME ZONE 'Asia/Jakarta')::date = ((now() AT TIME ZONE 'Asia/Jakarta') + make_interval(days => ?::int))::date AND ${scope.sql}`, [-i, ...scope.params]));
    const act = (await one(`SELECT COUNT(DISTINCT pengguna_id) c FROM sesi_tugas WHERE ((waktu_mulai)::timestamptz AT TIME ZONE 'Asia/Jakarta')::date = ((now() AT TIME ZONE 'Asia/Jakarta') + make_interval(days => ?::int))::date AND ${scope.sql}`, [-i, ...scope.params]));
    week.push({ offset: i, kunjungan: row.c, petugas: act.c });
  }

  // Progres per PCL: untuk PML hanya PCL yang menjadi tanggung jawabnya.
  const progress = (await Promise.all(petugas.map(async (p) => ({
    ...p,
    kunjungan: (await one("SELECT COUNT(*) c FROM kunjungan WHERE pengguna_id=? AND ((waktu_checkin)::timestamptz AT TIME ZONE 'Asia/Jakarta')::date=(now() AT TIME ZONE 'Asia/Jakarta')::date", [p.id])).c,
    aktif: activeIds.has(p.id),
    target: 8,
  })))).sort((a, b) => b.kunjungan - a.kunjungan);

  const recentAlerts = (await all(`SELECT a.*, p.nama FROM peringatan a JOIN pengguna p ON p.id = a.pengguna_id
     WHERE ${scope.sql} ORDER BY a.waktu DESC LIMIT 5`, [...scope.params]));

  const topOfficers = progress.slice(0, 5);

  res.json({
    ringkasan: {
      petugas_aktif: activeIds.size,
      total_petugas: petugas.length,
      kunjungan_hari_ini: visitsToday,
      peringatan_baru: alertsBaru,
      target_hari_ini: petugas.length * 8,
    },
    mingguan: week,
    petugas_progres: progress,
    peringatan_terbaru: recentAlerts,
    petugas_teratas: topOfficers,
  });
});

/* ---------- OFFICERS / MAP ---------- */
app.get('/api/officers', requireAuth, async (req, res) => {
  await sweepAlerts();
  const scope = await scopedIds(req.user, 'p.id');
  const { tim, kecamatan, q } = req.query;
  let sql = `
    SELECT p.id,p.nama,p.tipe,p.tim_id,p.no_hp,t.nama_tim,
      s.id sesi_id, s.waktu_mulai, s.status sesi_status,
      l.lat,l.lng,l.baterai_persen,l.akurasi_meter,l.di_dalam_wilayah,l.mock_location,l.direkam_pada,
      w.nama wilayah_nama,w.kecamatan wilayah_kecamatan,w.id wilayah_id,w.pusat_lat,w.pusat_lng,w.geometri,
      (SELECT COUNT(*) FROM kunjungan k WHERE k.pengguna_id=p.id AND ((k.waktu_checkin)::timestamptz AT TIME ZONE 'Asia/Jakarta')::date=(now() AT TIME ZONE 'Asia/Jakarta')::date) kunjungan_hari_ini
    FROM pengguna p
    LEFT JOIN tim t ON t.id=p.tim_id
    LEFT JOIN sesi_tugas s ON s.pengguna_id=p.id AND s.status='berjalan'
    LEFT JOIN penugasan a ON a.id = COALESCE(s.penugasan_id, (
      SELECT id FROM penugasan WHERE pengguna_id=p.id AND status='aktif' ORDER BY tanggal_mulai DESC LIMIT 1
    ))
    LEFT JOIN wilayah w ON w.id=a.wilayah_id
    LEFT JOIN log_lokasi l ON l.id=(SELECT id FROM log_lokasi WHERE pengguna_id=p.id ORDER BY direkam_pada DESC LIMIT 1)
    WHERE p.peran='pcl' AND p.aktif=1 AND ${scope.sql}`;
  const params = [...scope.params];
  if (tim) { sql += ' AND p.tim_id = ?'; params.push(tim); }
  if (kecamatan) { sql += ' AND w.kecamatan = ?'; params.push(kecamatan); }
  if (q) { sql += ' AND (p.nama ILIKE ? OR p.nip_atau_id_mitra ILIKE ?)'; params.push(`%${q}%`, `%${q}%`); }
  sql += ' ORDER BY (s.status IS NULL), p.nama';
  const rows = (await all(sql, [...params])).map((r) => ({
    ...r,
    online: r.sesi_status === 'berjalan',
    di_dalam_wilayah: r.di_dalam_wilayah === null ? null : !!r.di_dalam_wilayah,
    mock_location: !!r.mock_location,
    geometri: r.geometri ? JSON.parse(r.geometri) : null,
    menit_sejak_titik: r.direkam_pada
      ? Math.max(0, Math.round((Date.now() - new Date(r.direkam_pada).getTime()) / 60000))
      : null,
  }));
  res.json({ petugas: rows });
});

app.get('/api/officers/:id/route', requireAuth, async (req, res) => {
  if (!await canSeeUser(req.user, req.params.id)) return res.status(403).json({ error: 'Tidak ada akses ke petugas ini.' });
  const tanggalTersedia = (await all(`SELECT DISTINCT (((waktu_mulai)::timestamptz AT TIME ZONE 'Asia/Jakarta')::date)::text AS tanggal FROM sesi_tugas
     WHERE pengguna_id = ? ORDER BY tanggal DESC LIMIT 90`, [req.params.id])).map((r) => r.tanggal);
  // Tanpa parameter tanggal, tampilkan tanggal terakhir yang benar-benar punya sesi.
  const date = req.query.date || tanggalTersedia[0] || new Date().toISOString().slice(0, 10);
  const sessions = (await all(`SELECT * FROM sesi_tugas WHERE pengguna_id = ? AND ((waktu_mulai)::timestamptz AT TIME ZONE 'Asia/Jakarta')::date = ? ORDER BY waktu_mulai`, [req.params.id, date]));
  const ids = sessions.map((s) => s.id);
  let logs = [];
  let visits = [];
  if (ids.length) {
    logs = (await all(`SELECT * FROM log_lokasi WHERE sesi_id IN (${ids.map(() => '?').join(',')}) ORDER BY direkam_pada`, [...ids]));
    visits = (await all(`SELECT k.*, w.nama wilayah FROM kunjungan k JOIN penugasan a ON a.id=k.penugasan_id
       JOIN wilayah w ON w.id=a.wilayah_id
       WHERE k.sesi_id IN (${ids.map(() => '?').join(',')}) ORDER BY k.waktu_checkin`, [...ids]));
  }
  let dist = 0;
  for (let i = 1; i < logs.length; i++) dist += haversine(logs[i - 1].lat, logs[i - 1].lng, logs[i].lat, logs[i].lng);
  // Untuk sesi yang masih "berjalan", durasi dihitung sampai titik lokasi terakhir
  // agar sesi lama yang tidak ditutup tidak menghasilkan durasi berhari-hari.
  const logTerakhir = {};
  for (const l of logs) {
    const t = new Date(l.direkam_pada).getTime();
    if (!logTerakhir[l.sesi_id] || t > logTerakhir[l.sesi_id]) logTerakhir[l.sesi_id] = t;
  }
  const assignmentSql = `SELECT a.*, w.nama wilayah, w.kecamatan, w.geometri, w.pusat_lat, w.pusat_lng, sv.nama survei
     FROM penugasan a JOIN wilayah w ON w.id=a.wilayah_id JOIN survei sv ON sv.id=a.survei_id`;
  const assignment = sessions.length
    ? (await one(`${assignmentSql} WHERE a.id = ?`, [sessions[0].penugasan_id]))
    : (await one(`${assignmentSql} WHERE a.pengguna_id=? AND a.status='aktif' ORDER BY a.tanggal_mulai DESC LIMIT 1`, [req.params.id]));
  const person = (await one('SELECT id,nama,tipe,tim_id FROM pengguna WHERE id = ?', [req.params.id]));
  res.json({
    petugas: person,
    tanggal: date,
    tanggal_tersedia: tanggalTersedia,
    sesi: sessions,
    log: logs,
    kunjungan: visits,
    ringkasan: {
      jarak_km: Number((dist / 1000).toFixed(2)),
      titik: logs.length,
      kunjungan: visits.length,
      durasi_menit: sessions.reduce((acc, s) => {
        const end = s.waktu_selesai
          ? new Date(s.waktu_selesai)
          : new Date(logTerakhir[s.id] || Date.now());
        return acc + Math.max(0, Math.round((end - new Date(s.waktu_mulai)) / 60000));
      }, 0),
    },
    penugasan: assignment ? { ...assignment, geometri: assignment.geometri ? JSON.parse(assignment.geometri) : null } : null,
  });
});

/* ---------- VISITS ---------- */
app.get('/api/visits', requireAuth, async (req, res) => {
  const scope = await scopedIds(req.user, 'k.pengguna_id');
  const { from, to, status, tim, q } = req.query;
  let sql = `
    SELECT k.*, p.nama petugas, p.tipe, t.nama_tim, w.nama wilayah, w.kecamatan,
      sv.nama survei, sv.kode,
      (SELECT COUNT(*) FROM foto_kunjungan f WHERE f.kunjungan_id=k.id) jumlah_foto,
      (SELECT path_berkas FROM foto_kunjungan f WHERE f.kunjungan_id=k.id LIMIT 1) foto
    FROM kunjungan k
    JOIN pengguna p ON p.id=k.pengguna_id
    LEFT JOIN tim t ON t.id=p.tim_id
    JOIN penugasan a ON a.id=k.penugasan_id
    JOIN wilayah w ON w.id=a.wilayah_id
    JOIN survei sv ON sv.id=a.survei_id
    WHERE ${scope.sql}`;
  const params = [...scope.params];
  if (from) { sql += " AND ((k.waktu_checkin)::timestamptz AT TIME ZONE 'Asia/Jakarta')::date >= ?"; params.push(from); }
  if (to) { sql += " AND ((k.waktu_checkin)::timestamptz AT TIME ZONE 'Asia/Jakarta')::date <= ?"; params.push(to); }
  if (status) { sql += ' AND k.status_kunjungan = ?'; params.push(status); }
  if (tim) { sql += ' AND p.tim_id = ?'; params.push(tim); }
  if (q) { sql += ' AND (k.nama_target ILIKE ? OR k.kode_target ILIKE ? OR p.nama ILIKE ?)'; params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  sql += ' ORDER BY k.waktu_checkin DESC LIMIT 300';
  res.json({ kunjungan: (await all(sql, [...params])) });
});

app.post('/api/visits', requireAuth, async (req, res) => {
  if (req.user.peran !== 'pcl') return res.status(403).json({ error: 'Hanya PCL yang dapat mencatat kunjungan.' });
  const sesi = await activeSession(req.user.id);
  if (!sesi) return res.status(400).json({ error: 'Mulai tugas terlebih dahulu sebelum mencatat kunjungan.' });
  const b = req.body || {};
  if (!b.kode_target || !b.status_kunjungan) return res.status(400).json({ error: 'Kode target dan status kunjungan wajib diisi.' });
  if (!['berhasil', 'tidak_ditemui', 'menolak'].includes(b.status_kunjungan)) {
    return res.status(400).json({ error: 'Status kunjungan tidak valid.' });
  }
  const assignment = (await one('SELECT * FROM penugasan WHERE id = ? AND pengguna_id = ?', [sesi.penugasan_id, req.user.id]));
  if (!assignment) return res.status(400).json({ error: 'Penugasan untuk sesi ini tidak ditemukan.' });
  const wilayah = (await one('SELECT * FROM wilayah WHERE id = ?', [assignment.wilayah_id]));
  const lat = b.lat != null ? Number(b.lat) : null;
  const lng = b.lng != null ? Number(b.lng) : null;
  const inside = lat != null && lng != null && wilayah
    ? pointInPolygon(lat, lng, JSON.parse(wilayah.geometri))
    : true;
  const id = randomUUID();
  const now = new Date().toISOString();
  (await run(`INSERT INTO kunjungan (id,sesi_id,pengguna_id,penugasan_id,kode_target,nama_target,lat,lng,status_kunjungan,catatan,waktu_checkin)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [id, sesi.id, req.user.id, assignment.id, String(b.kode_target).slice(0, 60), b.nama_target || null, lat, lng, b.status_kunjungan, b.catatan || null, now]));

  if (b.foto && String(b.foto).startsWith('data:image/')) {
    try {
      const m = String(b.foto).match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/);
      if (m) {
        const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
        const pathFoto = await simpanFoto(id, ext, Buffer.from(m[2], 'base64'));
        (await run('INSERT INTO foto_kunjungan (id,kunjungan_id,path_berkas,lat,lng,diambil_pada) VALUES (?,?,?,?,?,?)', [randomUUID(), id, pathFoto, lat, lng, now]));
      }
    } catch (e) { console.error('Gagal menyimpan foto:', e.message); }
  }

  if (!inside) {
    (await run(`INSERT INTO peringatan (id,pengguna_id,sesi_id,jenis,keterangan,waktu,status) VALUES (?,?,?,?,?,?,?)`, [randomUUID(), req.user.id, sesi.id, 'luar_wilayah', `Check-in kunjungan "${b.nama_target || b.kode_target}" berada di luar wilayah penugasan.`, now, 'baru']));
  }
  await recomputeRekap(req.user.id);
  await syncStatusPenugasan(assignment.id);
  audit(req.user.id, 'catat_kunjungan', `kunjungan/${id}`, { target: b.nama_target, status: b.status_kunjungan }, req.ip);
  res.json({ ok: true, id, di_dalam_wilayah: inside });
});

app.post('/api/visits/:id/verify', requireRole('admin', 'pml'), async (req, res) => {
  const v = (await one('SELECT * FROM kunjungan WHERE id = ?', [req.params.id]));
  if (!v) return res.status(404).json({ error: 'Kunjungan tidak ditemukan.' });
  if (!await canSeeUser(req.user, v.pengguna_id)) return res.status(403).json({ error: 'Kunjungan di luar cakupan tim Anda.' });
  (await run('UPDATE kunjungan SET diverifikasi_oleh = ?, diverifikasi_pada = ? WHERE id = ?', [req.user.id, new Date().toISOString(), v.id]));
  audit(req.user.id, 'verifikasi_kunjungan', `kunjungan/${v.id}`, { status: v.status_kunjungan }, req.ip);
  res.json({ ok: true });
});

/* ---------- ALERTS ---------- */
app.get('/api/alerts', requireAuth, async (req, res) => {
  await sweepAlerts();
  const scope = await scopedIds(req.user);
  let sql = `SELECT a.*, p.nama petugas, t.nama_tim, h.nama ditangani_nama
    FROM peringatan a JOIN pengguna p ON p.id=a.pengguna_id
    LEFT JOIN tim t ON t.id=p.tim_id LEFT JOIN pengguna h ON h.id=a.ditangani_oleh
    WHERE ${scope.sql}`;
  const params = [...scope.params];
  if (req.query.status) { sql += ' AND a.status = ?'; params.push(req.query.status); }
  if (req.query.jenis) { sql += ' AND a.jenis = ?'; params.push(req.query.jenis); }
  sql += ' ORDER BY a.waktu DESC LIMIT 200';
  res.json({ peringatan: (await all(sql, [...params])) });
});

app.patch('/api/alerts/:id', requireRole('admin', 'pml'), async (req, res) => {
  const a = (await one('SELECT * FROM peringatan WHERE id = ?', [req.params.id]));
  if (!a) return res.status(404).json({ error: 'Peringatan tidak ditemukan.' });
  if (!await canSeeUser(req.user, a.pengguna_id)) return res.status(403).json({ error: 'Peringatan di luar cakupan tim Anda.' });
  const status = req.body?.status;
  if (!['baru', 'ditindaklanjuti', 'selesai'].includes(status)) return res.status(400).json({ error: 'Status tidak valid.' });
  (await run('UPDATE peringatan SET status=?, ditangani_oleh=?, catatan_tindak_lanjut=? WHERE id=?', [status, req.user.id, req.body?.catatan || a.catatan_tindak_lanjut, a.id]));
  audit(req.user.id, 'tindak_lanjut_peringatan', `peringatan/${a.id}`, { status, catatan: req.body?.catatan }, req.ip);
  res.json({ ok: true });
});

/* ---------- ASSIGNMENTS ---------- */
app.get('/api/assignments', requireAuth, async (req, res) => {
  await syncSemuaStatusPenugasan();
  const scope = await scopedIds(req.user, 'a.pengguna_id');
  let sql = `SELECT a.*, p.nama petugas, p.tipe, w.nama wilayah, w.desa, w.kecamatan, w.kode_wilayah,
      sv.nama survei, sv.kode, pm.nama pml,
      (SELECT COUNT(DISTINCT kode_target) FROM kunjungan k
       WHERE k.penugasan_id = a.id) responden_selesai
    FROM penugasan a JOIN pengguna p ON p.id=a.pengguna_id
    LEFT JOIN pengguna pm ON pm.id=a.pml_id
    JOIN wilayah w ON w.id=a.wilayah_id JOIN survei sv ON sv.id=a.survei_id
    WHERE ${scope.sql}`;
  const params = [...scope.params];
  if (req.query.status) { sql += ' AND a.status = ?'; params.push(req.query.status); }
  if (req.query.survei_id) { sql += ' AND a.survei_id = ?'; params.push(req.query.survei_id); }
  sql += " ORDER BY CASE WHEN a.status='aktif' THEN 0 ELSE 1 END, a.tanggal_mulai DESC";
  res.json({ penugasan: (await all(sql, [...params])) });
});

app.post('/api/assignments', requireRole('admin'), async (req, res) => {
  const { survei_id, pengguna_id, wilayah_id, pml_id } = req.body || {};
  if (!survei_id || !pengguna_id || !wilayah_id || !pml_id) {
    return res.status(400).json({ error: 'Survei, PCL, PML, dan wilayah wajib diisi.' });
  }
  const survei = (await one('SELECT * FROM survei WHERE id = ?', [survei_id]));
  if (!survei) return res.status(400).json({ error: 'Survei tidak ditemukan.' });
  const pcl = (await one("SELECT id FROM pengguna WHERE id=? AND peran='pcl' AND aktif=1", [pengguna_id]));
  if (!pcl) return res.status(400).json({ error: 'Penugasan hanya dapat diberikan kepada PCL aktif.' });
  const pml = (await one("SELECT id FROM pengguna WHERE id=? AND peran='pml' AND aktif=1", [pml_id]));
  if (!pml) return res.status(400).json({ error: 'PML penanggung jawab tidak valid.' });
  const wilayah = (await one('SELECT wilayah_id FROM wilayah_survei WHERE wilayah_id=? AND survei_id=?', [wilayah_id, survei_id]));
  if (!wilayah) return res.status(400).json({ error: 'Wilayah kerja harus berasal dari survei yang dipilih.' });
  const target = Math.max(0, Number(req.body?.target_responden) || 0);
  const id = randomUUID();
  // Periode penugasan selalu mengikuti periode survei yang dipilih.
  (await run(`INSERT INTO penugasan (id,survei_id,pengguna_id,wilayah_id,pml_id,target_responden,tanggal_mulai,tanggal_selesai,status,dibuat_pada)
     VALUES (?,?,?,?,?,?,?,?,?,?)`, [id, survei_id, pengguna_id, wilayah_id, pml_id, target, survei.tanggal_mulai, survei.tanggal_selesai, 'aktif', new Date().toISOString()]));
  audit(req.user.id, 'buat_penugasan', `penugasan/${id}`, { pengguna_id, pml_id, wilayah_id, survei_id, target }, req.ip);
  res.json({ ok: true, id });
});

app.get('/api/assignments/template', requireRole('admin'), async (req, res) => {
  kirimXlsx(res, 'template-import-penugasan.xlsx', [
    {
      Survei: 'Nama atau kode survei', PCL: 'email PCL', PML: 'email PML',
      'Kode Wilayah': 'kode SLS', Kecamatan: '', 'Desa/Kelurahan': '',
      'Target Responden': 10,
    },
  ], [
    ['Petunjuk import penugasan'],
    ['1. Isi satu baris per penugasan PCL. Satu PCL boleh muncul di banyak baris.'],
    ['2. Survei diisi nama atau kode survei yang sudah ada.'],
    ['3. PCL dan PML diisi email akun (boleh juga NIP/ID mitra atau nama lengkap).'],
    ['4. Kode Wilayah adalah kode SLS. Bila kosong, isi Kecamatan dan Desa/Kelurahan.'],
    ['5. Periode penugasan otomatis mengikuti tanggal mulai dan selesai survei yang dipilih.'],
    ['6. Target Responden dipakai untuk menutup penugasan otomatis setelah semua responden berhasil didata.'],
    ['7. Baris contoh di atas silakan diganti; baris kosong diabaikan.'],
  ]);
});

app.post('/api/assignments/import', requireRole('admin'), async (req, res) => {
  let rows;
  try { rows = bacaSheetExcel(req.body?.file); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  if (!rows.length) return res.status(400).json({ error: 'Tidak ada baris data pada berkas Excel.' });

  const hasil = [];
  let berhasil = 0; let dilewati = 0; let gagal = 0;
  for (const [i, row] of rows.entries()) {
    const baris = i + 2;
    const surveiVal = pickCell(row, ['survei', 'survey', 'nama survei', 'kode survei']);
    const pclVal = pickCell(row, ['pcl', 'petugas', 'nama pcl', 'email pcl']);
    const pmlVal = pickCell(row, ['pml', 'nama pml', 'email pml', 'pengawas']);
    const kode = pickCell(row, ['kode wilayah', 'kode sls', 'kode wilayah sls', 'kode']);
    const kecamatan = pickCell(row, ['kecamatan']);
    const desa = pickCell(row, ['desa', 'kelurahan', 'desa kelurahan']);
    const target = Math.max(0, Number(pickCell(row, ['target responden', 'target', 'jumlah responden', 'responden'])) || 0);

    if (!surveiVal && !pclVal && !kode && !kecamatan && !desa) continue; // baris kosong

    const survei = await cariSurvei(surveiVal);
    if (!survei) { gagal++; hasil.push({ baris, status: 'gagal', pesan: `Survei "${surveiVal}" tidak ditemukan.` }); return; continue; }
    const pcl = await cariPengguna(pclVal, 'pcl');
    if (!pcl) { gagal++; hasil.push({ baris, status: 'gagal', pesan: `PCL "${pclVal}" tidak ditemukan.` }); return; continue; }
    const pml = await cariPengguna(pmlVal, 'pml');
    if (!pml) { gagal++; hasil.push({ baris, status: 'gagal', pesan: `PML "${pmlVal}" tidak ditemukan.` }); return; continue; }
    const wilayah = await cariWilayahSurvei(survei.id, kode, kecamatan, desa);
    if (!wilayah) { gagal++; hasil.push({ baris, status: 'gagal', pesan: 'Wilayah SLS tidak ditemukan pada survei ini.' }); return; continue; }

    const duplikat = (await one(`SELECT id FROM penugasan WHERE survei_id=? AND pengguna_id=? AND wilayah_id=? AND status='aktif' LIMIT 1`, [survei.id, pcl.id, wilayah.id]));
    if (duplikat) { dilewati++; hasil.push({ baris, status: 'dilewati', pesan: 'Penugasan aktif untuk PCL dan wilayah ini sudah ada.' }); return; continue; }

    const id = randomUUID();
    (await run(`INSERT INTO penugasan (id,survei_id,pengguna_id,wilayah_id,pml_id,target_responden,tanggal_mulai,tanggal_selesai,status,dibuat_pada)
       VALUES (?,?,?,?,?,?,?,?,?,?)`, [id, survei.id, pcl.id, wilayah.id, pml.id, target, survei.tanggal_mulai, survei.tanggal_selesai, 'aktif', new Date().toISOString()]));
    audit(req.user.id, 'impor_penugasan', `penugasan/${id}`, { pengguna_id: pcl.id, wilayah_id: wilayah.id, survei_id: survei.id }, req.ip);
    berhasil++;
    hasil.push({ baris, status: 'berhasil', pesan: `${pcl.nama} · ${wilayah.desa || wilayah.nama} · ${survei.nama}` });
  }

  await syncSemuaStatusPenugasan();
  res.json({ total: rows.length, berhasil, dilewati, gagal, hasil });
});

/* ---------- SURVEYS & REGIONS ---------- */
async function nextSurveyCode() {
  const year = new Date().getFullYear();
  let seq = (await one('SELECT COUNT(*) c FROM survei', [])).c + 1;
  let kode;
  do {
    kode = `SV${year}-${String(seq).padStart(2, '0')}`;
    seq++;
  } while ((await one('SELECT 1 x FROM survei WHERE kode = ?', [kode])));
  return kode;
}

app.get('/api/surveys', requireAuth, async (req, res) => {
  if (req.user.peran === 'pml') {
    return res.json({
      survei: (await all(`SELECT DISTINCT sv.* FROM survei sv JOIN penugasan a ON a.survei_id = sv.id
         WHERE a.pml_id = ? ORDER BY sv.tanggal_mulai DESC`, [req.user.id])),
    });
  }
  res.json({ survei: (await all('SELECT * FROM survei ORDER BY tanggal_mulai DESC', [])) });
});

app.post('/api/surveys', requireRole('admin'), async (req, res) => {
  const b = req.body || {};
  if (!b.nama || !b.tanggal_mulai || !b.tanggal_selesai) return res.status(400).json({ error: 'Nama dan periode survei wajib diisi.' });
  const id = randomUUID();
  (await run(`INSERT INTO survei (id,kode,nama,tanggal_mulai,tanggal_selesai,jam_tugas_mulai,jam_tugas_selesai,interval_lokasi_detik,masa_retensi_hari)
     VALUES (?,?,?,?,?,?,?,?,?)`, [id, await nextSurveyCode(), b.nama, b.tanggal_mulai, b.tanggal_selesai, '00:00', '23:59', Number(b.interval_lokasi_detik) || 300, Number(b.masa_retensi_hari) || 180]));
  audit(req.user.id, 'buat_survei', `survei/${id}`, { nama: b.nama }, req.ip);
  res.json({ ok: true, id });
});

app.put('/api/surveys/:id', requireRole('admin'), async (req, res) => {
  const s = (await one('SELECT * FROM survei WHERE id = ?', [req.params.id]));
  if (!s) return res.status(404).json({ error: 'Survei tidak ditemukan.' });
  const b = { ...s, ...req.body };
  (await run(`UPDATE survei SET nama=?,tanggal_mulai=?,tanggal_selesai=?,jam_tugas_mulai=?,jam_tugas_selesai=?,interval_lokasi_detik=?,masa_retensi_hari=? WHERE id=?`, [b.nama, b.tanggal_mulai, b.tanggal_selesai, '00:00', '23:59', Number(b.interval_lokasi_detik), Number(b.masa_retensi_hari), s.id]));
  audit(req.user.id, 'ubah_survei', `survei/${s.id}`, { nama: b.nama }, req.ip);
  res.json({ ok: true });
});

app.get('/api/wilayah-master', requireAuth, async (req, res) => {
  res.json({
    kecamatan: Object.entries(WILAYAH_MASTER).map(([nama, desa]) => ({
      nama, desa: desa.map((d) => ({ nama: d.nama, lat: d.lat, lng: d.lng })),
    })),
  });
});

app.get('/api/regions', requireAuth, async (req, res) => {
  const pmlOnly = req.user.peran === 'pml';
  const where = [];
  const params = [];
  if (req.query.survei_id) { where.push('ws.survei_id=?'); params.push(req.query.survei_id); }
  if (pmlOnly) {
    where.push('EXISTS (SELECT 1 FROM penugasan a WHERE a.wilayah_id=w.id AND a.pml_id=?)');
    params.push(req.user.id);
  }
  const petugasRows = (await all(`SELECT a.wilayah_id, a.survei_id, a.id penugasan_id, p.id, p.nama, p.tipe,
       EXISTS (SELECT 1 FROM sesi_tugas s WHERE s.penugasan_id = a.id AND s.status = 'berjalan') sedang_tugas
     FROM penugasan a JOIN pengguna p ON p.id = a.pengguna_id
     WHERE a.status = 'aktif' ${pmlOnly ? 'AND a.pml_id = ?' : ''}
     ORDER BY p.nama`, [...(pmlOnly ? [req.user.id] : [])]));
  const detailByRegion = new Map();
  for (const p of petugasRows) {
    const key = `${p.wilayah_id}|${p.survei_id}`;
    if (!detailByRegion.has(key)) detailByRegion.set(key, []);
    detailByRegion.get(key).push({ ...p, sedang_tugas: !!p.sedang_tugas });
  }
  const rows = (await all(`SELECT w.*, ws.survei_id, sv.kode survei_kode, sv.nama survei
     FROM wilayah w JOIN wilayah_survei ws ON ws.wilayah_id=w.id
     JOIN survei sv ON sv.id=ws.survei_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY sv.tanggal_mulai DESC, w.kecamatan, w.desa`, [...params])).map((r) => {
    const detail = detailByRegion.get(`${r.id}|${r.survei_id}`) || [];
    return { ...r, geometri: JSON.parse(r.geometri), petugas: detail.length, petugas_detail: detail };
  });
  res.json({ wilayah: rows });
});

app.post('/api/regions', requireRole('admin'), async (req, res) => {
  const b = req.body || {};
  if (!b.survei_id || !b.kode_wilayah || !b.kecamatan || !b.desa) {
    return res.status(400).json({ error: 'Survei, kode SLS, kecamatan, dan desa/kelurahan wajib diisi.' });
  }
  if (!(await one('SELECT id FROM survei WHERE id=?', [b.survei_id]))) return res.status(400).json({ error: 'Survei tidak ditemukan.' });
  const master = cariDesa(b.kecamatan, b.desa);
  const lat = b.pusat_lat != null && b.pusat_lat !== '' ? Number(b.pusat_lat) : master?.lat;
  const lng = b.pusat_lng != null && b.pusat_lng !== '' ? Number(b.pusat_lng) : master?.lng;
  if (lat == null || lng == null) return res.status(400).json({ error: 'Titik pusat wilayah wajib diisi.' });
  const geometri = b.geometri || circlePolygon(lat, lng, Number(b.radius_meter) || 800);
  const id = randomUUID();
  (await run(`INSERT INTO wilayah (id,kode_wilayah,nama,kecamatan,desa,geometri,pusat_lat,pusat_lng) VALUES (?,?,?,?,?,?,?,?)`, [id, b.kode_wilayah, b.desa, b.kecamatan, b.desa, JSON.stringify(geometri), lat, lng]));
  (await run('INSERT INTO wilayah_survei (wilayah_id,survei_id,dibuat_pada) VALUES (?,?,?)', [id, b.survei_id, new Date().toISOString()]));
  audit(req.user.id, 'buat_wilayah', `wilayah/${id}`, { kode: b.kode_wilayah, survei_id: b.survei_id, desa: b.desa }, req.ip);
  res.json({ ok: true, id });
});

app.get('/api/regions/template', requireRole('admin'), async (req, res) => {
  kirimXlsx(res, 'template-import-wilayah.xlsx', [
    {
      Survei: 'Nama atau kode survei', 'Kode Wilayah': 'kode SLS',
      Kecamatan: 'Tungkal Ilir', 'Desa/Kelurahan': 'Tungkal I',
      Lintang: '', Bujur: '', 'Radius Meter': 800,
    },
  ], [
    ['Petunjuk import wilayah SLS'],
    ['1. Isi satu baris per wilayah SLS.'],
    ['2. Survei diisi nama atau kode survei yang sudah ada.'],
    ['3. Kecamatan dan Desa/Kelurahan harus sesuai daftar master Tanjung Jabung Barat.'],
    ['4. Lintang/Bujur boleh dikosongkan; sistem mengisi otomatis dari koordinat desa.'],
    ['5. Radius Meter opsional, bawaan 800 meter.'],
    ['6. Baris contoh di atas silakan diganti; baris kosong diabaikan.'],
  ]);
});

app.post('/api/regions/import', requireRole('admin'), async (req, res) => {
  let rows;
  try { rows = bacaSheetExcel(req.body?.file); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  if (!rows.length) return res.status(400).json({ error: 'Tidak ada baris data pada berkas Excel.' });

  const surveiTujuan = req.body?.survei_id
    ? (await one('SELECT * FROM survei WHERE id = ?', [req.body.survei_id]))
    : null;
  if (req.body?.survei_id && !surveiTujuan) return res.status(400).json({ error: 'Survei tujuan tidak ditemukan.' });

  const hasil = [];
  let berhasil = 0; let dilewati = 0; let gagal = 0;
  for (const [i, row] of rows.entries()) {
    const baris = i + 2;
    const surveiVal = pickCell(row, ['survei', 'survey', 'nama survei', 'kode survei']);
    const kode = String(pickCell(row, ['kode wilayah', 'kode sls', 'kode wilayah sls', 'kode']) ?? '').trim();
    const kecamatan = String(pickCell(row, ['kecamatan']) ?? '').trim();
    const desa = String(pickCell(row, ['desa', 'kelurahan', 'desa kelurahan']) ?? '').trim();
    const latCell = pickCell(row, ['lintang', 'latitude', 'lat']);
    const lngCell = pickCell(row, ['bujur', 'longitude', 'lng']);
    const radius = Number(pickCell(row, ['radius meter', 'radius', 'radius geofence'])) || 800;

    if (!surveiVal && !kode && !kecamatan && !desa) continue; // baris kosong

    const survei = surveiTujuan || await cariSurvei(surveiVal);
    if (!survei) { gagal++; hasil.push({ baris, status: 'gagal', pesan: `Survei "${surveiVal}" tidak ditemukan.` }); continue; }
    if (!kode || !kecamatan || !desa) {
      gagal++; hasil.push({ baris, status: 'gagal', pesan: 'Kode wilayah, kecamatan, dan desa/kelurahan wajib diisi.' }); continue;
    }
    const master = cariDesa(kecamatan, desa);
    const lat = latCell !== '' ? Number(latCell) : master?.lat;
    const lng = lngCell !== '' ? Number(lngCell) : master?.lng;
    if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) {
      gagal++; hasil.push({ baris, status: 'gagal', pesan: 'Koordinat pusat tidak ditemukan; isi Lintang dan Bujur.' }); continue;
    }
    const duplikat = (await one(`SELECT w.id FROM wilayah w JOIN wilayah_survei ws ON ws.wilayah_id = w.id
       WHERE ws.survei_id = ? AND (lower(w.kode_wilayah) = lower(?) OR (lower(w.kecamatan) = lower(?) AND lower(w.desa) = lower(?))) LIMIT 1`, [survei.id, kode, kecamatan, desa]));
    if (duplikat) {
      dilewati++; hasil.push({ baris, status: 'dilewati', pesan: 'Wilayah dengan kode atau desa yang sama sudah ada pada survei ini.' }); continue;
    }

    const id = randomUUID();
    (await run(`INSERT INTO wilayah (id,kode_wilayah,nama,kecamatan,desa,geometri,pusat_lat,pusat_lng) VALUES (?,?,?,?,?,?,?,?)`, [id, kode, desa, kecamatan, desa, JSON.stringify(circlePolygon(lat, lng, radius)), lat, lng]));
    (await run('INSERT INTO wilayah_survei (wilayah_id,survei_id,dibuat_pada) VALUES (?,?,?)', [id, survei.id, new Date().toISOString()]));
    audit(req.user.id, 'impor_wilayah', `wilayah/${id}`, { kode, survei_id: survei.id, desa }, req.ip);
    berhasil++;
    hasil.push({ baris, status: 'berhasil', pesan: `${desa} · ${kecamatan} · ${survei.nama}` });
  }

  res.json({ total: rows.length, berhasil, dilewati, gagal, hasil });
});

/* ---------- USERS ---------- */
app.get('/api/users', requireRole('admin'), async (req, res) => {
  const rows = (await all(`SELECT p.*, pr.versi_pernyataan, pr.disetujui_pada,
      (SELECT string_agg(DISTINCT pm.nama, ',') FROM penugasan a JOIN pengguna pm ON pm.id=a.pml_id
       WHERE a.pengguna_id=p.id AND a.status='aktif') pml_nama
     FROM pengguna p
     LEFT JOIN persetujuan_lokasi pr ON pr.id = (
       SELECT id FROM persetujuan_lokasi WHERE pengguna_id=p.id ORDER BY disetujui_pada DESC LIMIT 1
     ) ORDER BY p.peran, p.nama`, []));
  res.json({
    pengguna: rows.map(({ password_hash, ...u }) => ({
      ...u, aktif: !!u.aktif,
      persetujuan_ada: !!u.disetujui_pada,
    })),
  });
});

app.post('/api/users', requireRole('admin'), async (req, res) => {
  const b = req.body || {};
  if (!b.nama || !b.email || !b.peran || !b.tipe) return res.status(400).json({ error: 'Nama, email, peran, dan tipe wajib diisi.' });
  if (!['admin', 'pimpinan', 'pml', 'pcl'].includes(b.peran)) return res.status(400).json({ error: 'Peran tidak valid.' });
  if ((await one('SELECT id FROM pengguna WHERE lower(email)=lower(?)', [b.email]))) {
    return res.status(400).json({ error: 'Email sudah terdaftar.' });
  }
  const id = randomUUID();
  (await run(`INSERT INTO pengguna (id,nip_atau_id_mitra,nama,email,no_hp,tipe,peran,tim_id,aktif,password_hash,dibuat_pada)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [id, b.nip_atau_id_mitra || null, b.nama, b.email, b.no_hp || null, b.tipe, b.peran, b.tim_id || null, b.aktif === false ? 0 : 1, hashPassword(b.password || 'Bps2026!'), new Date().toISOString()]));
  audit(req.user.id, 'buat_akun', `pengguna/${id}`, { nama: b.nama, peran: b.peran }, req.ip);
  res.json({ ok: true, id });
});

app.put('/api/users/:id', requireRole('admin'), async (req, res) => {
  const u = (await one('SELECT * FROM pengguna WHERE id = ?', [req.params.id]));
  if (!u) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  const b = { ...u, ...req.body };
  if (!['admin', 'pimpinan', 'pml', 'pcl'].includes(b.peran)) return res.status(400).json({ error: 'Peran tidak valid.' });
  if (req.body?.email && (await one('SELECT id FROM pengguna WHERE lower(email)=lower(?) AND id<>?', [req.body.email, u.id]))) {
    return res.status(400).json({ error: 'Email sudah dipakai akun lain.' });
  }
  (await run(`UPDATE pengguna SET nip_atau_id_mitra=?,nama=?,email=?,no_hp=?,tipe=?,peran=?,tim_id=?,aktif=? WHERE id=?`, [b.nip_atau_id_mitra || null, b.nama, b.email, b.no_hp || null, b.tipe, b.peran, b.tim_id || null, b.aktif ? 1 : 0, u.id]));
  if (req.body?.password) {
    (await run('UPDATE pengguna SET password_hash=? WHERE id=?', [hashPassword(req.body.password), u.id]));
  }
  audit(req.user.id, 'ubah_akun', `pengguna/${u.id}`, { nama: b.nama, peran: b.peran }, req.ip);
  res.json({ ok: true });
});

/* ---------- SESSIONS ---------- */
app.get('/api/sessions/mine', requireAuth, async (req, res) => {
  const rows = (await all(`SELECT s.*, a.wilayah_id, w.nama wilayah, sv.nama survei,
      (SELECT COUNT(*) FROM kunjungan k WHERE k.sesi_id=s.id) kunjungan
     FROM sesi_tugas s JOIN penugasan a ON a.id=s.penugasan_id
     JOIN wilayah w ON w.id=a.wilayah_id JOIN survei sv ON sv.id=a.survei_id
     WHERE s.pengguna_id=? ORDER BY s.waktu_mulai DESC LIMIT 30`, [req.user.id]));
  res.json({ sesi: rows });
});

app.post('/api/sessions/start', requireAuth, async (req, res) => {
  if (req.user.peran !== 'pcl') return res.status(403).json({ error: 'Hanya PCL yang dapat memulai tugas.' });
  if (!await consentFor(req.user.id)) return res.status(403).json({ error: 'Persetujuan penggunaan data lokasi belum diberikan.' });
  if (await activeSession(req.user.id)) return res.status(400).json({ error: 'Masih ada sesi tugas yang berjalan.' });
  const penugasanId = req.body?.penugasan_id;
  const a = (await one('SELECT * FROM penugasan WHERE id = ? AND pengguna_id = ? AND status = ?', [penugasanId, req.user.id, 'aktif']));
  if (!a) return res.status(400).json({ error: 'Penugasan tidak ditemukan atau sudah tidak aktif.' });
  const today = new Date().toISOString().slice(0, 10);
  if (today < a.tanggal_mulai || today > a.tanggal_selesai) return res.status(400).json({ error: 'Penugasan di luar periode survei.' });
  const id = randomUUID();
  (await run(`INSERT INTO sesi_tugas (id,pengguna_id,penugasan_id,waktu_mulai,perangkat,versi_aplikasi,status)
     VALUES (?,?,?,?,?,?,?)`, [id, req.user.id, a.id, new Date().toISOString(), req.body?.perangkat || 'Perangkat tidak dikenal', req.body?.versi_aplikasi || '1.0.0', 'berjalan']));
  audit(req.user.id, 'mulai_tugas', `sesi_tugas/${id}`, { penugasan_id: a.id }, req.ip);
  res.json({
    ok: true,
    sesi: (await one(`SELECT s.*, sv.interval_lokasi_detik, sv.masa_retensi_hari
       FROM sesi_tugas s
       LEFT JOIN penugasan a ON a.id = s.penugasan_id
       LEFT JOIN survei sv ON sv.id = a.survei_id
       WHERE s.id = ?`, [id])),
  });
});

app.post('/api/sessions/stop', requireAuth, async (req, res) => {
  if (req.user.peran !== 'pcl') return res.status(403).json({ error: 'Hanya PCL yang dapat menyelesaikan tugas.' });
  const s = await activeSession(req.user.id);
  if (!s) return res.status(400).json({ error: 'Tidak ada sesi tugas yang berjalan.' });
  const now = new Date().toISOString();
  (await run("UPDATE sesi_tugas SET waktu_selesai=?, status='selesai' WHERE id=?", [now, s.id]));
  await recomputeRekap(req.user.id);
  audit(req.user.id, 'selesai_tugas', `sesi_tugas/${s.id}`, null, req.ip);
  res.json({ ok: true, waktu_selesai: now });
});

app.post('/api/sessions/:id/points', requireAuth, async (req, res) => {
  const s = (await one('SELECT * FROM sesi_tugas WHERE id = ?', [req.params.id]));
  if (!s) return res.status(404).json({ error: 'Sesi tidak ditemukan.' });
  if (s.pengguna_id !== req.user.id && req.user.peran !== 'admin') return res.status(403).json({ error: 'Sesi milik petugas lain.' });
  if (s.status !== 'berjalan') return res.status(400).json({ error: 'Sesi sudah selesai.' });
  const points = Array.isArray(req.body?.points) ? req.body.points : [];
  const assignment = (await one('SELECT * FROM penugasan WHERE id = ?', [s.penugasan_id]));
  const wilayah = assignment ? (await one('SELECT * FROM wilayah WHERE id=?', [assignment.wilayah_id])) : null;
  const survei = assignment ? (await one('SELECT interval_lokasi_detik FROM survei WHERE id=?', [assignment.survei_id])) : null;
  const geometry = wilayah ? JSON.parse(wilayah.geometri) : null;
  const lowBattery = Number(await getSetting('baterai_rendah_persen', '15'));
  let accepted = 0;
  let outside = 0;
  for (const p of points.slice(0, 200)) {
    if (p.lat == null || p.lng == null) continue;
    if (p.key && (await one('SELECT id FROM log_lokasi WHERE idempotency_key=?', [p.key]))) continue;
    const inside = pointInPolygon(Number(p.lat), Number(p.lng), geometry);
    const now = new Date().toISOString();
    (await run(`INSERT INTO log_lokasi (sesi_id,pengguna_id,lat,lng,akurasi_meter,baterai_persen,mock_location,di_dalam_wilayah,direkam_pada,diterima_pada,idempotency_key)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [s.id, s.pengguna_id, Number(p.lat), Number(p.lng), p.akurasi ?? null, p.baterai ?? null, p.mock ? 1 : 0, inside ? 1 : 0, p.direkam_pada || now, now, p.key || null]));
    accepted++;
    if (!inside) outside++;
    const recentAlert = async (jenis) => (await one(`SELECT id FROM peringatan WHERE sesi_id=? AND jenis=? AND (waktu)::timestamptz > now() - interval '30 minutes' LIMIT 1`, [s.id, jenis]));
    if (!inside && !(await recentAlert('luar_wilayah'))) {
      (await run(`INSERT INTO peringatan (id,pengguna_id,sesi_id,jenis,keterangan,waktu,status) VALUES (?,?,?,?,?,?,?)`, [randomUUID(), s.pengguna_id, s.id, 'luar_wilayah', 'Titik lokasi berada di luar batas wilayah penugasan.', now, 'baru']));
    }
    if (p.mock && !(await recentAlert('mock_location'))) {
      (await run(`INSERT INTO peringatan (id,pengguna_id,sesi_id,jenis,keterangan,waktu,status) VALUES (?,?,?,?,?,?,?)`, [randomUUID(), s.pengguna_id, s.id, 'mock_location', 'Terdeteksi lokasi palsu (mock location).', now, 'baru']));
    }
    if (p.baterai != null && Number(p.baterai) <= lowBattery && !(await recentAlert('baterai_rendah'))) {
      (await run(`INSERT INTO peringatan (id,pengguna_id,sesi_id,jenis,keterangan,waktu,status) VALUES (?,?,?,?,?,?,?)`, [randomUUID(), s.pengguna_id, s.id, 'baterai_rendah', `Baterai perangkat tersisa ${p.baterai}%.`, now, 'baru']));
    }
  }
  res.json({
    ok: true, diterima: accepted, di_luar_wilayah: outside,
    interval_detik: Number(survei?.interval_lokasi_detik || await getSetting('interval_lokasi_detik', '300')),
  });
});

/* ---------- REPORTS ---------- */
async function reportRows(user, month) {
  const scope = await scopedIds(user, 'r.pengguna_id');
  const rows = (await all(`SELECT r.*, p.nama petugas, p.tipe,
      (SELECT string_agg(DISTINCT pm.nama, ',') FROM penugasan a JOIN pengguna pm ON pm.id=a.pml_id
       WHERE a.pengguna_id=r.pengguna_id AND a.status='aktif') pml_nama,
      (SELECT w.kecamatan FROM penugasan a JOIN wilayah w ON w.id=a.wilayah_id
       WHERE a.pengguna_id=r.pengguna_id AND a.status='aktif' ORDER BY a.tanggal_mulai DESC LIMIT 1) kecamatan
     FROM rekap_harian r JOIN pengguna p ON p.id=r.pengguna_id
     WHERE substr(r.tanggal,1,7)=? AND ${scope.sql}
     ORDER BY r.tanggal DESC, p.nama`, [month, ...scope.params]));
  const perPetugas = {};
  for (const r of rows) {
    const k = r.pengguna_id;
    perPetugas[k] ||= { pengguna_id: k, nama: r.petugas, tipe: r.tipe, pml: r.pml_nama, hari: 0, kunjungan: 0, jarak: 0, durasi: 0 };
    perPetugas[k].hari++;
    perPetugas[k].kunjungan += r.jumlah_kunjungan || 0;
    perPetugas[k].jarak += r.jarak_tempuh_km || 0;
    perPetugas[k].durasi += r.durasi_aktif_menit || 0;
  }
  const ringkasan = {
    hari: new Set(rows.map((r) => r.tanggal)).size,
    kunjungan: rows.reduce((a, r) => a + (r.jumlah_kunjungan || 0), 0),
    jarak: Number(rows.reduce((a, r) => a + (r.jarak_tempuh_km || 0), 0).toFixed(1)),
    durasi: rows.reduce((a, r) => a + (r.durasi_aktif_menit || 0), 0),
    petugas: Object.keys(perPetugas).length,
  };
  return { rows, perPetugas: Object.values(perPetugas), ringkasan };
}

app.get('/api/reports', requireAuth, async (req, res) => {
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  res.json({ bulan: month, ...await reportRows(req.user, month) });
});

app.get('/api/reports/export', requireAuth, async (req, res) => {
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  const { rows } = await reportRows(req.user, month);
  const head = 'Tanggal,Petugas,Tipe,PML,Kecamatan,Jam Mulai,Jam Selesai,Kunjungan,Jarak (km),Durasi (menit)\n';
  const body = rows.map((r) => [
    r.tanggal, r.petugas, r.tipe, r.pml_nama || '', r.kecamatan || '',
    r.jam_mulai || '', r.jam_selesai || '', r.jumlah_kunjungan || 0, r.jarak_tempuh_km || 0, r.durasi_aktif_menit || 0,
  ].map((v) => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n');
  audit(req.user.id, 'ekspor_laporan', 'rekap_harian', { bulan: month, baris: rows.length }, req.ip);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="rekap-petugas-${month}.csv"`);
  res.send('\ufeff' + head + body);
});

/* ---------- AUDIT / SETTINGS / RETENTION ---------- */
app.get('/api/audit', requireRole('admin'), async (req, res) => {
  const limit = Math.min(500, Number(req.query.limit) || 100);
  const rows = (await all(`SELECT l.*, p.nama petugas, p.peran FROM log_audit l LEFT JOIN pengguna p ON p.id=l.pengguna_id
     ORDER BY l.waktu DESC LIMIT ?`, [limit]));
  res.json({ log: rows });
});

app.get('/api/settings', requireRole('admin'), async (req, res) => {
  res.json({ pengaturan: (await all('SELECT * FROM pengaturan ORDER BY kunci', [])) });
});

app.put('/api/settings', requireRole('admin'), async (req, res) => {
  const items = req.body?.pengaturan;
  if (!Array.isArray(items)) return res.status(400).json({ error: 'Format pengaturan tidak valid.' });
  const upsertSql = `INSERT INTO pengaturan (kunci,nilai,keterangan) VALUES (?,?,?)
     ON CONFLICT(kunci) DO UPDATE SET nilai=excluded.nilai, keterangan=COALESCE(excluded.keterangan, pengaturan.keterangan)`;
  for (const it of items) {
    if (!it.kunci) continue;
    await run(upsertSql, [it.kunci, String(it.nilai ?? ''), it.keterangan || null]);
  }
  audit(req.user.id, 'ubah_pengaturan', 'pengaturan', { jumlah: items.length }, req.ip);
  res.json({ ok: true });
});

app.post('/api/retention/purge', requireRole('admin'), async (req, res) => {
  const defaultDays = Math.max(1, Number(req.body?.hari || await getSetting('masa_retensi_hari', '180')) || 180);
  const sessions = (await all(`SELECT s.id, s.waktu_selesai, sv.tanggal_selesai, sv.masa_retensi_hari
     FROM sesi_tugas s
     JOIN penugasan a ON a.id = s.penugasan_id
     JOIN survei sv ON sv.id = a.survei_id
     WHERE s.waktu_selesai IS NOT NULL`, []));
  let removed = 0;
  let sesi = 0;
  for (const row of sessions) {
    // Masa retensi mengikuti pengaturan survei; nilai kosong memakai bawaan sistem.
    const days = Math.max(1, Number(row.masa_retensi_hari) || defaultDays);
    const cutoff = new Date(Date.now() - days * 86400000).toISOString();
    if (String(row.waktu_selesai) >= cutoff) continue;
    if (String(row.tanggal_selesai) >= cutoff.slice(0, 10)) continue;
    removed += (await run('DELETE FROM log_lokasi WHERE sesi_id=?', [row.id])).rowCount;
    sesi++;
  }
  audit(req.user.id, 'hapus_data_retensi', 'log_lokasi', { hari_bawaan: defaultDays, sesi, titik: removed }, req.ip);
  res.json({ ok: true, sesi, titik_dihapus: removed, hari_bawaan: defaultDays });
});

app.post('/api/audit/event', requireAuth, async (req, res) => {
  const aksi = String(req.body?.aksi || '').slice(0, 60);
  if (aksi) audit(req.user.id, aksi, req.body?.objek || null, req.body?.detail || null, req.ip);
  res.json({ ok: true });
});

app.get('/api/options', requireAuth, async (req, res) => {
  const officers = req.user.peran === 'admin' || req.user.peran === 'pimpinan'
    ? (await all("SELECT id,nama,tipe FROM pengguna WHERE peran='pcl' AND aktif=1 ORDER BY nama", []))
    : req.user.peran === 'pml'
      ? (await all(`SELECT DISTINCT p.id,p.nama,p.tipe FROM pengguna p JOIN penugasan a ON a.pengguna_id=p.id
           WHERE p.peran='pcl' AND p.aktif=1 AND a.pml_id=? ORDER BY p.nama`, [req.user.id]))
      : (await all("SELECT id,nama,tipe FROM pengguna WHERE id=?", [req.user.id]));

  const survei = req.user.peran === 'pml'
    ? (await all(`SELECT DISTINCT sv.id,sv.kode,sv.nama,sv.tanggal_mulai,sv.tanggal_selesai FROM survei sv
         JOIN penugasan a ON a.survei_id=sv.id WHERE a.pml_id=? ORDER BY sv.tanggal_mulai DESC`, [req.user.id]))
    : (await all('SELECT id,kode,nama,tanggal_mulai,tanggal_selesai FROM survei ORDER BY tanggal_mulai DESC', []));

  const where = [];
  const params = [];
  if (req.query.survei_id) { where.push('ws.survei_id=?'); params.push(req.query.survei_id); }
  if (req.user.peran === 'pml') {
    where.push('EXISTS (SELECT 1 FROM penugasan a WHERE a.wilayah_id=w.id AND a.pml_id=?)');
    params.push(req.user.id);
  }
  res.json({
    survei,
    wilayah: (await all(`SELECT w.id,w.kode_wilayah,w.nama,w.desa,w.kecamatan,w.pusat_lat,w.pusat_lng,ws.survei_id
       FROM wilayah w JOIN wilayah_survei ws ON ws.wilayah_id=w.id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY w.kecamatan,w.desa`, [...params])),
    pml: (await all("SELECT id,nama FROM pengguna WHERE peran='pml' AND aktif=1 ORDER BY nama", [])),
    petugas: officers,
  });
});

/* ---------- STATIC ---------- */
const dist = join(__dirname, '..', 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.use(async (req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(join(dist, 'index.html'));
  });
}

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
});

export default app;

// Vercel mengimpor app; hanya `node server/index.js` yang membuka port.
if (!serverless && process.argv[1] === fileURLToPath(import.meta.url)) {
  app.listen(PORT, () => {
    console.log(`TraceSurvei BPS berjalan di http://localhost:${PORT}`);
  });
}
