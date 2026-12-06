import express from 'express';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';
import { db, audit, getSetting } from './db.js';
import { hashPassword, newToken, verifyPassword } from './auth.js';
import { circlePolygon, haversine, pointInPolygon } from './geo.js';
import { WILAYAH_MASTER, cariDesa } from './wilayah.js';
import { recomputeRekap, seedDatabase } from './seed.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
const uploadDir = join(__dirname, 'uploads');
mkdirSync(uploadDir, { recursive: true });

app.use(express.json({ limit: '10mb' }));
app.use('/uploads', express.static(uploadDir));

const empty = () => db.prepare('SELECT COUNT(*) c FROM pengguna').get().c === 0;
if (empty()) seedDatabase();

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

function consentFor(userId) {
  return db.prepare(
    'SELECT * FROM persetujuan_lokasi WHERE pengguna_id = ? ORDER BY disetujui_pada DESC LIMIT 1'
  ).get(userId);
}

function activeSession(userId) {
  return db.prepare(
    `SELECT s.*, sv.interval_lokasi_detik, sv.masa_retensi_hari
     FROM sesi_tugas s
     LEFT JOIN penugasan a ON a.id = s.penugasan_id
     LEFT JOIN survei sv ON sv.id = a.survei_id
     WHERE s.pengguna_id = ? AND s.status = 'berjalan'
     ORDER BY s.waktu_mulai DESC LIMIT 1`
  ).get(userId);
}

function visibleUserIds(user) {
  if (user.peran === 'admin' || user.peran === 'pimpinan') {
    return db.prepare("SELECT id FROM pengguna WHERE peran = 'pcl'").all().map((r) => r.id);
  }
  if (user.peran === 'pml') {
    // PML bertanggung jawab atas PCL yang tercatat pada penugasan yang ia pegang.
    return db.prepare('SELECT DISTINCT pengguna_id FROM penugasan WHERE pml_id = ?').all(user.id).map((r) => r.pengguna_id);
  }
  return [user.id];
}

function scopedIds(user, alias = 'pengguna_id') {
  const ids = visibleUserIds(user);
  if (!ids.length) return { sql: '1=0', params: [] };
  return { sql: `${alias} IN (${ids.map(() => '?').join(',')})`, params: ids };
}

