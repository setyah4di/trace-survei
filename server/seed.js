import { randomUUID } from 'node:crypto';
import { all, one, exec, run, pool, ensureSchema } from './db.js';
import { hashPassword } from './auth.js';
import { circlePolygon, haversine, offsetPoint } from './geo.js';

const PASSWORD = 'Bps2026!';

/**
 * Skenario data: Pemutakhiran SPKRT (Survei Pola Konsumsi Rumah Tangga)
 * Kabupaten Tanjung Jabung Barat, Provinsi Jambi, 5–30 Desember 2026.
 *
 * Daftar PCL, PML, dan SLS mengikuti berkas
 * "Daftar PCL, PML, dan SLS SPKRT 2027" (63 baris penugasan).
 */

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261205);
const between = (min, max) => min + rnd() * (max - min);

const dayKey = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const iso = (d) => d.toISOString();

const SURVEI = {
  id: 's-spkrt-2026-12',
  kode: 'SPKRT-2026/12',
  nama: 'Pemutakhiran SPKRT (Survei Pola Konsumsi Rumah Tangga) Desember 2026',
  mulai: '2026-12-05',
  selesai: '2026-12-30',
};

/* PCL | PML | Kecamatan | Desa/Kelurahan | SLS */
const BARIS = [
  ['RETNO EVRI YUNITA', 'KMS Rizki', 'TUNGKAL ULU', 'KUALA DASAL', 'RT 003 DUSUN 1'],
  ['Novi apriani', 'KMS Rizki', 'TUNGKAL ULU', 'KUALA DASAL', 'RT 005 DUSUN 2'],
  ['Arni Yannur', 'Sanusi', 'TUNGKAL ULU', 'PELABUHAN DAGANG', 'RT 002'],
  ['RONI JUMRONI', 'Robin', 'MERLUNG', 'TANJUNG BENANAK', 'RT 003 DUSUN 1'],
  ['RAUDATUL JANNAH', 'Robin', 'MERLUNG', 'MERLUNG', 'RT 003 DUSUN 1'],
  ['Siti Makiyah', 'Igo Wilanda', 'MERLUNG', 'MERLUNG', 'RT 004 DUSUN 2'],
  ['Agus Trianto', 'JULIANDRI', 'BATANG ASAM', 'KAMPUNG BARU', 'RT 010 DUSUN II'],
  ['Ayu rahayu', 'JULIANDRI', 'BATANG ASAM', 'TANJUNG BOJO', 'RT 07 DUSUN 1'],
  ['Yetsi mardiastuti', 'SANDIKA S', 'BATANG ASAM', 'DUSUN KEBON', 'RT 03'],
  ['Siti Maemunah', 'SANDIKA S', 'BATANG ASAM', 'SUBAN', 'RT 04 DUSUN 1'],
  ['Ella Yolanda', 'JULIYANTO', 'BATANG ASAM', 'SUBAN', 'RT 06 DUSUN 1'],
  ['WIRDATUL AWALIYAH HARYANI', 'Ihsan Adhitia Rahman', 'BATANG ASAM', 'SRI AGUNG', 'RT 05 DUSUN 1'],
  ['Mia Saputri', 'Ihsan Adhitia Rahman', 'BATANG ASAM', 'SRI AGUNG', 'RT 12 DUSUN 3'],
  ['Endang Kaswati', 'JULIYANTO', 'BATANG ASAM', 'RAWA MEDANG', 'RT 012 DUSUN 4'],
  ['Pangestu', 'ISKANDAR MUDA', 'TEBING TINGGI', 'PURWODADI', 'RT 012 DUSUN 001'],
  ['TAMIYA AGUSTINA', 'WIWIT ARDIANTO', 'TEBING TINGGI', 'PURWODADI', 'RT 009 DUSUN 002'],
  ['Ahmad Surya Irawan', 'ISKANDAR MUDA', 'TEBING TINGGI', 'SUKADAMAI', 'RT 016 DUSUN 005'],
  ['Al Mubarrak', 'SYARIFAH', 'TEBING TINGGI', 'TEBING TINGGI', 'RT 005'],
  ['Nafasya Chaira Maidipa', 'SYARIFAH', 'TEBING TINGGI', 'TEBING TINGGI', 'RT 016'],
  ['YAYUK SULISTIAWATI', 'WIWIT ARDIANTO', 'TEBING TINGGI', 'DATARAN KEMPAS', 'RT 010 DUSUN 003'],
  ['RIZKY DIMAS SYAH', 'Toharun', 'TEBING TINGGI', 'TALANG MAKMUR', 'RT 008 DUSUN 02'],
  ['HARYO SUSENO', 'AHMAD BUDAIRI', 'RENAH MENDALUH', 'CINTA DAMAI', 'RT 004 DUSUN I'],
  ['Sholikhul hadi', 'AHMAD BUDAIRI', 'RENAH MENDALUH', 'LAMPISI', 'RT 014 DUSUN 003'],
  ['RHEFY DIAN BRILLIAN', 'RONI', 'RENAH MENDALUH', 'PULAU PAUH', 'RT 009 DUSUN II'],
  ['Tri Susanti', 'Buhari', 'MUARA PAPALIK', 'PEMATANG BALAM', 'RT 002 DUSUN I'],
  ['Nur Ajizah', 'LERMAN MASTER T.', 'MUARA PAPALIK', 'RANTAU BADAK LAMO', 'RT 002 DUSUN I'],
  ['Kamaria Ulpa', 'LERMAN MASTER T.', 'MUARA PAPALIK', 'RANTAU BADAK LAMO', 'RT 005 DUSUN II'],
  ['Fitri hariyati', 'MISARI', 'PENGABUAN', 'TELUK NILAU', 'RT 001'],
  ['ROSANTI', 'Igo Wilanda', 'PENGABUAN', 'PARIT PUDIN', 'RT 002 DUSUN PUDIN'],
  ['YUNUS', 'Iwan Fachruddin', 'PENGABUAN', 'SUNGAI PAMPANG', 'RT 006 DUSUN MEKAR'],
  ['Khairullah', 'MISARI', 'PENGABUAN', 'SUNGAI BAUNG', 'RT 005 DUSUN BERINGIN'],
  ['Khayatul khasanah', 'Iwan Fachruddin', 'PENGABUAN', 'PASAR SENIN', 'RT 010 DUSUN MAKMUR'],
  ['Saiful Anwar', 'Joni Wahyudi', 'SENYERANG', 'SENYERANG', 'RT 010 DUSUN MAKMUR'],
  ['Sofian', 'Joni Wahyudi', 'SENYERANG', 'SUNGAI LANDAK', 'RT 002 DUSUN MEKAR'],
  ['Astri Maryani', 'Muhammad Yusra Yusuf', 'TUNGKAL ILIR', 'TUNGKAL HARAPAN', 'RT 005'],
  ['Yeni Afrila', 'Muhammad Yusra Yusuf', 'TUNGKAL ILIR', 'TUNGKAL HARAPAN', 'RT 022'],
  ['HARDIAN SUSANTO', 'Puput Budi Aji', 'TUNGKAL ILIR', 'TUNGKAL IV KOTA', 'RT 018'],
  ['Fadilatul Auliya', 'Gahara Haerani', 'TUNGKAL ILIR', 'TUNGKAL III', 'RT 003'],
  ['JUMSINAH', 'Rafi Hakiim Syah', 'TUNGKAL ILIR', 'TUNGKAL II', 'RT 04'],
  ['Muhamad Hendrico Rizki Darmawan', 'Adinda Izzata Fikrat', 'TUNGKAL ILIR', 'TUNGKAL II', 'RT 10'],
  ['Muhammad Nazmi', 'Rahmawati', 'TUNGKAL ILIR', 'TUNGKAL I', 'RT 11 DUSUN JELITA'],
  ['Nurlela Wati', 'Buhari', 'TUNGKAL ILIR', 'SUNGAI NIBUNG', 'RT 007'],
  ['Erni Erawati', 'Sanusi', 'TUNGKAL ILIR', 'SUNGAI NIBUNG', 'RT 009'],
  ['Rosdiana', 'Deborani Siagian', 'TUNGKAL ILIR', 'PATUNAS', 'RT 001'],
  ['Dimas Prabowo', 'Deborani Siagian', 'TUNGKAL ILIR', 'PATUNAS', 'RT 003'],
  ['Yessy Husnul Khatimah', 'Adinda Izzata Fikrat', 'TUNGKAL ILIR', 'PATUNAS', 'RT 010'],
  ['Tri Puji Lestari', 'Novia Dian Ariyani', 'TUNGKAL ILIR', 'PATUNAS', 'RT 021'],
  ['MUHAMMAD FADLI', 'Novia Dian Ariyani', 'TUNGKAL ILIR', 'KAMPUNG NELAYAN', 'RT 008'],
  ['AHMAD NOVA HARIYANTO', 'Putri Dwi Cahyaningrum', 'BRAM ITAM', 'BRAM ITAM KANAN', 'RT 12 DUSUN SUKA'],
  ['SUDIRMAN', 'Putri Dwi Cahyaningrum', 'BRAM ITAM', 'PEMBENGIS', 'RT 012 DUSUN TUA'],
  ['MEI YUNIDA NUR FITRI', 'Apni Trisnawati', 'BRAM ITAM', 'JATI EMAS', 'RT 02 DUSUN TELADAN'],
  ['Resti mardayati', 'Apni Trisnawati', 'BRAM ITAM', 'BRAM ITAM RAYA', 'RT 016 DUSUN BUMI SUCI'],
  ['M. Syahir', 'Puput Budi Aji', 'SEBERANG KOTA', 'HARAPAN JAYA', 'RT 003 DUSUN KARYA'],
  ['Miftahul aulia', 'Setya Hadi Nugroho', 'BETARA', 'PEMATANG LUMUT', 'RT 011 DUSUN PASAR'],
  ['Fitri Ramadani', 'Rafi Hakiim Syah', 'BETARA', 'SERDANG JAYA', 'RT 008 DUSUN PASAR'],
  ['Irma yanti', 'Bagus Ansori', 'BETARA', 'MEKAR JAYA', 'RT 003'],
  ['Apriliani Kartika Candra', 'Setya Hadi Nugroho', 'BETARA', 'TERJUN GAJAH', 'RT 006 DUSUN SIMPANG'],
  ['Nur Azizah', 'Muhammad hardi', 'BETARA', 'PEMATANG BULUH', 'RT 001 DUSUN DUSUN'],
  ['Fera Jayanti', 'Bagus Ansori', 'BETARA', 'TELUK KULBI', 'RT 009 DUSUN WARGA'],
  ['Siti Amanatul K.', 'Muhammad hardi', 'BETARA', 'BUNGA TANJUNG', 'RT 003 DUSUN HARAPAN'],
  ['Susi rahayu', 'Gahara Haerani', 'BETARA', 'BUNGA TANJUNG', 'RT 012 DUSUN TRI JAYA'],
  ['Razli', 'Rahmawati', 'KUALA BETARA', 'BETARA KIRI', 'RT 005'],
  ['M. HABIBI', 'Toharun', 'KUALA BETARA', 'BETARA KANAN', 'RT 002 DUSUN PONCO'],
];

