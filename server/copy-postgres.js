/**
 * Salin seluruh data dari PostgreSQL sumber (mis. database lokal) ke database
 * tujuan di DATABASE_URL (Supabase). Data yang sudah ada tidak ditimpa.
 *
 *   SOURCE_DATABASE_URL=postgresql://localhost/trace_survei npm run db:copy
 */
import pg from 'pg';
import { ensureSchema, pool as target } from './db.js';

const sourceUrl = process.env.SOURCE_DATABASE_URL;
if (!sourceUrl) {
  console.error('Isi SOURCE_DATABASE_URL, mis. postgresql://localhost/trace_survei');
  process.exit(1);
}

const TABLES = [
  'tim',
  'pengguna',
  'persetujuan_lokasi',
  'survei',
  'wilayah',
  'wilayah_survei',
  'penugasan',
  'sesi_tugas',
  'log_lokasi',
  'kunjungan',
  'foto_kunjungan',
  'peringatan',
  'rekap_harian',
  'log_audit',
  'pengaturan',
  'sesi_login',
];

const source = new pg.Pool({
  connectionString: sourceUrl,
  ssl: /supabase|neon\.tech|render\.com/i.test(sourceUrl) ? { rejectUnauthorized: false } : undefined,
  max: 2,
});

const ident = (name) => `"${name.replace(/"/g, '""')}"`;

async function copyTable(client, table) {
  const { rows: kolom } = await client.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`,
    [table]
  );
  if (!kolom.length) {
    console.log(`${table}: tidak ada di database tujuan, dilewati`);
    return 0;
  }
  const cols = kolom.map((k) => k.column_name);
  const asal = await source.query(`SELECT ${cols.map(ident).join(',')} FROM ${ident(table)}`);
  if (!asal.rows.length) {
    console.log(`${table}: 0 baris`);
    return 0;
  }

  let masuk = 0;
  const chunk = 200;
  for (let i = 0; i < asal.rows.length; i += chunk) {
    const bagian = asal.rows.slice(i, i + chunk);
    const params = [];
    let n = 0;
    const values = bagian
      .map((r) => `(${cols.map((c) => `$${++n}`).join(',')})`)
      .join(',');
    for (const r of bagian) for (const c of cols) params.push(r[c] ?? null);
    const hasil = await client.query(
      `INSERT INTO ${ident(table)} (${cols.map(ident).join(',')}) VALUES ${values} ON CONFLICT DO NOTHING`,
      params
    );
    masuk += hasil.rowCount;
  }
  console.log(`${table}: ${asal.rows.length} dibaca, ${masuk} dimasukkan`);
  return masuk;
}

let total = 0;
const client = await target.connect();
try {
  await ensureSchema();
  await client.query('BEGIN');
  for (const table of TABLES) total += await copyTable(client, table);

  for (const [table, col] of [['log_lokasi', 'id'], ['log_audit', 'id']]) {
    await client.query(
      `SELECT setval(pg_get_serial_sequence('${table}','${col}'), COALESCE((SELECT MAX(${col}) FROM ${table}), 1))`
    );
  }
  await client.query('COMMIT');
  console.log(`Selesai: ${total} baris baru masuk ke Supabase.`);
} catch (e) {
  await client.query('ROLLBACK');
  console.error('Gagal menyalin data:', e.message);
  process.exitCode = 1;
} finally {
  client.release();
  await source.end();
  await target.end();
}