function canSeeUser(user, targetId) {
  if (user.peran === 'admin' || user.peran === 'pimpinan') return true;
  if (user.peran === 'pml') {
    const pcl = db.prepare("SELECT peran FROM pengguna WHERE id = ?").get(targetId);
    if (pcl?.peran !== 'pcl') return false;
    return !!db.prepare('SELECT 1 x FROM penugasan WHERE pengguna_id = ? AND pml_id = ? LIMIT 1').get(targetId, user.id);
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

function cariSurvei(nilai) {
  const key = String(nilai || '').trim().toLowerCase();
  if (!key) return null;
  let row = db.prepare('SELECT * FROM survei WHERE lower(kode) = ? OR lower(nama) = ?').get(key, key);
  if (row) return row;
  const rows = db.prepare('SELECT * FROM survei WHERE lower(nama) LIKE ? OR lower(kode) LIKE ?')
    .all(`%${key}%`, `%${key}%`);
  return rows.length === 1 ? rows[0] : null;
}

function cariPengguna(nilai, peran) {
  const key = String(nilai || '').trim().toLowerCase();
  if (!key) return null;
  let row = db.prepare(
    `SELECT * FROM pengguna WHERE peran = ? AND (lower(email) = ? OR lower(nip_atau_id_mitra) = ? OR lower(nama) = ?)`
  ).get(peran, key, key, key);
  if (row) return row;
  const rows = db.prepare(
    `SELECT * FROM pengguna WHERE peran = ? AND (lower(nama) LIKE ? OR lower(email) LIKE ?)`
  ).all(peran, `%${key}%`, `%${key}%`);
  return rows.length === 1 ? rows[0] : null;
}

function cariWilayahSurvei(surveiId, kodeWilayah, kecamatan, desa) {
  const kode = String(kodeWilayah || '').trim();
  if (kode) {
    const row = db.prepare(
      `SELECT w.* FROM wilayah w JOIN wilayah_survei ws ON ws.wilayah_id = w.id
       WHERE ws.survei_id = ? AND lower(w.kode_wilayah) = lower(?) LIMIT 1`
    ).get(surveiId, kode);
    if (row) return row;
  }
  if (kecamatan && desa) {
    return db.prepare(
      `SELECT w.* FROM wilayah w JOIN wilayah_survei ws ON ws.wilayah_id = w.id
       WHERE ws.survei_id = ? AND lower(w.kecamatan) = lower(?) AND lower(w.desa) = lower(?) LIMIT 1`
    ).get(surveiId, String(kecamatan).trim(), String(desa).trim()) || null;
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

function hitungResponden(penugasanId) {
  return db.prepare(
    `SELECT COUNT(DISTINCT kode_target) c FROM kunjungan WHERE penugasan_id = ?`
  ).get(penugasanId).c;
}

function syncStatusPenugasan(penugasanId) {
  const a = db.prepare('SELECT * FROM penugasan WHERE id = ?').get(penugasanId);
  if (!a || a.status !== 'aktif' || !a.target_responden) return a;
  if (hitungResponden(a.id) >= a.target_responden) {
    db.prepare("UPDATE penugasan SET status = 'selesai' WHERE id = ?").run(a.id);
    return { ...a, status: 'selesai' };
  }
  return a;
}

function syncSemuaStatusPenugasan() {
  const rows = db.prepare("SELECT id FROM penugasan WHERE status = 'aktif' AND target_responden > 0").all();
  for (const r of rows) syncStatusPenugasan(r.id);
}

function sweepAlerts() {
  const threshold = Number(getSetting('ambang_tanpa_data_menit', '30'));
  const sessions = db.prepare("SELECT * FROM sesi_tugas WHERE status = 'berjalan'").all();
  for (const s of sessions) {
    const last = db.prepare(
      'SELECT direkam_pada FROM log_lokasi WHERE sesi_id = ? ORDER BY direkam_pada DESC LIMIT 1'
    ).get(s.id);
    const lastTime = last ? new Date(last.direkam_pada).getTime() : new Date(s.waktu_mulai).getTime();
    if (Date.now() - lastTime < threshold * 60000) continue;
    const open = db.prepare(
      "SELECT id FROM peringatan WHERE sesi_id = ? AND jenis = 'tanpa_data' AND status <> 'selesai'"
    ).get(s.id);
    if (open) continue;
    db.prepare(
      `INSERT INTO peringatan (id,pengguna_id,sesi_id,jenis,keterangan,waktu,status) VALUES (?,?,?,?,?,?,?)`
    ).run(randomUUID(), s.pengguna_id, s.id, 'tanpa_data',
      `Tidak ada titik lokasi masuk lebih dari ${threshold} menit saat sesi berjalan.`,
      new Date().toISOString(), 'baru');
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

app.use((req, res, next) => {
  const token = parseCookies(req.headers.cookie).ts_token;
  if (token) {
    const row = db.prepare(
      `SELECT p.*, s.token, s.kedaluwarsa FROM sesi_login s JOIN pengguna p ON p.id = s.pengguna_id
       WHERE s.token = ? AND s.kedaluwarsa > ?`
    ).get(token, new Date().toISOString());
    if (row && row.aktif) req.user = row;
  }
  next();
});

/* ---------- AUTH ---------- */
app.get('/api/health', (req, res) => res.json({ ok: true, waktu: new Date().toISOString() }));

const loginAttempts = new Map();
app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {};
  const key = String(email || '').toLowerCase().trim();
  const attempt = loginAttempts.get(key);
  if (attempt && attempt.count >= 8 && attempt.until > Date.now()) {
    return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 10 menit.' });
  }
  const user = db.prepare('SELECT * FROM pengguna WHERE lower(email) = ?').get(key);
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
  db.prepare('INSERT INTO sesi_login (token,pengguna_id,dibuat_pada,kedaluwarsa) VALUES (?,?,?,?)')
    .run(token, user.id, now.toISOString(), exp.toISOString());
  res.setHeader('Set-Cookie', `ts_token=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800`);
  audit(user.id, 'login', 'auth', { email: user.email }, req.ip);
  res.json({ user: publicUser(user) });
});

app.post('/api/logout', requireAuth, (req, res) => {
  const token = parseCookies(req.headers.cookie).ts_token;
  db.prepare('DELETE FROM sesi_login WHERE token = ?').run(token);
  res.setHeader('Set-Cookie', 'ts_token=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
  audit(req.user.id, 'logout', 'auth', null, req.ip);
  res.json({ ok: true });
});

app.get('/api/me', requireAuth, (req, res) => {
  const u = db.prepare('SELECT * FROM pengguna WHERE id = ?').get(req.user.id);
  const tim = u.tim_id ? db.prepare('SELECT * FROM tim WHERE id = ?').get(u.tim_id) : null;
  const pml = u.peran === 'pcl'
    ? db.prepare(
        `SELECT DISTINCT pm.nama, pm.no_hp, pm.email FROM penugasan a
         JOIN pengguna pm ON pm.id = a.pml_id
         WHERE a.pengguna_id = ? AND a.pml_id IS NOT NULL
         ORDER BY a.tanggal_mulai DESC LIMIT 1`
      ).get(u.id)
    : null;
  const sesi = activeSession(u.id);
  const today = db.prepare(
    "SELECT COUNT(*) c FROM kunjungan WHERE pengguna_id = ? AND date(waktu_checkin,'localtime') = date('now','localtime')"
  ).get(u.id).c;
  res.json({
    user: { ...publicUser(u), tim_nama: tim?.nama_tim || null },
    tim: tim || null,
    pml: pml || null,
    persetujuan: consentFor(u.id) || null,
    sesi_aktif: sesi || null,
    kunjungan_hari_ini: today,
  });
});

app.post('/api/consent', requireAuth, (req, res) => {
  const versi = req.body?.versi || getSetting('versi_pernyataan', '1.0');
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO persetujuan_lokasi (id,pengguna_id,versi_pernyataan,disetujui_pada,berlaku_sampai,berkas_bukti)
     VALUES (?,?,?,?,?,?)`
  ).run(randomUUID(), req.user.id, versi, now, '2027-12-31', null);
  audit(req.user.id, 'setujui_persetujuan_lokasi', `pengguna/${req.user.id}`, { versi }, req.ip);
  res.json({ ok: true, persetujuan: consentFor(req.user.id) });
});

app.post('/api/password', requireAuth, (req, res) => {
  const { lama, baru } = req.body || {};
  if (!baru || String(baru).length < 8) return res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
  const u = db.prepare('SELECT * FROM pengguna WHERE id = ?').get(req.user.id);
  if (!verifyPassword(lama || '', u.password_hash)) return res.status(400).json({ error: 'Kata sandi lama tidak sesuai.' });
  db.prepare('UPDATE pengguna SET password_hash = ? WHERE id = ?').run(hashPassword(baru), req.user.id);
  audit(req.user.id, 'ubah_kata_sandi', `pengguna/${req.user.id}`, null, req.ip);
  res.json({ ok: true });
});

/* ---------- DASHBOARD ---------- */
app.get('/api/dashboard', requireAuth, (req, res) => {
  sweepAlerts();
  const scope = scopedIds(req.user);
  const petugasScope = scopedIds(req.user, 'p.id');
  const petugas = db.prepare(
    `SELECT p.id,p.nama,p.tipe FROM pengguna p
     WHERE p.peran = 'pcl' AND p.aktif = 1 AND ${petugasScope.sql} ORDER BY p.nama`
  ).all(...petugasScope.params);

  const activeScope = scopedIds(req.user, 's.pengguna_id');
  const activeRows = db.prepare(
    `SELECT s.pengguna_id, MAX(l.diterima_pada) terakhir FROM sesi_tugas s
     LEFT JOIN log_lokasi l ON l.sesi_id = s.id
     WHERE s.status = 'berjalan' AND ${activeScope.sql} GROUP BY s.pengguna_id`
  ).all(...activeScope.params);
  const activeIds = new Set(activeRows.map((r) => r.pengguna_id));

  const visitsToday = db.prepare(
    `SELECT COUNT(*) c FROM kunjungan WHERE date(waktu_checkin,'localtime') = date('now','localtime') AND ${scope.sql}`
  ).get(...scope.params).c;

  const alertsBaru = db.prepare(
    `SELECT COUNT(*) c FROM peringatan WHERE status = 'baru' AND ${scope.sql}`
  ).get(...scope.params).c;

  const week = [];
  for (let i = 6; i >= 0; i--) {
    const row = db.prepare(
      `SELECT COUNT(*) c FROM kunjungan WHERE date(waktu_checkin,'localtime') = date('now','localtime',?) AND ${scope.sql}`
    ).get(`-${i} days`, ...scope.params);
    const act = db.prepare(
      `SELECT COUNT(DISTINCT pengguna_id) c FROM sesi_tugas WHERE date(waktu_mulai,'localtime') = date('now','localtime',?) AND ${scope.sql}`
    ).get(`-${i} days`, ...scope.params);
    week.push({ offset: i, kunjungan: row.c, petugas: act.c });
  }

  // Progres per PCL: untuk PML hanya PCL yang menjadi tanggung jawabnya.
  const progress = petugas.map((p) => ({
    ...p,
    kunjungan: db.prepare(
      "SELECT COUNT(*) c FROM kunjungan WHERE pengguna_id=? AND date(waktu_checkin,'localtime')=date('now','localtime')"
    ).get(p.id).c,
    aktif: activeIds.has(p.id),
    target: 8,
  })).sort((a, b) => b.kunjungan - a.kunjungan);

  const recentAlerts = db.prepare(
    `SELECT a.*, p.nama FROM peringatan a JOIN pengguna p ON p.id = a.pengguna_id
     WHERE ${scope.sql} ORDER BY a.waktu DESC LIMIT 5`
  ).all(...scope.params);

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
app.get('/api/officers', requireAuth, (req, res) => {
  sweepAlerts();
  const scope = scopedIds(req.user, 'p.id');
  const { tim, kecamatan, q } = req.query;
  let sql = `
    SELECT p.id,p.nama,p.tipe,p.tim_id,p.no_hp,t.nama_tim,
      s.id sesi_id, s.waktu_mulai, s.status sesi_status,
      l.lat,l.lng,l.baterai_persen,l.akurasi_meter,l.di_dalam_wilayah,l.mock_location,l.direkam_pada,
      w.nama wilayah_nama,w.kecamatan wilayah_kecamatan,w.id wilayah_id,w.pusat_lat,w.pusat_lng,w.geometri,
      (SELECT COUNT(*) FROM kunjungan k WHERE k.pengguna_id=p.id AND date(k.waktu_checkin,'localtime')=date('now','localtime')) kunjungan_hari_ini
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
  if (q) { sql += ' AND (p.nama LIKE ? OR p.nip_atau_id_mitra LIKE ?)'; params.push(`%${q}%`, `%${q}%`); }
  sql += ' ORDER BY (s.status IS NULL), p.nama';
  const rows = db.prepare(sql).all(...params).map((r) => ({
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

app.get('/api/officers/:id/route', requireAuth, (req, res) => {
  if (!canSeeUser(req.user, req.params.id)) return res.status(403).json({ error: 'Tidak ada akses ke petugas ini.' });
  const tanggalTersedia = db.prepare(
    `SELECT DISTINCT date(waktu_mulai,'localtime') AS tanggal FROM sesi_tugas
     WHERE pengguna_id = ? ORDER BY tanggal DESC LIMIT 90`
  ).all(req.params.id).map((r) => r.tanggal);
  // Tanpa parameter tanggal, tampilkan tanggal terakhir yang benar-benar punya sesi.
  const date = req.query.date || tanggalTersedia[0] || new Date().toISOString().slice(0, 10);
  const sessions = db.prepare(
    `SELECT * FROM sesi_tugas WHERE pengguna_id = ? AND date(waktu_mulai,'localtime') = ? ORDER BY waktu_mulai`
  ).all(req.params.id, date);
  const ids = sessions.map((s) => s.id);
  let logs = [];
  let visits = [];
  if (ids.length) {
    logs = db.prepare(
      `SELECT * FROM log_lokasi WHERE sesi_id IN (${ids.map(() => '?').join(',')}) ORDER BY direkam_pada`
    ).all(...ids);
    visits = db.prepare(
      `SELECT k.*, w.nama wilayah FROM kunjungan k JOIN penugasan a ON a.id=k.penugasan_id
       JOIN wilayah w ON w.id=a.wilayah_id
       WHERE k.sesi_id IN (${ids.map(() => '?').join(',')}) ORDER BY k.waktu_checkin`
    ).all(...ids);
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
    ? db.prepare(`${assignmentSql} WHERE a.id = ?`).get(sessions[0].penugasan_id)
    : db.prepare(`${assignmentSql} WHERE a.pengguna_id=? AND a.status='aktif' ORDER BY a.tanggal_mulai DESC LIMIT 1`).get(req.params.id);
  const person = db.prepare('SELECT id,nama,tipe,tim_id FROM pengguna WHERE id = ?').get(req.params.id);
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
app.get('/api/visits', requireAuth, (req, res) => {
  const scope = scopedIds(req.user, 'k.pengguna_id');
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
  if (from) { sql += " AND date(k.waktu_checkin,'localtime') >= ?"; params.push(from); }
  if (to) { sql += " AND date(k.waktu_checkin,'localtime') <= ?"; params.push(to); }
  if (status) { sql += ' AND k.status_kunjungan = ?'; params.push(status); }
  if (tim) { sql += ' AND p.tim_id = ?'; params.push(tim); }
  if (q) { sql += ' AND (k.nama_target LIKE ? OR k.kode_target LIKE ? OR p.nama LIKE ?)'; params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  sql += ' ORDER BY k.waktu_checkin DESC LIMIT 300';
  res.json({ kunjungan: db.prepare(sql).all(...params) });
});

app.post('/api/visits', requireAuth, (req, res) => {
  if (req.user.peran !== 'pcl') return res.status(403).json({ error: 'Hanya PCL yang dapat mencatat kunjungan.' });
  const sesi = activeSession(req.user.id);
  if (!sesi) return res.status(400).json({ error: 'Mulai tugas terlebih dahulu sebelum mencatat kunjungan.' });
  const b = req.body || {};
  if (!b.kode_target || !b.status_kunjungan) return res.status(400).json({ error: 'Kode target dan status kunjungan wajib diisi.' });
  if (!['berhasil', 'tidak_ditemui', 'menolak'].includes(b.status_kunjungan)) {
    return res.status(400).json({ error: 'Status kunjungan tidak valid.' });
  }
  const assignment = db.prepare('SELECT * FROM penugasan WHERE id = ? AND pengguna_id = ?').get(sesi.penugasan_id, req.user.id);
  if (!assignment) return res.status(400).json({ error: 'Penugasan untuk sesi ini tidak ditemukan.' });
  const wilayah = db.prepare('SELECT * FROM wilayah WHERE id = ?').get(assignment.wilayah_id);
  const lat = b.lat != null ? Number(b.lat) : null;
  const lng = b.lng != null ? Number(b.lng) : null;
  const inside = lat != null && lng != null && wilayah
    ? pointInPolygon(lat, lng, JSON.parse(wilayah.geometri))
    : true;
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO kunjungan (id,sesi_id,pengguna_id,penugasan_id,kode_target,nama_target,lat,lng,status_kunjungan,catatan,waktu_checkin)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  ).run(id, sesi.id, req.user.id, assignment.id, String(b.kode_target).slice(0, 60), b.nama_target || null, lat, lng, b.status_kunjungan, b.catatan || null, now);

  if (b.foto && String(b.foto).startsWith('data:image/')) {
    try {
      const m = String(b.foto).match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/);
      if (m) {
        const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
        const file = `${id}.${ext}`;
        writeFileSync(join(uploadDir, file), Buffer.from(m[2], 'base64'));
        db.prepare('INSERT INTO foto_kunjungan (id,kunjungan_id,path_berkas,lat,lng,diambil_pada) VALUES (?,?,?,?,?,?)')
          .run(randomUUID(), id, `/uploads/${file}`, lat, lng, now);
      }
    } catch { /* foto gagal disimpan, kunjungan tetap tercatat */ }
  }

  if (!inside) {
    db.prepare(
      `INSERT INTO peringatan (id,pengguna_id,sesi_id,jenis,keterangan,waktu,status) VALUES (?,?,?,?,?,?,?)`
    ).run(randomUUID(), req.user.id, sesi.id, 'luar_wilayah',
      `Check-in kunjungan "${b.nama_target || b.kode_target}" berada di luar wilayah penugasan.`, now, 'baru');
  }
  recomputeRekap();
  syncStatusPenugasan(assignment.id);
  audit(req.user.id, 'catat_kunjungan', `kunjungan/${id}`, { target: b.nama_target, status: b.status_kunjungan }, req.ip);
  res.json({ ok: true, id, di_dalam_wilayah: inside });
});

app.post('/api/visits/:id/verify', requireRole('admin', 'pml'), (req, res) => {
  const v = db.prepare('SELECT * FROM kunjungan WHERE id = ?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Kunjungan tidak ditemukan.' });
  if (!canSeeUser(req.user, v.pengguna_id)) return res.status(403).json({ error: 'Kunjungan di luar cakupan tim Anda.' });
  db.prepare('UPDATE kunjungan SET diverifikasi_oleh = ?, diverifikasi_pada = ? WHERE id = ?')
    .run(req.user.id, new Date().toISOString(), v.id);
  audit(req.user.id, 'verifikasi_kunjungan', `kunjungan/${v.id}`, { status: v.status_kunjungan }, req.ip);
  res.json({ ok: true });
});

/* ---------- ALERTS ---------- */
app.get('/api/alerts', requireAuth, (req, res) => {
  sweepAlerts();
  const scope = scopedIds(req.user);
  let sql = `SELECT a.*, p.nama petugas, t.nama_tim, h.nama ditangani_nama
    FROM peringatan a JOIN pengguna p ON p.id=a.pengguna_id
    LEFT JOIN tim t ON t.id=p.tim_id LEFT JOIN pengguna h ON h.id=a.ditangani_oleh
    WHERE ${scope.sql}`;
  const params = [...scope.params];
  if (req.query.status) { sql += ' AND a.status = ?'; params.push(req.query.status); }
  if (req.query.jenis) { sql += ' AND a.jenis = ?'; params.push(req.query.jenis); }
  sql += ' ORDER BY a.waktu DESC LIMIT 200';
  res.json({ peringatan: db.prepare(sql).all(...params) });
});

app.patch('/api/alerts/:id', requireRole('admin', 'pml'), (req, res) => {
  const a = db.prepare('SELECT * FROM peringatan WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Peringatan tidak ditemukan.' });
  if (!canSeeUser(req.user, a.pengguna_id)) return res.status(403).json({ error: 'Peringatan di luar cakupan tim Anda.' });
  const status = req.body?.status;
  if (!['baru', 'ditindaklanjuti', 'selesai'].includes(status)) return res.status(400).json({ error: 'Status tidak valid.' });
  db.prepare('UPDATE peringatan SET status=?, ditangani_oleh=?, catatan_tindak_lanjut=? WHERE id=?')
    .run(status, req.user.id, req.body?.catatan || a.catatan_tindak_lanjut, a.id);
  audit(req.user.id, 'tindak_lanjut_peringatan', `peringatan/${a.id}`, { status, catatan: req.body?.catatan }, req.ip);
  res.json({ ok: true });
});

/* ---------- ASSIGNMENTS ---------- */
app.get('/api/assignments', requireAuth, (req, res) => {
  syncSemuaStatusPenugasan();
  const scope = scopedIds(req.user, 'a.pengguna_id');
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
  res.json({ penugasan: db.prepare(sql).all(...params) });
});

app.post('/api/assignments', requireRole('admin'), (req, res) => {
  const { survei_id, pengguna_id, wilayah_id, pml_id } = req.body || {};
  if (!survei_id || !pengguna_id || !wilayah_id || !pml_id) {
    return res.status(400).json({ error: 'Survei, PCL, PML, dan wilayah wajib diisi.' });
  }
  const survei = db.prepare('SELECT * FROM survei WHERE id = ?').get(survei_id);
  if (!survei) return res.status(400).json({ error: 'Survei tidak ditemukan.' });
  const pcl = db.prepare("SELECT id FROM pengguna WHERE id=? AND peran='pcl' AND aktif=1").get(pengguna_id);
  if (!pcl) return res.status(400).json({ error: 'Penugasan hanya dapat diberikan kepada PCL aktif.' });
  const pml = db.prepare("SELECT id FROM pengguna WHERE id=? AND peran='pml' AND aktif=1").get(pml_id);
  if (!pml) return res.status(400).json({ error: 'PML penanggung jawab tidak valid.' });
  const wilayah = db.prepare('SELECT wilayah_id FROM wilayah_survei WHERE wilayah_id=? AND survei_id=?').get(wilayah_id, survei_id);
  if (!wilayah) return res.status(400).json({ error: 'Wilayah kerja harus berasal dari survei yang dipilih.' });
  const target = Math.max(0, Number(req.body?.target_responden) || 0);
  const id = randomUUID();
  // Periode penugasan selalu mengikuti periode survei yang dipilih.
  db.prepare(
    `INSERT INTO penugasan (id,survei_id,pengguna_id,wilayah_id,pml_id,target_responden,tanggal_mulai,tanggal_selesai,status,dibuat_pada)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).run(id, survei_id, pengguna_id, wilayah_id, pml_id, target, survei.tanggal_mulai, survei.tanggal_selesai, 'aktif', new Date().toISOString());
  audit(req.user.id, 'buat_penugasan', `penugasan/${id}`, { pengguna_id, pml_id, wilayah_id, survei_id, target }, req.ip);
  res.json({ ok: true, id });
});

app.get('/api/assignments/template', requireRole('admin'), (req, res) => {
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

app.post('/api/assignments/import', requireRole('admin'), (req, res) => {
  let rows;
  try { rows = bacaSheetExcel(req.body?.file); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  if (!rows.length) return res.status(400).json({ error: 'Tidak ada baris data pada berkas Excel.' });

  const hasil = [];
  let berhasil = 0; let dilewati = 0; let gagal = 0;
  rows.forEach((row, i) => {
    const baris = i + 2;
    const surveiVal = pickCell(row, ['survei', 'survey', 'nama survei', 'kode survei']);
    const pclVal = pickCell(row, ['pcl', 'petugas', 'nama pcl', 'email pcl']);
    const pmlVal = pickCell(row, ['pml', 'nama pml', 'email pml', 'pengawas']);
    const kode = pickCell(row, ['kode wilayah', 'kode sls', 'kode wilayah sls', 'kode']);
    const kecamatan = pickCell(row, ['kecamatan']);
    const desa = pickCell(row, ['desa', 'kelurahan', 'desa kelurahan']);
    const target = Math.max(0, Number(pickCell(row, ['target responden', 'target', 'jumlah responden', 'responden'])) || 0);

    if (!surveiVal && !pclVal && !kode && !kecamatan && !desa) return; // baris kosong

    const survei = cariSurvei(surveiVal);
    if (!survei) { gagal++; hasil.push({ baris, status: 'gagal', pesan: `Survei "${surveiVal}" tidak ditemukan.` }); return; }
    const pcl = cariPengguna(pclVal, 'pcl');
    if (!pcl) { gagal++; hasil.push({ baris, status: 'gagal', pesan: `PCL "${pclVal}" tidak ditemukan.` }); return; }
    const pml = cariPengguna(pmlVal, 'pml');
    if (!pml) { gagal++; hasil.push({ baris, status: 'gagal', pesan: `PML "${pmlVal}" tidak ditemukan.` }); return; }
    const wilayah = cariWilayahSurvei(survei.id, kode, kecamatan, desa);
    if (!wilayah) { gagal++; hasil.push({ baris, status: 'gagal', pesan: 'Wilayah SLS tidak ditemukan pada survei ini.' }); return; }

    const duplikat = db.prepare(
      `SELECT id FROM penugasan WHERE survei_id=? AND pengguna_id=? AND wilayah_id=? AND status='aktif' LIMIT 1`
    ).get(survei.id, pcl.id, wilayah.id);
    if (duplikat) { dilewati++; hasil.push({ baris, status: 'dilewati', pesan: 'Penugasan aktif untuk PCL dan wilayah ini sudah ada.' }); return; }

    const id = randomUUID();
    db.prepare(
      `INSERT INTO penugasan (id,survei_id,pengguna_id,wilayah_id,pml_id,target_responden,tanggal_mulai,tanggal_selesai,status,dibuat_pada)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    ).run(id, survei.id, pcl.id, wilayah.id, pml.id, target, survei.tanggal_mulai, survei.tanggal_selesai, 'aktif', new Date().toISOString());
    audit(req.user.id, 'impor_penugasan', `penugasan/${id}`, { pengguna_id: pcl.id, wilayah_id: wilayah.id, survei_id: survei.id }, req.ip);
    berhasil++;
    hasil.push({ baris, status: 'berhasil', pesan: `${pcl.nama} · ${wilayah.desa || wilayah.nama} · ${survei.nama}` });
  });

  syncSemuaStatusPenugasan();
  res.json({ total: rows.length, berhasil, dilewati, gagal, hasil });
});

/* ---------- SURVEYS & REGIONS ---------- */
function nextSurveyCode() {
  const year = new Date().getFullYear();
  let seq = db.prepare('SELECT COUNT(*) c FROM survei').get().c + 1;
  let kode;
  do {
    kode = `SV${year}-${String(seq).padStart(2, '0')}`;
    seq++;
  } while (db.prepare('SELECT 1 x FROM survei WHERE kode = ?').get(kode));
  return kode;
}

app.get('/api/surveys', requireAuth, (req, res) => {
  if (req.user.peran === 'pml') {
    return res.json({
      survei: db.prepare(
        `SELECT DISTINCT sv.* FROM survei sv JOIN penugasan a ON a.survei_id = sv.id
         WHERE a.pml_id = ? ORDER BY sv.tanggal_mulai DESC`
      ).all(req.user.id),
    });
  }
  res.json({ survei: db.prepare('SELECT * FROM survei ORDER BY tanggal_mulai DESC').all() });
});

app.post('/api/surveys', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  if (!b.nama || !b.tanggal_mulai || !b.tanggal_selesai) return res.status(400).json({ error: 'Nama dan periode survei wajib diisi.' });
  const id = randomUUID();
  db.prepare(
    `INSERT INTO survei (id,kode,nama,tanggal_mulai,tanggal_selesai,jam_tugas_mulai,jam_tugas_selesai,interval_lokasi_detik,masa_retensi_hari)
     VALUES (?,?,?,?,?,?,?,?,?)`
  ).run(id, nextSurveyCode(), b.nama, b.tanggal_mulai, b.tanggal_selesai, '00:00', '23:59', Number(b.interval_lokasi_detik) || 300, Number(b.masa_retensi_hari) || 180);
  audit(req.user.id, 'buat_survei', `survei/${id}`, { nama: b.nama }, req.ip);
  res.json({ ok: true, id });
});

app.put('/api/surveys/:id', requireRole('admin'), (req, res) => {
  const s = db.prepare('SELECT * FROM survei WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Survei tidak ditemukan.' });
  const b = { ...s, ...req.body };
  db.prepare(
    `UPDATE survei SET nama=?,tanggal_mulai=?,tanggal_selesai=?,jam_tugas_mulai=?,jam_tugas_selesai=?,interval_lokasi_detik=?,masa_retensi_hari=? WHERE id=?`
  ).run(b.nama, b.tanggal_mulai, b.tanggal_selesai, '00:00', '23:59', Number(b.interval_lokasi_detik), Number(b.masa_retensi_hari), s.id);
  audit(req.user.id, 'ubah_survei', `survei/${s.id}`, { nama: b.nama }, req.ip);
  res.json({ ok: true });
});

app.get('/api/wilayah-master', requireAuth, (req, res) => {
  res.json({
    kecamatan: Object.entries(WILAYAH_MASTER).map(([nama, desa]) => ({
      nama, desa: desa.map((d) => ({ nama: d.nama, lat: d.lat, lng: d.lng })),
    })),
  });
});

app.get('/api/regions', requireAuth, (req, res) => {
  const pmlOnly = req.user.peran === 'pml';
  const where = [];
  const params = [];
  if (req.query.survei_id) { where.push('ws.survei_id=?'); params.push(req.query.survei_id); }
  if (pmlOnly) {
    where.push('EXISTS (SELECT 1 FROM penugasan a WHERE a.wilayah_id=w.id AND a.pml_id=?)');
    params.push(req.user.id);
  }
  const petugasRows = db.prepare(
    `SELECT a.wilayah_id, a.survei_id, a.id penugasan_id, p.id, p.nama, p.tipe,
       EXISTS (SELECT 1 FROM sesi_tugas s WHERE s.penugasan_id = a.id AND s.status = 'berjalan') sedang_tugas
     FROM penugasan a JOIN pengguna p ON p.id = a.pengguna_id
     WHERE a.status = 'aktif' ${pmlOnly ? 'AND a.pml_id = ?' : ''}
     ORDER BY p.nama`
  ).all(...(pmlOnly ? [req.user.id] : []));
  const detailByRegion = new Map();
  for (const p of petugasRows) {
    const key = `${p.wilayah_id}|${p.survei_id}`;
    if (!detailByRegion.has(key)) detailByRegion.set(key, []);
    detailByRegion.get(key).push({ ...p, sedang_tugas: !!p.sedang_tugas });
  }
  const rows = db.prepare(
    `SELECT w.*, ws.survei_id, sv.kode survei_kode, sv.nama survei
     FROM wilayah w JOIN wilayah_survei ws ON ws.wilayah_id=w.id
     JOIN survei sv ON sv.id=ws.survei_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY sv.tanggal_mulai DESC, w.kecamatan, w.desa`
  ).all(...params).map((r) => {
    const detail = detailByRegion.get(`${r.id}|${r.survei_id}`) || [];
    return { ...r, geometri: JSON.parse(r.geometri), petugas: detail.length, petugas_detail: detail };
  });
  res.json({ wilayah: rows });
});

app.post('/api/regions', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  if (!b.survei_id || !b.kode_wilayah || !b.kecamatan || !b.desa) {
    return res.status(400).json({ error: 'Survei, kode SLS, kecamatan, dan desa/kelurahan wajib diisi.' });
  }
  if (!db.prepare('SELECT id FROM survei WHERE id=?').get(b.survei_id)) return res.status(400).json({ error: 'Survei tidak ditemukan.' });
  const master = cariDesa(b.kecamatan, b.desa);
  const lat = b.pusat_lat != null && b.pusat_lat !== '' ? Number(b.pusat_lat) : master?.lat;
  const lng = b.pusat_lng != null && b.pusat_lng !== '' ? Number(b.pusat_lng) : master?.lng;
  if (lat == null || lng == null) return res.status(400).json({ error: 'Titik pusat wilayah wajib diisi.' });
  const geometri = b.geometri || circlePolygon(lat, lng, Number(b.radius_meter) || 800);
  const id = randomUUID();
  db.prepare(
    `INSERT INTO wilayah (id,kode_wilayah,nama,kecamatan,desa,geometri,pusat_lat,pusat_lng) VALUES (?,?,?,?,?,?,?,?)`
  ).run(id, b.kode_wilayah, b.desa, b.kecamatan, b.desa, JSON.stringify(geometri), lat, lng);
  db.prepare('INSERT INTO wilayah_survei (wilayah_id,survei_id,dibuat_pada) VALUES (?,?,?)').run(id, b.survei_id, new Date().toISOString());
  audit(req.user.id, 'buat_wilayah', `wilayah/${id}`, { kode: b.kode_wilayah, survei_id: b.survei_id, desa: b.desa }, req.ip);
  res.json({ ok: true, id });
});

app.get('/api/regions/template', requireRole('admin'), (req, res) => {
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

app.post('/api/regions/import', requireRole('admin'), (req, res) => {
  let rows;
  try { rows = bacaSheetExcel(req.body?.file); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  if (!rows.length) return res.status(400).json({ error: 'Tidak ada baris data pada berkas Excel.' });

  const surveiTujuan = req.body?.survei_id
    ? db.prepare('SELECT * FROM survei WHERE id = ?').get(req.body.survei_id)
    : null;
  if (req.body?.survei_id && !surveiTujuan) return res.status(400).json({ error: 'Survei tujuan tidak ditemukan.' });

  const hasil = [];
  let berhasil = 0; let dilewati = 0; let gagal = 0;
  rows.forEach((row, i) => {
    const baris = i + 2;
    const surveiVal = pickCell(row, ['survei', 'survey', 'nama survei', 'kode survei']);
    const kode = String(pickCell(row, ['kode wilayah', 'kode sls', 'kode wilayah sls', 'kode']) ?? '').trim();
    const kecamatan = String(pickCell(row, ['kecamatan']) ?? '').trim();
    const desa = String(pickCell(row, ['desa', 'kelurahan', 'desa kelurahan']) ?? '').trim();
    const latCell = pickCell(row, ['lintang', 'latitude', 'lat']);
    const lngCell = pickCell(row, ['bujur', 'longitude', 'lng']);
    const radius = Number(pickCell(row, ['radius meter', 'radius', 'radius geofence'])) || 800;

    if (!surveiVal && !kode && !kecamatan && !desa) return; // baris kosong

    const survei = surveiTujuan || cariSurvei(surveiVal);
    if (!survei) { gagal++; hasil.push({ baris, status: 'gagal', pesan: `Survei "${surveiVal}" tidak ditemukan.` }); return; }
    if (!kode || !kecamatan || !desa) {
      gagal++; hasil.push({ baris, status: 'gagal', pesan: 'Kode wilayah, kecamatan, dan desa/kelurahan wajib diisi.' }); return;
    }
    const master = cariDesa(kecamatan, desa);
    const lat = latCell !== '' ? Number(latCell) : master?.lat;
    const lng = lngCell !== '' ? Number(lngCell) : master?.lng;
    if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) {
      gagal++; hasil.push({ baris, status: 'gagal', pesan: 'Koordinat pusat tidak ditemukan; isi Lintang dan Bujur.' }); return;
    }
    const duplikat = db.prepare(
      `SELECT w.id FROM wilayah w JOIN wilayah_survei ws ON ws.wilayah_id = w.id
       WHERE ws.survei_id = ? AND (lower(w.kode_wilayah) = lower(?) OR (lower(w.kecamatan) = lower(?) AND lower(w.desa) = lower(?))) LIMIT 1`
    ).get(survei.id, kode, kecamatan, desa);
    if (duplikat) {
      dilewati++; hasil.push({ baris, status: 'dilewati', pesan: 'Wilayah dengan kode atau desa yang sama sudah ada pada survei ini.' }); return;
    }

    const id = randomUUID();
    db.prepare(
      `INSERT INTO wilayah (id,kode_wilayah,nama,kecamatan,desa,geometri,pusat_lat,pusat_lng) VALUES (?,?,?,?,?,?,?,?)`
    ).run(id, kode, desa, kecamatan, desa, JSON.stringify(circlePolygon(lat, lng, radius)), lat, lng);
    db.prepare('INSERT INTO wilayah_survei (wilayah_id,survei_id,dibuat_pada) VALUES (?,?,?)')
      .run(id, survei.id, new Date().toISOString());
    audit(req.user.id, 'impor_wilayah', `wilayah/${id}`, { kode, survei_id: survei.id, desa }, req.ip);
    berhasil++;
    hasil.push({ baris, status: 'berhasil', pesan: `${desa} · ${kecamatan} · ${survei.nama}` });
  });

  res.json({ total: rows.length, berhasil, dilewati, gagal, hasil });
});

/* ---------- USERS ---------- */
app.get('/api/users', requireRole('admin'), (req, res) => {
  const rows = db.prepare(
    `SELECT p.*, pr.versi_pernyataan, pr.disetujui_pada,
      (SELECT GROUP_CONCAT(DISTINCT pm.nama) FROM penugasan a JOIN pengguna pm ON pm.id=a.pml_id
       WHERE a.pengguna_id=p.id AND a.status='aktif') pml_nama
     FROM pengguna p
     LEFT JOIN persetujuan_lokasi pr ON pr.id = (
       SELECT id FROM persetujuan_lokasi WHERE pengguna_id=p.id ORDER BY disetujui_pada DESC LIMIT 1
     ) ORDER BY p.peran, p.nama`
  ).all();
  res.json({
    pengguna: rows.map(({ password_hash, ...u }) => ({
      ...u, aktif: !!u.aktif,
      persetujuan_ada: !!u.disetujui_pada,
    })),
  });
});

app.post('/api/users', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  if (!b.nama || !b.email || !b.peran || !b.tipe) return res.status(400).json({ error: 'Nama, email, peran, dan tipe wajib diisi.' });
  if (!['admin', 'pimpinan', 'pml', 'pcl'].includes(b.peran)) return res.status(400).json({ error: 'Peran tidak valid.' });
  if (db.prepare('SELECT id FROM pengguna WHERE lower(email)=lower(?)').get(b.email)) {
    return res.status(400).json({ error: 'Email sudah terdaftar.' });
  }
  const id = randomUUID();
  db.prepare(
    `INSERT INTO pengguna (id,nip_atau_id_mitra,nama,email,no_hp,tipe,peran,tim_id,aktif,password_hash,dibuat_pada)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  ).run(id, b.nip_atau_id_mitra || null, b.nama, b.email, b.no_hp || null, b.tipe, b.peran,
    b.tim_id || null, b.aktif === false ? 0 : 1, hashPassword(b.password || 'Bps2026!'), new Date().toISOString());
  audit(req.user.id, 'buat_akun', `pengguna/${id}`, { nama: b.nama, peran: b.peran }, req.ip);
  res.json({ ok: true, id });
});

app.put('/api/users/:id', requireRole('admin'), (req, res) => {
  const u = db.prepare('SELECT * FROM pengguna WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  const b = { ...u, ...req.body };
  if (!['admin', 'pimpinan', 'pml', 'pcl'].includes(b.peran)) return res.status(400).json({ error: 'Peran tidak valid.' });
  if (req.body?.email && db.prepare('SELECT id FROM pengguna WHERE lower(email)=lower(?) AND id<>?').get(req.body.email, u.id)) {
    return res.status(400).json({ error: 'Email sudah dipakai akun lain.' });
  }
  db.prepare(
    `UPDATE pengguna SET nip_atau_id_mitra=?,nama=?,email=?,no_hp=?,tipe=?,peran=?,tim_id=?,aktif=? WHERE id=?`
  ).run(b.nip_atau_id_mitra || null, b.nama, b.email, b.no_hp || null, b.tipe, b.peran, b.tim_id || null, b.aktif ? 1 : 0, u.id);
  if (req.body?.password) {
    db.prepare('UPDATE pengguna SET password_hash=? WHERE id=?').run(hashPassword(req.body.password), u.id);
  }
  audit(req.user.id, 'ubah_akun', `pengguna/${u.id}`, { nama: b.nama, peran: b.peran }, req.ip);
  res.json({ ok: true });
});

/* ---------- SESSIONS ---------- */
app.get('/api/sessions/mine', requireAuth, (req, res) => {
  const rows = db.prepare(
    `SELECT s.*, a.wilayah_id, w.nama wilayah, sv.nama survei,
      (SELECT COUNT(*) FROM kunjungan k WHERE k.sesi_id=s.id) kunjungan
     FROM sesi_tugas s JOIN penugasan a ON a.id=s.penugasan_id
     JOIN wilayah w ON w.id=a.wilayah_id JOIN survei sv ON sv.id=a.survei_id
     WHERE s.pengguna_id=? ORDER BY s.waktu_mulai DESC LIMIT 30`
  ).all(req.user.id);
  res.json({ sesi: rows });
});

app.post('/api/sessions/start', requireAuth, (req, res) => {
  if (req.user.peran !== 'pcl') return res.status(403).json({ error: 'Hanya PCL yang dapat memulai tugas.' });
  if (!consentFor(req.user.id)) return res.status(403).json({ error: 'Persetujuan penggunaan data lokasi belum diberikan.' });
  if (activeSession(req.user.id)) return res.status(400).json({ error: 'Masih ada sesi tugas yang berjalan.' });
  const penugasanId = req.body?.penugasan_id;
  const a = db.prepare('SELECT * FROM penugasan WHERE id = ? AND pengguna_id = ? AND status = ?')
    .get(penugasanId, req.user.id, 'aktif');
  if (!a) return res.status(400).json({ error: 'Penugasan tidak ditemukan atau sudah tidak aktif.' });
  const today = new Date().toISOString().slice(0, 10);
  if (today < a.tanggal_mulai || today > a.tanggal_selesai) return res.status(400).json({ error: 'Penugasan di luar periode survei.' });
  const id = randomUUID();
  db.prepare(
    `INSERT INTO sesi_tugas (id,pengguna_id,penugasan_id,waktu_mulai,perangkat,versi_aplikasi,status)
     VALUES (?,?,?,?,?,?,?)`
  ).run(id, req.user.id, a.id, new Date().toISOString(), req.body?.perangkat || 'Perangkat tidak dikenal', req.body?.versi_aplikasi || '1.0.0', 'berjalan');
  audit(req.user.id, 'mulai_tugas', `sesi_tugas/${id}`, { penugasan_id: a.id }, req.ip);
  res.json({
    ok: true,
    sesi: db.prepare(
      `SELECT s.*, sv.interval_lokasi_detik, sv.masa_retensi_hari
       FROM sesi_tugas s
       LEFT JOIN penugasan a ON a.id = s.penugasan_id
       LEFT JOIN survei sv ON sv.id = a.survei_id
       WHERE s.id = ?`
    ).get(id),
  });
});

app.post('/api/sessions/stop', requireAuth, (req, res) => {
  if (req.user.peran !== 'pcl') return res.status(403).json({ error: 'Hanya PCL yang dapat menyelesaikan tugas.' });
  const s = activeSession(req.user.id);
  if (!s) return res.status(400).json({ error: 'Tidak ada sesi tugas yang berjalan.' });
  const now = new Date().toISOString();
  db.prepare("UPDATE sesi_tugas SET waktu_selesai=?, status='selesai' WHERE id=?").run(now, s.id);
  recomputeRekap();
  audit(req.user.id, 'selesai_tugas', `sesi_tugas/${s.id}`, null, req.ip);
  res.json({ ok: true, waktu_selesai: now });
});

app.post('/api/sessions/:id/points', requireAuth, (req, res) => {
  const s = db.prepare('SELECT * FROM sesi_tugas WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Sesi tidak ditemukan.' });
  if (s.pengguna_id !== req.user.id && req.user.peran !== 'admin') return res.status(403).json({ error: 'Sesi milik petugas lain.' });
  if (s.status !== 'berjalan') return res.status(400).json({ error: 'Sesi sudah selesai.' });
  const points = Array.isArray(req.body?.points) ? req.body.points : [];
  const assignment = db.prepare('SELECT * FROM penugasan WHERE id = ?').get(s.penugasan_id);
  const wilayah = assignment ? db.prepare('SELECT * FROM wilayah WHERE id=?').get(assignment.wilayah_id) : null;
  const survei = assignment ? db.prepare('SELECT interval_lokasi_detik FROM survei WHERE id=?').get(assignment.survei_id) : null;
  const geometry = wilayah ? JSON.parse(wilayah.geometri) : null;
  const lowBattery = Number(getSetting('baterai_rendah_persen', '15'));
  let accepted = 0;
  let outside = 0;
  for (const p of points.slice(0, 200)) {
    if (p.lat == null || p.lng == null) continue;
    if (p.key && db.prepare('SELECT id FROM log_lokasi WHERE idempotency_key=?').get(p.key)) continue;
    const inside = pointInPolygon(Number(p.lat), Number(p.lng), geometry);
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO log_lokasi (sesi_id,pengguna_id,lat,lng,akurasi_meter,baterai_persen,mock_location,di_dalam_wilayah,direkam_pada,diterima_pada,idempotency_key)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`
    ).run(s.id, s.pengguna_id, Number(p.lat), Number(p.lng), p.akurasi ?? null, p.baterai ?? null,
      p.mock ? 1 : 0, inside ? 1 : 0, p.direkam_pada || now, now, p.key || null);
    accepted++;
    if (!inside) outside++;
    const recentAlert = (jenis) => db.prepare(
      `SELECT id FROM peringatan WHERE sesi_id=? AND jenis=? AND waktu > datetime('now','-30 minutes') LIMIT 1`
    ).get(s.id, jenis);
    if (!inside && !recentAlert('luar_wilayah')) {
      db.prepare(`INSERT INTO peringatan (id,pengguna_id,sesi_id,jenis,keterangan,waktu,status) VALUES (?,?,?,?,?,?,?)`)
        .run(randomUUID(), s.pengguna_id, s.id, 'luar_wilayah', 'Titik lokasi berada di luar batas wilayah penugasan.', now, 'baru');
    }
    if (p.mock && !recentAlert('mock_location')) {
      db.prepare(`INSERT INTO peringatan (id,pengguna_id,sesi_id,jenis,keterangan,waktu,status) VALUES (?,?,?,?,?,?,?)`)
        .run(randomUUID(), s.pengguna_id, s.id, 'mock_location', 'Terdeteksi lokasi palsu (mock location).', now, 'baru');
    }
    if (p.baterai != null && Number(p.baterai) <= lowBattery && !recentAlert('baterai_rendah')) {
      db.prepare(`INSERT INTO peringatan (id,pengguna_id,sesi_id,jenis,keterangan,waktu,status) VALUES (?,?,?,?,?,?,?)`)
        .run(randomUUID(), s.pengguna_id, s.id, 'baterai_rendah', `Baterai perangkat tersisa ${p.baterai}%.`, now, 'baru');
    }
  }
  res.json({
    ok: true, diterima: accepted, di_luar_wilayah: outside,
    interval_detik: Number(survei?.interval_lokasi_detik || getSetting('interval_lokasi_detik', '300')),
  });
});

/* ---------- REPORTS ---------- */
function reportRows(user, month) {
  const scope = scopedIds(user, 'r.pengguna_id');
  const rows = db.prepare(
    `SELECT r.*, p.nama petugas, p.tipe,
      (SELECT GROUP_CONCAT(DISTINCT pm.nama) FROM penugasan a JOIN pengguna pm ON pm.id=a.pml_id
       WHERE a.pengguna_id=r.pengguna_id AND a.status='aktif') pml_nama,
      (SELECT w.kecamatan FROM penugasan a JOIN wilayah w ON w.id=a.wilayah_id
       WHERE a.pengguna_id=r.pengguna_id AND a.status='aktif' ORDER BY a.tanggal_mulai DESC LIMIT 1) kecamatan
     FROM rekap_harian r JOIN pengguna p ON p.id=r.pengguna_id
     WHERE substr(r.tanggal,1,7)=? AND ${scope.sql}
     ORDER BY r.tanggal DESC, p.nama`
  ).all(month, ...scope.params);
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

app.get('/api/reports', requireAuth, (req, res) => {
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  res.json({ bulan: month, ...reportRows(req.user, month) });
});

app.get('/api/reports/export', requireAuth, (req, res) => {
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  const { rows } = reportRows(req.user, month);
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
app.get('/api/audit', requireRole('admin'), (req, res) => {
  const limit = Math.min(500, Number(req.query.limit) || 100);
  const rows = db.prepare(
    `SELECT l.*, p.nama petugas, p.peran FROM log_audit l LEFT JOIN pengguna p ON p.id=l.pengguna_id
     ORDER BY l.waktu DESC LIMIT ?`
  ).all(limit);
  res.json({ log: rows });
});

app.get('/api/settings', requireRole('admin'), (req, res) => {
  res.json({ pengaturan: db.prepare('SELECT * FROM pengaturan ORDER BY kunci').all() });
});

app.put('/api/settings', requireRole('admin'), (req, res) => {
  const items = req.body?.pengaturan;
  if (!Array.isArray(items)) return res.status(400).json({ error: 'Format pengaturan tidak valid.' });
  const upsert = db.prepare(
    `INSERT INTO pengaturan (kunci,nilai,keterangan) VALUES (?,?,?)
     ON CONFLICT(kunci) DO UPDATE SET nilai=excluded.nilai, keterangan=COALESCE(excluded.keterangan, pengaturan.keterangan)`
  );
  for (const it of items) {
    if (!it.kunci) continue;
    upsert.run(it.kunci, String(it.nilai ?? ''), it.keterangan || null);
  }
  audit(req.user.id, 'ubah_pengaturan', 'pengaturan', { jumlah: items.length }, req.ip);
  res.json({ ok: true });
});

app.post('/api/retention/purge', requireRole('admin'), (req, res) => {
  const defaultDays = Math.max(1, Number(req.body?.hari || getSetting('masa_retensi_hari', '180')) || 180);
  const sessions = db.prepare(
    `SELECT s.id, s.waktu_selesai, sv.tanggal_selesai, sv.masa_retensi_hari
     FROM sesi_tugas s
     JOIN penugasan a ON a.id = s.penugasan_id
     JOIN survei sv ON sv.id = a.survei_id
     WHERE s.waktu_selesai IS NOT NULL`
  ).all();
  let removed = 0;
  let sesi = 0;
  for (const row of sessions) {
    // Masa retensi mengikuti pengaturan survei; nilai kosong memakai bawaan sistem.
    const days = Math.max(1, Number(row.masa_retensi_hari) || defaultDays);
    const cutoff = new Date(Date.now() - days * 86400000).toISOString();
    if (String(row.waktu_selesai) >= cutoff) continue;
    if (String(row.tanggal_selesai) >= cutoff.slice(0, 10)) continue;
    removed += db.prepare('DELETE FROM log_lokasi WHERE sesi_id=?').run(row.id).changes;
    sesi++;
  }
  audit(req.user.id, 'hapus_data_retensi', 'log_lokasi', { hari_bawaan: defaultDays, sesi, titik: removed }, req.ip);
  res.json({ ok: true, sesi, titik_dihapus: removed, hari_bawaan: defaultDays });
});

app.post('/api/audit/event', requireAuth, (req, res) => {
  const aksi = String(req.body?.aksi || '').slice(0, 60);
  if (aksi) audit(req.user.id, aksi, req.body?.objek || null, req.body?.detail || null, req.ip);
  res.json({ ok: true });
});

app.get('/api/options', requireAuth, (req, res) => {
  const officers = req.user.peran === 'admin' || req.user.peran === 'pimpinan'
    ? db.prepare("SELECT id,nama,tipe FROM pengguna WHERE peran='pcl' AND aktif=1 ORDER BY nama").all()
    : req.user.peran === 'pml'
      ? db.prepare(
          `SELECT DISTINCT p.id,p.nama,p.tipe FROM pengguna p JOIN penugasan a ON a.pengguna_id=p.id
           WHERE p.peran='pcl' AND p.aktif=1 AND a.pml_id=? ORDER BY p.nama`
        ).all(req.user.id)
      : db.prepare("SELECT id,nama,tipe FROM pengguna WHERE id=?").all(req.user.id);

  const survei = req.user.peran === 'pml'
    ? db.prepare(
        `SELECT DISTINCT sv.id,sv.kode,sv.nama,sv.tanggal_mulai,sv.tanggal_selesai FROM survei sv
         JOIN penugasan a ON a.survei_id=sv.id WHERE a.pml_id=? ORDER BY sv.tanggal_mulai DESC`
      ).all(req.user.id)
    : db.prepare('SELECT id,kode,nama,tanggal_mulai,tanggal_selesai FROM survei ORDER BY tanggal_mulai DESC').all();

  const where = [];
  const params = [];
  if (req.query.survei_id) { where.push('ws.survei_id=?'); params.push(req.query.survei_id); }
  if (req.user.peran === 'pml') {
    where.push('EXISTS (SELECT 1 FROM penugasan a WHERE a.wilayah_id=w.id AND a.pml_id=?)');
    params.push(req.user.id);
  }
  res.json({
    survei,
    wilayah: db.prepare(
      `SELECT w.id,w.kode_wilayah,w.nama,w.desa,w.kecamatan,w.pusat_lat,w.pusat_lng,ws.survei_id
       FROM wilayah w JOIN wilayah_survei ws ON ws.wilayah_id=w.id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY w.kecamatan,w.desa`
    ).all(...params),
    pml: db.prepare("SELECT id,nama FROM pengguna WHERE peran='pml' AND aktif=1 ORDER BY nama").all(),
    petugas: officers,
  });
});

/* ---------- STATIC ---------- */
const dist = join(__dirname, '..', 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(join(dist, 'index.html'));
  });
}

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
});

app.listen(PORT, () => {
  console.log(`TraceSurvei BPS berjalan di http://localhost:${PORT}`);
});