/* Titik pusat desa/kelurahan (hasil pencarian OpenStreetMap, dibulatkan). */
const KOORDINAT = {
  'TUNGKAL ULU|KUALA DASAL': [-1.1744, 103.1294],
  'TUNGKAL ULU|PELABUHAN DAGANG': [-1.1446, 103.0842],
  'MERLUNG|TANJUNG BENANAK': [-1.3449, 102.9717],
  'MERLUNG|MERLUNG': [-1.2663, 103.0449],
  'BATANG ASAM|KAMPUNG BARU': [-1.077, 102.9823],
  'BATANG ASAM|TANJUNG BOJO': [-1.074, 102.9713],
  'BATANG ASAM|DUSUN KEBON': [-1.061, 102.951],
  'BATANG ASAM|SUBAN': [-1.0554, 102.9195],
  'BATANG ASAM|SRI AGUNG': [-1.045, 102.926],
  'BATANG ASAM|RAWA MEDANG': [-1.0346, 102.9319],
  'TEBING TINGGI|PURWODADI': [-1.12, 103.1579],
  'TEBING TINGGI|SUKADAMAI': [-1.049, 103.115],
  'TEBING TINGGI|TEBING TINGGI': [-1.0193, 103.0813],
  'TEBING TINGGI|DATARAN KEMPAS': [-1.1146, 103.1777],
  'TEBING TINGGI|TALANG MAKMUR': [-1.0496, 103.0953],
  'RENAH MENDALUH|CINTA DAMAI': [-1.3399, 102.9167],
  'RENAH MENDALUH|LAMPISI': [-1.3172, 102.9498],
  'RENAH MENDALUH|PULAU PAUH': [-1.2748, 102.9502],
  'MUARA PAPALIK|PEMATANG BALAM': [-1.3229, 103.1787],
  'MUARA PAPALIK|RANTAU BADAK LAMO': [-1.2641, 103.0994],
  'PENGABUAN|TELUK NILAU': [-0.8488, 103.2124],
  'PENGABUAN|PARIT PUDIN': [-0.8239, 103.3139],
  'PENGABUAN|SUNGAI PAMPANG': [-0.8224, 103.2156],
  'PENGABUAN|SUNGAI BAUNG': [-0.88, 103.2613],
  'PENGABUAN|PASAR SENIN': [-0.7826, 103.1978],
  'SENYERANG|SENYERANG': [-0.8269, 103.1496],
  'SENYERANG|SUNGAI LANDAK': [-0.8271, 103.1718],
  'TUNGKAL ILIR|TUNGKAL HARAPAN': [-0.8219, 103.4563],
  'TUNGKAL ILIR|TUNGKAL IV KOTA': [-0.8174, 103.4599],
  'TUNGKAL ILIR|TUNGKAL III': [-0.8286, 103.468],
  'TUNGKAL ILIR|TUNGKAL II': [-0.822, 103.4717],
  'TUNGKAL ILIR|TUNGKAL I': [-0.8206, 103.4941],
  'TUNGKAL ILIR|SUNGAI NIBUNG': [-0.8376, 103.4479],
  'TUNGKAL ILIR|PATUNAS': [-0.834, 103.4655],
  'TUNGKAL ILIR|KAMPUNG NELAYAN': [-0.8148, 103.4708],
  'BRAM ITAM|BRAM ITAM KANAN': [-0.8847, 103.3674],
  'BRAM ITAM|PEMBENGIS': [-0.8499, 103.4209],
  'BRAM ITAM|JATI EMAS': [-0.8822, 103.3243],
  'BRAM ITAM|BRAM ITAM RAYA': [-0.9158, 103.3742],
  'SEBERANG KOTA|HARAPAN JAYA': [-0.8175, 103.3186],
  'BETARA|PEMATANG LUMUT': [-1.1043, 103.4015],
  'BETARA|SERDANG JAYA': [-1.0133, 103.3757],
  'BETARA|MEKAR JAYA': [-0.9779, 103.3782],
  'BETARA|TERJUN GAJAH': [-1.1534, 103.4086],
  'BETARA|PEMATANG BULUH': [-1.091, 103.3491],
  'BETARA|TELUK KULBI': [-0.9937, 103.3978],
  'BETARA|BUNGA TANJUNG': [-0.944, 103.3792],
  'KUALA BETARA|BETARA KIRI': [-0.8786, 103.4921],
  'KUALA BETARA|BETARA KANAN': [-0.8756, 103.4789],
};

