import { randomUUID } from 'node:crypto';
import { all, one, exec, run, pool, ensureSchema } from './db.js';
import { hashPassword } from './auth.js';
import { circlePolygon, haversine, offsetPoint } from './geo.js';

const PASSWORD = 'Bps2026!';

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261204);
const between = (min, max) => min + rnd() * (max - min);

function localDay(offsetDays = 0, hour = 12, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(hour, minute, 0, 0);
  return d;
}
const dayKey = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const iso = (d) => d.toISOString();

/**
 * Menghitung ulang rekap harian. Bila penggunaId diberikan, hanya data petugas
 * tersebut yang dihitung ulang agar tidak membebani database setiap kunjungan.
 */
export async function recomputeRekap(penggunaId = null) {
  if (penggunaId) {
    await run('DELETE FROM rekap_harian WHERE pengguna_id = ?', [penggunaId]);
  } else {
    await exec('DELETE FROM rekap_harian');
  }
  const sessions = penggunaId
    ? await all('SELECT * FROM sesi_tugas WHERE pengguna_id = ?', [penggunaId])
    : await all('SELECT * FROM sesi_tugas');
  for (const s of sessions) {
    const start = new Date(s.waktu_mulai);
    const end = s.waktu_selesai ? new Date(s.waktu_selesai) : new Date();
    const key = dayKey(start);
    const logs = await all('SELECT * FROM log_lokasi WHERE sesi_id = ? ORDER BY direkam_pada', [s.id]);
    let dist = 0;
    for (let i = 1; i < logs.length; i++) {
      dist += haversine(logs[i - 1].lat, logs[i - 1].lng, logs[i].lat, logs[i].lng);
    }
    const visits = (await one('SELECT COUNT(*) c FROM kunjungan WHERE sesi_id = ?', [s.id])).c;
    const duration = Math.max(0, Math.round((end - start) / 60000));
    await run(
      `INSERT INTO rekap_harian
        (id,pengguna_id,tanggal,jam_mulai,jam_selesai,jumlah_kunjungan,jarak_tempuh_km,durasi_aktif_menit)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT (pengguna_id,tanggal) DO UPDATE SET
         jam_mulai=excluded.jam_mulai, jam_selesai=excluded.jam_selesai,
         jumlah_kunjungan=excluded.jumlah_kunjungan, jarak_tempuh_km=excluded.jarak_tempuh_km,
         durasi_aktif_menit=excluded.durasi_aktif_menit`,
      [
        randomUUID(), s.pengguna_id, key,
        start.toTimeString().slice(0, 5),
        s.waktu_selesai ? end.toTimeString().slice(0, 5) : null,
        visits, Number((dist / 1000).toFixed(2)), duration,
      ]
    );
  }
}

