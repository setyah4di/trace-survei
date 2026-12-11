# TraceSurvei BPS

Aplikasi pelacakan petugas lapangan (pegawai dan mitra survei BPS) yang mengikuti dokumen
**Proses Bisnis, Basis Data, Menu, dan Peran**. Pelacakan lokasi hanya aktif selama petugas
menekan **Mulai Tugas** sampai **Selesai Tugas**, dengan persetujuan tertulis, geofence wilayah,
peringatan otomatis, rekap harian, audit log, dan masa retensi data.

## Deploy gratis: Full Vercel + Supabase

Frontend (Vite) dan API (Express) berjalan di **Vercel**, database di **Supabase Postgres**,
foto di **Supabase Storage**. Tidak ada server/VPS yang perlu disewa.

### 1. Siapkan Supabase

1. Buat project di [supabase.com](https://supabase.com), pilih region **Asia-Pacific** (Singapore).
2. Settings → Database → Connection string → **Transaction pooler** (port `6543`). Salin.
3. Settings → **API Keys** → buat/salin **secret key** (`sb_secret_...`). Bila project masih
   memakai kunci lama, salin **service_role** dari bagian **Legacy API keys**.

### 2. Siapkan tabel dari komputer

```bash
npm install
export DATABASE_URL="postgresql://postgres.xxxx:PASSWORD@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres"
export SUPABASE_URL="https://xxxx.supabase.co"
export SUPABASE_SECRET_KEY="sb_secret_..."   # atau SUPABASE_SERVICE_ROLE_KEY untuk kunci lama
npm run db:init -- --seed     # tabel + bucket foto privat + data demo
```

`--seed` hanya mengisi database yang masih kosong. Untuk membawa data lama dari SQLite:

```bash
npm run db:migrate            # membaca server/data/trace.db
```

Jalankan salah satu saja; `db:migrate` tidak menimpa data yang sudah ada.

### 3. Deploy ke Vercel

1. Push proyek ini ke GitHub.
2. Di Vercel: **Add New Project** → import repo. Pengaturan build sudah ada di `vercel.json`
   (`npm run build`, output `dist`), jadi cukup lanjut.
3. Tambahkan Environment Variables untuk Production dan Preview:
   - `DATABASE_URL` — connection string Transaction pooler (`6543`)
   - `SUPABASE_URL`
   - `SUPABASE_SECRET_KEY` — secret key `sb_secret_...` (atau `SUPABASE_SERVICE_ROLE_KEY`)
   - `SUPABASE_BUCKET` — opsional, default `foto-kunjungan`
4. Deploy. Node 22 dipilih otomatis dari `engines` di `package.json`.

Jangan mengisi `WEB_ORIGIN` atau `VITE_API_URL`: frontend dan API berada di domain Vercel
yang sama, sehingga cookie login dan foto bekerja tanpa CORS.

### 4. Verifikasi

- Login `admin@bps.go.id` / `Bps2026!`, buka Dashboard dan Penugasan.
- Check-in dari akun PCL dengan foto, lalu pastikan foto tampil di menu Kunjungan.
- Coba impor Excel penugasan/wilayah.

### Batas paket gratis

- **Vercel Hobby** gratis untuk penggunaan non-komersial; body permintaan maksimal ±4,5 MB
  (foto sudah dikompres di browser), fungsi dibatasi waktu eksekusi, dan bandwidth 100 GB/bulan.
- **Supabase Free**: database 500 MB, storage 1 GB, dan project di-pause setelah ±7 hari tanpa
  aktivitas. Untuk pemakaian produksi jangka panjang, siapkan upgrade atau backup rutin.

## Menjalankan lokal

Butuh **PostgreSQL 14+** (lokal atau Supabase) dan Node.js 22.5+.

```bash
npm install
cp .env.example .env   # isi DATABASE_URL (boleh PostgreSQL lokal)
npm run build          # build frontend ke dist/
npm start              # http://localhost:3000
```

Bila `DATABASE_URL` kosong, aplikasi memakai PostgreSQL lokal
`postgresql://localhost:5432/trace_survei`. Database kosong otomatis diisi data demo saat
pertama dijalankan; di Vercel seed tidak berjalan otomatis.

Tanpa `SUPABASE_URL` dan kunci Supabase (`SUPABASE_SECRET_KEY`/`SUPABASE_SERVICE_ROLE_KEY`), foto disimpan di `server/uploads/`
(hanya untuk pengembangan lokal). Di Vercel foto wajib memakai Supabase Storage.

Mode pengembangan (Vite di 5173, API di 3000):

```bash
npm run dev
```

Reset data demo di lokal:

```bash
npm run seed
```

## Akun demo

Kata sandi semua akun: `Bps2026!`

| Peran | Email | Akses |
|---|---|---|
| Admin Sistem | `admin@bps.go.id` | Seluruh menu dan data |
| Pimpinan | `pimpinan@bps.go.id` | Dashboard, peta, rute, kunjungan, peringatan, rekap (lihat + ekspor) |
| PML | `kms.rizki@bps.go.id` | 2 PCL di Kecamatan Tungkal Ulu |
| PML | `lerman.master.t@bps.go.id` | 2 PCL di Kecamatan Muara Papalik |
| PCL | `retno.evri.yunita@bps.go.id` | SLS Kuala Dasal RT 003 Dusun 1, sesi aktif demo |
| PCL | `agus.trianto@bps.go.id` | SLS Kampung Baru RT 010 Dusun II, sesi aktif demo |

Data demo mengikuti skenario **Pemutakhiran SPKRT 2026**: 1 survei (5–30 Desember 2026),
32 PML, 63 PCL, 63 SLS di 13 kecamatan Kabupaten Tanjung Jabung Barat, target 10 responden
per penugasan, plus riwayat sesi dan kunjungan 5–11 Desember 2026. Email petugas dibentuk
dari nama lengkap, misalnya `kms.rizki@bps.go.id`; seluruh akun memakai sandi `Bps2026!`.

## Fitur yang sudah berjalan

**Dashboard web (admin, pimpinan, PML)**

- Ringkasan petugas aktif, kunjungan hari ini, peringatan baru, progres per PCL.
- Peta langsung Leaflet + OpenStreetMap: posisi terakhir, status daring, baterai, akurasi,
  wilayah SLS, filter kecamatan/nama, auto-refresh 30 detik.
- Riwayat rute per petugas per tanggal: polyline, titik kunjungan, jarak, durasi, perangkat.
  Bila tanggal belum dipilih, sistem otomatis memakai tanggal terakhir yang memiliki sesi dan
  menampilkan daftar tanggal yang tersedia.
- Kunjungan: filter tanggal/status, detail, foto geotag, verifikasi PML.
- Peringatan: luar wilayah, tanpa data, GPS mati, lokasi palsu, baterai rendah; tindak lanjut
  dengan status dan catatan.
- Penugasan: admin memasangkan PCL + PML + survei + wilayah + target responden; periode
  penugasan otomatis mengikuti tanggal mulai dan selesai survei yang dipilih. Tersedia filter
  survei dan status. Tidak ada tombol selesaikan/batalkan manual: penugasan otomatis berstatus
  `selesai` ketika seluruh target responden SLS sudah dikunjungi. Satu PCL boleh punya banyak
  penugasan.
- Survei & wilayah: periode, interval lokasi, retensi, tambah SLS dengan pilihan kecamatan dan
  desa/kelurahan (batas geofence otomatis dari titik pusat desa). Interval lokasi dipakai saat
  petugas mengirim titik GPS; masa retensi dipakai saat pembersihan data lokasi survei tersebut.
  Jumlah petugas aktif pada tiap SLS dapat dibuka untuk melihat nama, tipe, dan status tugas PCL.
- Import Excel (admin): unggah berkas pada menu Tambah Wilayah SLS dan menu Penugasan. Tersedia
  template Excel dengan lembar petunjuk; setiap baris divalidasi dan hasil per baris ditampilkan
  (berhasil/dilewati/gagal).
- Manajemen pengguna: akun pegawai/mitra, peran, status aktif, status persetujuan.
- Rekap & laporan: ringkasan per petugas dan rincian harian, ekspor CSV/Excel.
- Audit log: login, lihat peta/rute, kunjungan, verifikasi, ekspor, perubahan data.
- Pengaturan & retensi: ambang peringatan, interval, baterai rendah, versi persetujuan,
  penghapusan titik lokasi kedaluwarsa.

**Aplikasi petugas (PWA/mobile web)**

- Beranda: status pelacakan, tombol besar Mulai/Selesai Tugas, durasi, kunjungan hari ini,
  antrean offline, aksi cepat, kunjungan terakhir.
- Persetujuan penggunaan data lokasi (versi + waktu tersimpan) sebagai syarat Mulai Tugas.
- Tugas Saya: daftar penugasan + peta batas wilayah SLS.
- Check-in kunjungan: target, status (berhasil/tidak ditemui/menolak), catatan, foto geotag,
  koordinat dan akurasi GPS.
- Riwayat sesi dan kunjungan; profil, ubah kata sandi, bantuan dan kontak PML.
- Antrean sinkron: data lokasi/kunjungan saat offline disimpan di HP dan dikirim ulang
  (titik lokasi memakai kunci unik agar tidak ganda).
- Pengiriman titik lokasi berkala selama sesi aktif mengikuti interval lokasi pada survei
  (mis. 300 detik = tiap 5 menit).

## Aturan bisnis yang diterapkan

- Persetujuan lokasi wajib; tanpa persetujuan server menolak `Mulai Tugas`.
- Satu sesi aktif per petugas; sesi hanya bisa dimulai pada penugasan aktif dalam periode survei,
  tanpa batasan jam tugas.
- Titik lokasi di luar poligon SLS memicu peringatan `luar_wilayah`.
- Interval pengiriman titik lokasi mengikuti nilai pada survei terkait; masa retensi titik lokasi
  juga dihitung per survei saat data kedaluwarsa dibersihkan.
- Sesi berjalan tanpa titik lokasi melebihi ambang (default 30 menit) memicu `tanpa_data`.
- Baterai di bawah ambang dan indikasi mock location memicu peringatan.
- Setiap penugasan menunjuk satu PML dan menyimpan target responden; status berubah otomatis
  menjadi `selesai` saat jumlah responden yang dikunjungi mencapai target, tanpa aksi manual.
- Setiap penugasan menunjuk satu PML; PML hanya melihat survei, wilayah, dan PCL yang menjadi
  tanggung jawabnya, serta tidak dapat membuat penugasan baru.
- PCL hanya melihat data miliknya; Pimpinan melihat semua (read-only); Admin mengelola semua.
- Tidak ada konsep tim: satu PCL dapat ditugaskan ke beberapa SLS dan beberapa survei sekaligus.
- Tidak ada pembatasan jam tugas; petugas bebas mendata kapan pun dalam periode survei.
- Setiap akses peta/rute, verifikasi, ekspor, dan perubahan data dicatat di audit log.

## Struktur proyek

```
api/
  index.js      titik masuk Vercel Functions (mengekspor app Express)
server/
  index.js      API Express + penyajian frontend saat lokal
  db.js         koneksi PostgreSQL + skema (pengguna, survei, wilayah, penugasan,
                sesi, log_lokasi, kunjungan, foto, peringatan, rekap, audit, pengaturan)
  init.js       siapkan tabel + bucket Supabase Storage
  migrate-sqlite.js  salin data dari database SQLite lama ke PostgreSQL
  seed.js       data demo 7 hari + rekap
  geo.js        haversine, point-in-polygon, poligon radius
  auth.js       scrypt hash, token sesi
src/
  pages/        dashboard web
  pages/mobile/ aplikasi petugas
  components/   layout, peta Leaflet, modal, tabel, toast, import Excel
  offline.js    antrean lokal
vercel.json     build static + rewrite /api ke Vercel Function
```

## Catatan produksi

- Skema sudah berjalan di PostgreSQL. PostGIS belum dipakai; geometri masih disimpan sebagai
  teks GeoJSON dan perhitungan dilakukan di aplikasi.
- Pelacakan latar belakang saat aplikasi ditutup tidak dapat dijamin oleh PWA. Untuk kebutuhan
  itu gunakan aplikasi Android native dengan foreground service, atau minimal minta petugas
  membiarkan tab aplikasi tetap terbuka.
- Geolocation browser hanya berjalan pada HTTPS atau `localhost`. Untuk akses lewat IP LAN,
  pasang HTTPS (mis. reverse proxy + sertifikat).
- Ubin peta OpenStreetMap memerlukan internet. Untuk operasi tanpa internet, siapkan tile server
  lokal.
- Tambahkan CSRF token, pembatasan laju, dan HTTPS di depan aplikasi sebelum dipakai publik.
- Ganti kata sandi akun demo dan `npm run seed` tidak dijalankan pada data produksi.
- Bucket foto bersifat privat; gambar diakses lewat `/api/photos/...` yang memeriksa login.
- Foto lama dari SQLite tidak ikut tersalin oleh `db:migrate`; unggah ulang bila masih diperlukan.
- Audit log dan data lokasi tidak otomatis dibersihkan di paket gratis; jalankan
  `POST /api/retention/purge` secara berkala dari akun admin.
