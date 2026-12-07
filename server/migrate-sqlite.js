/**
 * Salin data dari database SQLite lama (server/data/trace.db) ke Postgres.
 * Jalankan sekali saat pindah ke Supabase/Postgres:
 *
 *   DATABASE_URL=postgres://... node server/migrate-sqlite.js
 *
 * Data yang sudah ada di Postgres tidak ditimpa (ON CONFLICT DO NOTHING).
 */
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, ensureSchema } from './db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const source = process.env.SQLITE_PATH || join(__dirname, 'data', 'trace.db');

const TABLES = [
  ['tim', ['id']],
  ['pengguna', ['id']],
  ['persetujuan_lokasi', ['id']],
  ['survei', ['id']],
  ['wilayah', ['id']],
  ['wilayah_survei', ['wilayah_id']],
  ['penugasan', ['id']],
  ['sesi_tugas', ['id']],
  ['log_lokasi', ['id']],
  ['kunjungan', ['id']],
  ['foto_kunjungan', ['id']],
  ['peringatan', ['id']],
  ['rekap_harian', ['id']],
  ['log_audit', ['id']],
  ['pengaturan', ['kunci']],
  ['sesi_login', ['token']],
];

if (!existsSync(source)) {
  console.error(`Database SQLite tidak ditemukan: ${source}`);
  process.exit(1);
}

const sqlite = new DatabaseSync(source, { readOnly: true });
await ensureSchema();
const client = await pool.connect();
let total = 0;

try {
  await client.query('BEGIN');
  for (const [table] of TABLES) {
    let exists = true;
    try {
      sqlite.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get();
    } catch {
      exists = false;
    }
    if (!exists) continue;

    const cols = sqlite.prepare(`PRAGMA table_info('${table}')`).all().map((c) => c.name);
    const rows = sqlite.prepare(`SELECT ${cols.join(',')} FROM ${table}`).all();
    if (!rows.length) continue;

    const chunk = 200;
    let inserted = 0;
    for (let i = 0; i < rows.length; i += chunk) {
      const part = rows.slice(i, i + chunk);
      const params = [];
      let n = 0;
      const values = part.map((r) => `(${cols.map((c) => `$${++n}`).join(',')})`).join(',');
      for (const r of part) params.push(...cols.map((c) => r[c] ?? null));
      const res = await client.query(
        `INSERT INTO ${table} (${cols.join(',')}) VALUES ${values} ON CONFLICT DO NOTHING`,
        params
      );
      inserted += res.rowCount;
    }
    total += inserted;
    console.log(`${table}: ${rows.length} baris dibaca, ${inserted} dimasukkan`);
  }

  // Selaraskan sequence kolom identity setelah impor data lama.
  for (const [table, col] of [['log_lokasi', 'id'], ['log_audit', 'id']]) {
    await client.query(
      `SELECT setval(pg_get_serial_sequence('${table}','${col}'), COALESCE((SELECT MAX(${col}) FROM ${table}), 1))`
    );
  }

  await client.query('COMMIT');
  console.log(`Selesai. Total ${total} baris dimasukkan.`);
} catch (e) {
  await client.query('ROLLBACK');
  console.error('Migrasi gagal:', e.message);
  process.exitCode = 1;
} finally {
  client.release();
  sqlite.close();
  await pool.end();
}