const slug = (s) => s
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '.')
  .replace(/^\.|\.$/g, '');

const judul = (s) => s
  .toLowerCase()
  .split(' ')
  .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
  .join(' ');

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

/** Tanggal kerja terakhir yang masih berada di dalam periode survei. */
function hariAcuan() {
  const mulai = new Date(`${SURVEI.mulai}T00:00:00`);
  const selesai = new Date(`${SURVEI.selesai}T23:59:59`);
  const now = new Date();
  if (now < mulai) return mulai;
  if (now > selesai) return selesai;
  return now;
}

function hariKerjaTerakhir(acuan, jumlah) {
  const hasil = [];
  const d = new Date(acuan);
  d.setHours(0, 0, 0, 0);
  while (hasil.length < jumlah) {
    if (d.getDay() !== 0) hasil.unshift(new Date(d)); // Minggu libur
    d.setDate(d.getDate() - 1);
  }
  return hasil;
}

export async function seedDatabase() {
  await ensureSchema();

  // Siapkan struktur data terlebih dahulu (tanpa menyentuh database).
  const kecamatan = [...new Set(BARIS.map((r) => r[2]))];
  const pmlNama = [...new Set(BARIS.map((r) => r[1]))];
  const pmlId = new Map(pmlNama.map((n, i) => [n, `u-spkrt-pml-${String(i + 1).padStart(2, '0')}`]));

  const timId = new Map(kecamatan.map((k) => [k, `t-${slug(k)}`]));
  const pmlTim = new Map();
  for (const r of BARIS) if (!pmlTim.has(r[1])) pmlTim.set(r[1], r[2]);

  const pclRows = BARIS.map((r, i) => {
    const id = `u-spkrt-pcl-${String(i + 1).padStart(3, '0')}`;
    return { id, pcl: r[0], pml: r[1], kec: r[2], desa: r[3], sls: r[4], i };
  });

  const emailTerpakai = new Set(['admin@bps.go.id', 'pimpinan@bps.go.id']);
  const emailUnik = (nama, peran) => {
    let dasar = `${slug(nama)}@bps.go.id`;
    if (emailTerpakai.has(dasar)) dasar = `${slug(nama)}.${peran}@bps.go.id`;
    let n = 2;
    let hasil = dasar;
    while (emailTerpakai.has(hasil)) hasil = dasar.replace('@', `${n++}@`);
    emailTerpakai.add(hasil);
    return hasil;
  };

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

    /* ---------- tim per kecamatan ---------- */
    await insertMany(client, 'tim', ['id', 'nama_tim', 'kecamatan', 'pml_id'],
      kecamatan.map((k) => [timId.get(k), `Tim ${judul(k)}`, k, null]));

    /* ---------- akun admin, pimpinan, PML, PCL ---------- */
    const users = [
      ['u-admin', '198501012010011001', 'Admin Sistem BPS', 'admin@bps.go.id', '0812-7000-0001', 'pegawai', 'admin', null],
      ['u-pimpinan', '197801012003121002', 'Drs. H. Ahmad Fauzi, M.Si', 'pimpinan@bps.go.id', '0812-7000-0002', 'pegawai', 'pimpinan', null],
    ];
    for (const nama of pmlNama) {
      const kec = pmlTim.get(nama);
      users.push([
        pmlId.get(nama), null, nama, emailUnik(nama, 'pml'), null, 'mitra', 'pml', timId.get(kec),
      ]);
    }
    for (const p of pclRows) {
      users.push([
        p.id, null, p.pcl, emailUnik(p.pcl, 'pcl'), null, 'mitra', 'pcl', timId.get(p.kec),
      ]);
    }
    await insertMany(client, 'pengguna',
      ['id', 'nip_atau_id_mitra', 'nama', 'email', 'no_hp', 'tipe', 'peran', 'tim_id', 'aktif', 'password_hash', 'dibuat_pada'],
      users.map((u) => [...u, 1, hash, nowIso]));

    /* ---------- persetujuan lokasi ---------- */
    await insertMany(client, 'persetujuan_lokasi',
      ['id', 'pengguna_id', 'versi_pernyataan', 'disetujui_pada', 'berlaku_sampai', 'berkas_bukti'],
      pclRows.map((p) => [randomUUID(), p.id, '1.0', iso(new Date('2026-12-04T09:00:00+07:00')), '2027-06-30', null]));

    /* ---------- survei ---------- */
    await insertMany(client, 'survei',
      ['id', 'kode', 'nama', 'tanggal_mulai', 'tanggal_selesai', 'jam_tugas_mulai', 'jam_tugas_selesai', 'interval_lokasi_detik', 'masa_retensi_hari'],
      [[SURVEI.id, SURVEI.kode, SURVEI.nama, SURVEI.mulai, SURVEI.selesai, '00:00', '23:59', 300, 180]]);

    /* ---------- wilayah per SLS ---------- */
    const wilayah = pclRows.map((p) => {
      const [lat, lng] = KOORDINAT[`${p.kec}|${p.desa}`];
      const radius = 650 + (p.i % 4) * 150;
      return {
        id: `w-spkrt-${String(p.i + 1).padStart(3, '0')}`,
        kode: `SPKRT-${String(p.i + 1).padStart(3, '0')}`,
        nama: `${judul(p.desa)} — ${p.sls}`,
        desa: judul(p.desa),
        kec: p.kec,
        lat,
        lng,
        radius,
      };
    });
    await insertMany(client, 'wilayah',
      ['id', 'kode_wilayah', 'nama', 'kecamatan', 'desa', 'geometri', 'pusat_lat', 'pusat_lng'],
      wilayah.map((w) => [w.id, w.kode, w.nama, w.kec, w.desa, JSON.stringify(circlePolygon(w.lat, w.lng, w.radius)), w.lat, w.lng]));
    await insertMany(client, 'wilayah_survei',
      ['wilayah_id', 'survei_id', 'dibuat_pada'],
      wilayah.map((w) => [w.id, SURVEI.id, nowIso]));

    /* ---------- penugasan: 1 PCL per SLS, target 10 responden ---------- */
    const penugasan = pclRows.map((p, i) => ({
      id: `a-spkrt-${String(i + 1).padStart(3, '0')}`,
      pcl: p.id,
      pml: pmlId.get(p.pml),
      wilayah: wilayah[i].id,
    }));
    await insertMany(client, 'penugasan',
      ['id', 'survei_id', 'pengguna_id', 'wilayah_id', 'pml_id', 'target_responden', 'tanggal_mulai', 'tanggal_selesai', 'status', 'dibuat_pada'],
      penugasan.map((a) => [a.id, SURVEI.id, a.pcl, a.wilayah, a.pml, 10, SURVEI.mulai, SURVEI.selesai, 'aktif', nowIso]));

    /* ---------- simulasi aktivitas 5–11 Desember 2026 ---------- */
    const acuan = hariAcuan();
    const hari = hariKerjaTerakhir(acuan, 5);
    const hariIni = dayKey(acuan);
    const pclAktif = new Set(penugasan.slice(0, 18).map((a) => a.pcl));

    const sessionRows = [];
    const logRows = [];
    const visitRows = [];
    const alertRows = [];
    let visitSeq = 1;

    const statusKunjungan = () => {
      const r = rnd();
      return r < 0.74 ? 'berhasil' : r < 0.9 ? 'tidak_ditemui' : 'menolak';
    };

    penugasan.forEach((a, idx) => {
      const w = wilayah[idx];
      const isActive = pclAktif.has(a.pcl);
      let visitKe = 0;
      const kodeTarget = () => `SPKRT-${String(idx + 1).padStart(3, '0')}-${String(++visitKe).padStart(2, '0')}`;

      hari.forEach((d, hi) => {
        const hariTerakhir = hi === hari.length - 1;
        const bekerja = hariTerakhir ? (isActive || rnd() < 0.8) : rnd() < 0.78;
        if (!bekerja) return;

        const start = new Date(d);
        start.setHours(8, Math.floor(between(0, 35)), 0, 0);
        const end = hariTerakhir
          ? isActive
            ? null
            : new Date(d.getTime() + (12 * 60 + Math.floor(between(30, 90))) * 60000)
          : new Date(d.getTime() + (13 * 60 + Math.floor(between(0, 120))) * 60000);

        if (dayKey(d) === hariIni && !isActive && end && end > acuan) {
          end.setTime(acuan.getTime() - Math.floor(between(20, 70)) * 60000);
        }

        const sesiId = `ses-${a.pcl}-${dayKey(d)}`;
        sessionRows.push([
          sesiId, a.pcl, a.id, iso(start), end ? iso(end) : null,
          idx % 3 === 0 ? 'Android 14 · Redmi Note 12' : 'Android 15 · Samsung A55',
          '1.0.0', end ? 'selesai' : 'berjalan',
        ]);

        const selesai = end || acuan;
        const totalMs = Math.max(60 * 60000, selesai - start);
        const steps = Math.max(10, Math.floor(totalMs / (11 * 60 * 1000)));
        let bearing = between(0, 360);
        let pLat = w.lat + between(-0.3, 0.3) * (w.radius / 111320);
        let pLng = w.lng + between(-0.3, 0.3) * (w.radius / (111320 * Math.cos((w.lat * Math.PI) / 180)));
        const points = [];
        for (let i = 0; i <= steps; i++) {
          const t = new Date(start.getTime() + (totalMs * i) / steps);
          bearing += between(-50, 50);
          const stepM = between(30, 80);
          [pLat, pLng] = offsetPoint(pLat, pLng, stepM, bearing);
          const drift = haversine(w.lat, w.lng, pLat, pLng);
          if (drift > w.radius * 0.82) {
            const back = Math.atan2(w.lng - pLng, w.lat - pLat) * (180 / Math.PI);
            [pLat, pLng] = offsetPoint(pLat, pLng, stepM * 2.2, back);
          }
          points.push({ t, lat: pLat, lng: pLng });
        }

        points.forEach((p, i) => {
          const battery = Math.max(12, Math.round(97 - (i / points.length) * 42 - between(0, 5)));
          logRows.push([
            sesiId, a.pcl, p.lat, p.lng, Number(between(5, 25).toFixed(1)), battery,
            0, 1, iso(p.t), iso(new Date(p.t.getTime() + between(2, 30) * 1000)),
          ]);
        });

        const nKunjungan = Math.min(
          Math.max(0, 8 - visitKe),
          Math.floor(between(1, 4))
        );
        for (let v = 0; v < nKunjungan; v++) {
          const p = points[Math.floor(((v + 1) / (nKunjungan + 1)) * points.length)];
          const status = statusKunjungan();
          visitRows.push([
            `v-spkrt-${visitSeq}`, sesiId, a.pcl, a.id, kodeTarget(),
            `Rumah tangga ${judul(w.desa)} #${visitSeq}`,
            p.lat, p.lng, status,
            status === 'berhasil' ? 'Wawancara selesai, responden kooperatif.'
              : status === 'tidak_ditemui' ? 'Rumah kosong, akan dikunjungi ulang.'
              : 'Responden menolak memberikan data.',
            iso(new Date(p.t.getTime() + 5 * 60000)),
            !end && rnd() < 0.3 ? a.pml : null,
            !end && rnd() < 0.3 ? iso(new Date(p.t.getTime() + 3600000)) : null,
          ]);
          visitSeq += 1;
        }
      });
    });

    const sesiAktif = sessionRows.filter((s) => s[7] === 'berjalan');
    const alertDefs = [
      ['luar_wilayah', 'Titik lokasi berada di luar batas SLS saat perjalanan pulang.', 'baru', null],
      ['tanpa_data', 'Tidak ada titik lokasi masuk lebih dari 30 menit saat sesi berjalan.', 'baru', null],
      ['baterai_rendah', 'Baterai perangkat tersisa 14%.', 'ditindaklanjuti', 'Sudah dihubungi, petugas membawa power bank.'],
      ['mock_location', 'Terdeteksi aplikasi lokasi palsu pada perangkat.', 'selesai', 'Petugas mematikan aplikasi pihak ketiga, pelacakan normal kembali.'],
      ['gps_mati', 'GPS perangkat dimatikan saat tugas aktif.', 'baru', null],
    ];
    sesiAktif.slice(0, 5).forEach((s, i) => {
      const [jenis, ket, status, catatan] = alertDefs[i % alertDefs.length];
      alertRows.push([
        `al-spkrt-${i + 1}`, s[1], s[0], jenis, ket,
        iso(new Date(Date.now() - (15 + i * 12) * 60000)), status,
        catatan ? penugasan.find((a) => a.pcl === s[1])?.pml : null, catatan,
      ]);
    });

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

    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }

  await recomputeRekap();
  console.log('Seed SPKRT selesai:', {
    pengguna: (await one('SELECT COUNT(*) c FROM pengguna')).c,
    pml: (await one("SELECT COUNT(*) c FROM pengguna WHERE peran='pml'")).c,
    pcl: (await one("SELECT COUNT(*) c FROM pengguna WHERE peran='pcl'")).c,
    survei: (await one('SELECT COUNT(*) c FROM survei')).c,
    wilayah: (await one('SELECT COUNT(*) c FROM wilayah')).c,
    penugasan: (await one('SELECT COUNT(*) c FROM penugasan')).c,
    sesi: (await one('SELECT COUNT(*) c FROM sesi_tugas')).c,
    log_lokasi: (await one('SELECT COUNT(*) c FROM log_lokasi')).c,
    kunjungan: (await one('SELECT COUNT(*) c FROM kunjungan')).c,
    peringatan: (await one('SELECT COUNT(*) c FROM peringatan')).c,
  });
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  seedDatabase()
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