async function insertMany(client, table, cols, rows, chunk = 200) {
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const params = [];
    let n = 0;
    const values = part.map((r) => `(${r.map(() => `$${++n}`).join(',')})`).join(',');
    for (const r of part) params.push(...r);
    await client.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${values}`, params);
  }
}

export async function seedDatabase() {
  await ensureSchema();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      DELETE FROM foto_kunjungan; DELETE FROM kunjungan; DELETE FROM peringatan;
      DELETE FROM log_lokasi; DELETE FROM sesi_tugas; DELETE FROM rekap_harian;
      DELETE FROM penugasan; DELETE FROM persetujuan_lokasi; DELETE FROM wilayah_survei; DELETE FROM wilayah;
      DELETE FROM survei; DELETE FROM log_audit; DELETE FROM sesi_login;
      DELETE FROM pengguna; DELETE FROM tim; DELETE FROM pengaturan;
    `);

    const nowIso = new Date().toISOString();
    const hash = hashPassword(PASSWORD);

    const users = [
      ['u-admin', '198501012010011001', 'Admin Sistem BPS', 'admin@bps.go.id', '0812-7000-0001', 'pegawai', 'admin', null],
      ['u-pimpinan', '197801012003121002', 'Drs. H. Ahmad Fauzi, M.Si', 'pimpinan@bps.go.id', '0812-7000-0002', 'pegawai', 'pimpinan', null],
      ['u-pml1', '198703152012022003', 'Rina Marlina, S.ST', 'rina@bps.go.id', '0812-7000-0003', 'pegawai', 'pml', null],
      ['u-pml2', '198811202014031004', 'Budi Santoso, S.Si', 'budi@bps.go.id', '0812-7000-0004', 'pegawai', 'pml', null],
      ['u-andi', '199205102019011005', 'Andi Pratama', 'andi@bps.go.id', '0812-7000-0005', 'pegawai', 'pcl', null],
      ['u-siti', '199408222020122006', 'Siti Nurhaliza, A.Md', 'siti@bps.go.id', '0812-7000-0006', 'pegawai', 'pcl', null],
      ['u-joko', 'MTR-2024-0117', 'Joko Susilo', 'joko@mitra.bps.go.id', '0812-7000-0007', 'mitra', 'pcl', null],
      ['u-rizki', '199610052021011008', 'Muhammad Rizki', 'rizki@bps.go.id', '0812-7000-0008', 'pegawai', 'pcl', null],
      ['u-dewi', '199712182022032009', 'Dewi Lestari, S.Stat', 'dewi@bps.go.id', '0812-7000-0009', 'pegawai', 'pcl', null],
      ['u-aisyah', 'MTR-2024-0121', 'Nur Aisyah', 'aisyah@mitra.bps.go.id', '0812-7000-0010', 'mitra', 'pcl', null],
      ['u-fajar', 'MTR-2025-0144', 'Fajar Nugroho', 'fajar@mitra.bps.go.id', '0812-7000-0011', 'mitra', 'pcl', null],
    ];
    await insertMany(client, 'pengguna',
      ['id', 'nip_atau_id_mitra', 'nama', 'email', 'no_hp', 'tipe', 'peran', 'tim_id', 'aktif', 'password_hash', 'dibuat_pada'],
      users.map((u) => [...u, 1, hash, nowIso]));

    const consents = users
      .filter((x) => x[6] === 'pcl' && x[0] !== 'u-fajar')
      .map((u) => [randomUUID(), u[0], '1.0', iso(localDay(-20, 9)), '2027-03-31', u[5] === 'mitra' ? 'SPK-Mitra-2026.pdf' : null]);
    await insertMany(client, 'persetujuan_lokasi',
      ['id', 'pengguna_id', 'versi_pernyataan', 'disetujui_pada', 'berlaku_sampai', 'berkas_bukti'], consents);

    const surveys = [
      ['s-1', 'SV2026-01', 'Sensus Ekonomi 2026', '2026-11-01', '2026-12-31', '00:00', '23:59', 300, 180],
      ['s-2', 'SV2026-02', 'Survei Harga Konsumen Desember 2026', '2026-12-01', '2026-12-20', '00:00', '23:59', 600, 365],
    ];
    await insertMany(client, 'survei',
      ['id', 'kode', 'nama', 'tanggal_mulai', 'tanggal_selesai', 'jam_tugas_mulai', 'jam_tugas_selesai', 'interval_lokasi_detik', 'masa_retensi_hari'],
      surveys);

    const regions = [
      ['w-1', 's-1', '1506022003', 'Tungkal I', 'Tungkal Ilir', 'Tungkal I', -0.829398, 103.522563, 800],
      ['w-2', 's-1', '1506021007', 'Tungkal II', 'Tungkal Ilir', 'Tungkal II', -0.837079, 103.490633, 750],
      ['w-3', 's-1', '1506020001', 'Parit Muko Awo', 'Tungkal Ilir', 'Parit Muko Awo', -0.8075, 103.456, 900],
      ['w-4', 's-2', '1506100001', 'Teluk Pulai Raya', 'Seberang Kota', 'Teluk Pulai Raya', -0.781, 103.512, 1200],
      ['w-5', 's-2', '1506040001', 'Sungai Terap', 'Betara', 'Sungai Terap', -0.7745, 103.498, 1100],
      ['w-6', 's-2', '1506110001', 'Bram Itam Kiri', 'Bram Itam', 'Bram Itam Kiri', -0.856, 103.393, 1500],
      ['w-7', 's-2', '1506030001', 'Parit Pudin', 'Pengabuan', 'Parit Pudin', -0.846, 103.405, 900],
    ];
    await insertMany(client, 'wilayah',
      ['id', 'kode_wilayah', 'nama', 'kecamatan', 'desa', 'geometri', 'pusat_lat', 'pusat_lng'],
      regions.map(([id, , kode, nama, kec, desa, lat, lng, r]) => [id, kode, nama, kec, desa, JSON.stringify(circlePolygon(lat, lng, r)), lat, lng]));
    await insertMany(client, 'wilayah_survei',
      ['wilayah_id', 'survei_id', 'dibuat_pada'],
      regions.map(([id, surveiId]) => [id, surveiId, nowIso]));

    const assignments = [
      ['a-1', 's-1', 'u-andi', 'w-1', 'u-pml1', 5, '2026-11-01', '2026-12-31', 'aktif'],
      ['a-2', 's-1', 'u-siti', 'w-2', 'u-pml1', 4, '2026-11-01', '2026-12-31', 'aktif'],
      ['a-3', 's-1', 'u-joko', 'w-3', 'u-pml1', 4, '2026-11-01', '2026-12-31', 'aktif'],
      ['a-4', 's-1', 'u-rizki', 'w-4', 'u-pml2', 4, '2026-11-01', '2026-12-31', 'aktif'],
      ['a-5', 's-1', 'u-dewi', 'w-5', 'u-pml2', 4, '2026-11-01', '2026-12-31', 'aktif'],
      ['a-6', 's-1', 'u-aisyah', 'w-6', 'u-pml2', 4, '2026-11-01', '2026-12-31', 'aktif'],
      ['a-7', 's-2', 'u-andi', 'w-7', 'u-pml1', 10, '2026-12-01', '2026-12-20', 'aktif'],
    ];
    await insertMany(client, 'penugasan',
      ['id', 'survei_id', 'pengguna_id', 'wilayah_id', 'pml_id', 'target_responden', 'tanggal_mulai', 'tanggal_selesai', 'status', 'dibuat_pada'],
      assignments.map((a) => [...a, nowIso]));

    const officers = ['u-andi', 'u-siti', 'u-joko', 'u-rizki', 'u-dewi', 'u-aisyah'];
    const assignOf = {
      'u-andi': 'a-1', 'u-siti': 'a-2', 'u-joko': 'a-3',
      'u-rizki': 'a-4', 'u-dewi': 'a-5', 'u-aisyah': 'a-6',
    };
    const regionOf = {
      'u-andi': regions[0], 'u-siti': regions[1], 'u-joko': regions[2],
      'u-rizki': regions[3], 'u-dewi': regions[4], 'u-aisyah': regions[5],
    };
    const targets = {
      'w-1': ['Warung Sederhana', 'Toko Bangunan Cahaya', 'Kios Bu Sari', 'Bengkel Motor Jaya', 'Apotek Sehat'],
      'w-2': ['UD Maju Bersama', 'Warung Kopi Hitam', 'Salon Ayu', 'Toko Kelontong Pak Ali'],
      'w-3': ['CV Sumber Rejeki', 'Warung Makan Padang', 'Penginapan Melati', 'Toko Sepatu Baru'],
      'w-4': ['Koperasi Tani Makmur', 'Warung Bu Yati', 'Toko Obat Desa', 'Bengkel Las Mandiri'],
      'w-5': ['UD Sungai Terap', 'Kios Ibu Ani', 'Warung Nasi Kuning', 'Toko Pancing'],
      'w-6': ['UD Bram Itam Jaya', 'Warung Pak Hasan', 'Toko Tani Subur', 'Bengkel Traktor'],
    };

    const sessionRows = [];
    const logRows = [];
    const visitRows = [];
    const alertRows = [];

    const activeToday = new Set(['u-andi', 'u-rizki', 'u-joko']);
    let visitSeq = 1;

    for (const officer of officers) {
      const region = regionOf[officer];
      const [wId, , , , , , lat, lng, radius] = region;
      for (let dayOffset = -8; dayOffset <= 0; dayOffset++) {
        const day = localDay(dayOffset, 8, 0);
        if (day.getDay() === 0 && dayOffset !== 0) continue; // Minggu libur, kecuali hari ini
        if (dayOffset < 0 && rnd() < 0.18) continue;

        const isToday = dayOffset === 0;
        const isActive = isToday && activeToday.has(officer);
        const start = isToday
          ? isActive
            ? new Date(Date.now() - 2.6 * 3600 * 1000)
            : new Date(Date.now() - 5.2 * 3600 * 1000)
          : localDay(dayOffset, 8, Math.floor(between(5, 40)));
        const end = isActive
          ? null
          : isToday
            ? new Date(Date.now() - 0.7 * 3600 * 1000)
            : localDay(dayOffset, 15, Math.floor(between(20, 55)));

        const sessionId = `ses-${officer}-${dayKey(day)}`;
        const device = officer === 'u-joko' || officer === 'u-aisyah'
          ? 'Android 14 · Redmi Note 12'
          : 'Android 15 · Samsung A55';
        sessionRows.push([
          sessionId, officer, assignOf[officer], iso(start), end ? iso(end) : null,
          device, '1.0.0', isActive ? 'berjalan' : 'selesai',
        ]);

        const totalMs = (end || new Date()) - start;
        const steps = Math.max(14, Math.floor(totalMs / (9 * 60 * 1000)));
        let bearing = between(0, 360);
        let pLat = lat + between(-0.25, 0.25) * (radius / 111320);
        let pLng = lng + between(-0.25, 0.25) * (radius / (111320 * Math.cos((lat * Math.PI) / 180)));
        const points = [];
        for (let i = 0; i <= steps; i++) {
          const t = new Date(start.getTime() + (totalMs * i) / steps);
          bearing += between(-55, 55);
          const stepM = between(35, 90);
          [pLat, pLng] = offsetPoint(pLat, pLng, stepM, bearing);
          // tarik kembali ke dalam wilayah agar rute realistis
          const drift = haversine(lat, lng, pLat, pLng);
          if (drift > radius * 0.82) {
            const back = Math.atan2(lng - pLng, lat - pLat) * (180 / Math.PI);
            [pLat, pLng] = offsetPoint(pLat, pLng, stepM * 2.2, back);
          }
          points.push({ t, lat: pLat, lng: pLng });
        }

        const outsideIndex = officer === 'u-andi' && dayOffset === 0 ? Math.floor(points.length * 0.55) : -1;
        points.forEach((p, i) => {
          let pLatFinal = p.lat;
          let pLngFinal = p.lng;
          let inside = 1;
          if (i === outsideIndex) {
            [pLatFinal, pLngFinal] = offsetPoint(lat, lng, radius * 1.35, 40);
            inside = 0;
          }
          const battery = Math.max(8, Math.round(96 - (i / points.length) * 46 - between(0, 6)));
          logRows.push([
            sessionId, officer, pLatFinal, pLngFinal, Number(between(5, 28).toFixed(1)), battery,
            0, inside, iso(p.t), iso(new Date(p.t.getTime() + between(2, 40) * 1000)),
          ]);
        });

        const nVisits = Math.min(points.length - 2, Math.floor(between(2, 6)));
        for (let v = 0; v < nVisits; v++) {
          const idx = Math.floor(((v + 1) / (nVisits + 1)) * points.length);
          const p = points[idx];
          const status = rnd() < 0.72 ? 'berhasil' : rnd() < 0.6 ? 'tidak_ditemui' : 'menolak';
          const name = targets[wId][v % targets[wId].length];
          const verified = !isActive && dayOffset < 0 && rnd() < 0.55;
          visitRows.push([
            `v-${visitSeq}`, sessionId, officer, assignOf[officer],
            `T-${String(visitSeq).padStart(4, '0')}`, name, p.lat, p.lng, status,
            status === 'berhasil' ? 'Pendataan selesai, responden kooperatif.'
              : status === 'tidak_ditemui' ? 'Rumah/kios tutup, akan dikunjungi ulang.'
              : 'Responden menolak memberikan data.',
            iso(new Date(p.t.getTime() + 4 * 60000)),
            verified ? 'u-pml1' : null, verified ? iso(new Date(p.t.getTime() + 3600000)) : null,
          ]);
          visitSeq++;
        }

        if (isActive && officer === 'u-andi') {
          alertRows.push([
            'al-1', officer, sessionId, 'luar_wilayah',
            'Titik lokasi berada ±420 m di luar batas SLS Kelurahan Tungkal I.',
            iso(new Date(Date.now() - 25 * 60000)), 'baru', null, null,
          ]);
        }
      }
    }

    const extraAlerts = [
      ['al-2', 'u-dewi', 'ses-u-dewi-' + dayKey(localDay(0)), 'tanpa_data',
        'Tidak ada titik lokasi masuk lebih dari 30 menit saat sesi berjalan.',
        iso(new Date(Date.now() - 70 * 60000)), 'ditindaklanjuti', 'u-pml2',
        'Sudah dihubungi, petugas sedang di area tanpa sinyal.'],
      ['al-3', 'u-aisyah', 'ses-u-aisyah-' + dayKey(localDay(0)), 'gps_mati',
        'GPS perangkat dimatikan saat tugas aktif.',
        iso(new Date(Date.now() - 40 * 60000)), 'baru', null, null],
      ['al-4', 'u-rizki', 'ses-u-rizki-' + dayKey(localDay(0)), 'mock_location',
        'Terdeteksi aplikasi lokasi palsu pada perangkat.',
        iso(new Date(Date.now() - 95 * 60000)), 'selesai', 'u-pml2',
        'Petugas mematikan aplikasi pihak ketiga, pelacakan normal kembali.'],
      ['al-5', 'u-joko', 'ses-u-joko-' + dayKey(localDay(0)), 'baterai_rendah',
        'Baterai perangkat tersisa 12%.',
        iso(new Date(Date.now() - 15 * 60000)), 'baru', null, null],
      ['al-6', 'u-siti', 'ses-u-siti-' + dayKey(localDay(-1)), 'luar_wilayah',
        'Titik lokasi di luar wilayah penugasan saat perjalanan pulang.',
        iso(localDay(-1, 16, 10)), 'selesai', 'u-pml1',
        'Dikonfirmasi pulang ke kantor, bukan kunjungan.'],
    ];
    const sessionIds = new Set(sessionRows.map((r) => r[0]));
    alertRows.push(...extraAlerts.filter((a) => sessionIds.has(a[2])));

    await insertMany(client, 'sesi_tugas',
      ['id', 'pengguna_id', 'penugasan_id', 'waktu_mulai', 'waktu_selesai', 'perangkat', 'versi_aplikasi', 'status'],
      sessionRows);
    await insertMany(client, 'log_lokasi',
      ['sesi_id', 'pengguna_id', 'lat', 'lng', 'akurasi_meter', 'baterai_persen', 'mock_location', 'di_dalam_wilayah', 'direkam_pada', 'diterima_pada'],
      logRows);
    await insertMany(client, 'kunjungan',
      ['id', 'sesi_id', 'pengguna_id', 'penugasan_id', 'kode_target', 'nama_target', 'lat', 'lng', 'status_kunjungan', 'catatan', 'waktu_checkin', 'diverifikasi_oleh', 'diverifikasi_pada'],
      visitRows);
    await insertMany(client, 'peringatan',
      ['id', 'pengguna_id', 'sesi_id', 'jenis', 'keterangan', 'waktu', 'status', 'ditangani_oleh', 'catatan_tindak_lanjut'],
      alertRows);

    const settings = [
      ['ambang_tanpa_data_menit', '30', 'Batas menit tanpa titik lokasi sebelum peringatan dibuat'],
      ['interval_lokasi_detik', '300', 'Interval pengiriman lokasi bawaan (detik)'],
      ['baterai_rendah_persen', '15', 'Ambang baterai rendah (%)'],
      ['radius_toleransi_meter', '100', 'Toleransi geofence di luar batas wilayah (meter)'],
      ['versi_pernyataan', '1.0', 'Versi teks persetujuan penggunaan data lokasi'],
      ['masa_retensi_hari', '180', 'Masa simpan data lokasi setelah survei selesai'],
    ];
    await insertMany(client, 'pengaturan', ['kunci', 'nilai', 'keterangan'], settings);

    const audits = [
      ['u-admin', 'buat_akun', 'pengguna/u-fajar', { nama: 'Fajar Nugroho', peran: 'pcl' }, localDay(-2, 10, 12)],
      ['u-admin', 'buat_penugasan', 'penugasan/a-6', { petugas: 'Nur Aisyah', wilayah: 'Bram Itam Kiri' }, localDay(-2, 10, 30)],
      ['u-pml1', 'lihat_peta', 'peta_langsung', { tim: 'Tim Tungkal Ilir' }, localDay(-1, 9, 5)],
      ['u-pml2', 'verifikasi_kunjungan', 'kunjungan/v-3', { status: 'berhasil' }, localDay(-1, 14, 20)],
      ['u-pimpinan', 'ekspor_laporan', 'rekap_harian', { periode: dayKey(localDay(-1)).slice(0, 7) }, localDay(-1, 16, 45)],
      ['u-admin', 'ubah_pengaturan', 'pengaturan/ambang_tanpa_data_menit', { dari: '45', ke: '30' }, localDay(-3, 11, 0)],
    ];
    await insertMany(client, 'log_audit',
      ['pengguna_id', 'aksi', 'objek', 'detail', 'alamat_ip', 'waktu'],
      audits.map((a) => [a[0], a[1], a[2], JSON.stringify(a[3]), '127.0.0.1', iso(a[4])]));

    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }

  await recomputeRekap();
  console.log('Seed selesai:', {
    pengguna: await one('SELECT COUNT(*) c FROM pengguna').then((r) => r.c),
    survei: await one('SELECT COUNT(*) c FROM survei').then((r) => r.c),
    wilayah: await one('SELECT COUNT(*) c FROM wilayah').then((r) => r.c),
    sesi: await one('SELECT COUNT(*) c FROM sesi_tugas').then((r) => r.c),
    log_lokasi: await one('SELECT COUNT(*) c FROM log_lokasi').then((r) => r.c),
    kunjungan: await one('SELECT COUNT(*) c FROM kunjungan').then((r) => r.c),
    peringatan: await one('SELECT COUNT(*) c FROM peringatan').then((r) => r.c),
  });
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  seedDatabase()
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
