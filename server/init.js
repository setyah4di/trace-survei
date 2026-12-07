/**
 * Siapkan database Supabase untuk deploy Vercel:
 *
 *   DATABASE_URL=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run db:init
 *
 * - membuat semua tabel bila belum ada
 * - membuat bucket penyimpanan foto (privat)
 * - opsional mengisi data demo: tambahkan --seed
 */
import { ensureSchema, one, pool } from './db.js';
import { seedDatabase } from './seed.js';

const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
const BUCKET = process.env.SUPABASE_BUCKET || 'foto-kunjungan';

function infoDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url) return 'PostgreSQL lokal (default)';
  try {
    const u = new URL(url);
    return `${u.hostname}${u.port ? `:${u.port}` : ''}${u.pathname}`;
  } catch {
    return 'DATABASE_URL (tidak dapat dibaca)';
  }
}

async function pastikanBucket() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.warn('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY kosong: foto akan disimpan lokal (tidak cocok untuk Vercel).');
    return;
  }
  const res = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }),
  });
  if (res.ok) {
    console.log(`Bucket "${BUCKET}" dibuat (privat).`);
    return;
  }
  const teks = await res.text();
  if (res.status === 409 || /already exists|duplicate/i.test(teks)) {
    console.log(`Bucket "${BUCKET}" sudah ada.`);
    return;
  }
  throw new Error(`Gagal membuat bucket: ${res.status} ${teks.slice(0, 200)}`);
}

try {
  console.log(`Database: ${infoDatabase()}`);
  await ensureSchema();
  console.log('Tabel siap.');

  const sebelum = await one('SELECT COUNT(*) c FROM pengguna');
  if (process.argv.includes('--seed')) {
    if (sebelum.c === 0) {
      await seedDatabase();
      console.log('Data demo diisi.');
    } else {
      console.log(`Data demo dilewati: sudah ada ${sebelum.c} pengguna.`);
    }
  } else if (sebelum.c === 0) {
    console.log('Database masih kosong. Jalankan ulang dengan --seed untuk data demo, atau impor dari SQLite: npm run db:migrate');
  }

  await pastikanBucket();

  const [jumlah, s, w, a, k] = await Promise.all([
    one('SELECT COUNT(*) c FROM pengguna'),
    one('SELECT COUNT(*) c FROM survei'),
    one('SELECT COUNT(*) c FROM wilayah'),
    one('SELECT COUNT(*) c FROM penugasan'),
    one('SELECT COUNT(*) c FROM kunjungan'),
  ]);
  console.log(`Isi database: ${jumlah.c} pengguna, ${s.c} survei, ${w.c} wilayah, ${a.c} penugasan, ${k.c} kunjungan.`);
  console.log('Selesai. Sekarang deploy ke Vercel atau jalankan npm start.');
} catch (e) {
  console.error('Gagal menyiapkan database:', e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
