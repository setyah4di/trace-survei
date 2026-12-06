# TraceSurvei BPS

Aplikasi pelacakan petugas lapangan (pegawai dan mitra survei BPS) yang mengikuti dokumen
**Proses Bisnis, Basis Data, Menu, dan Peran**. Pelacakan lokasi hanya aktif selama petugas
menekan **Mulai Tugas** sampai **Selesai Tugas**, dengan persetujuan tertulis, geofence wilayah,
peringatan otomatis, rekap harian, audit log, dan masa retensi data.

## Menjalankan

Butuh **PostgreSQL 14+** (lokal, Supabase, Neon, atau server sendiri) dan Node.js 22.5+.

```bash
cd trace-survei
npm install
cp .env.example .env   # isi DATABASE_URL
npm run build          # build frontend ke dist/
npm start              # http://localhost:3000
```

Database kosong akan otomatis diisi data demo saat pertama dijalankan. Bila `DATABASE_URL`
tidak diisi, aplikasi memakai PostgreSQL lokal `postgresql://localhost:5432/trace_survei`.

Pindah dari database SQLite lama (opsional, sekali saja):

```bash
npm run db:migrate
```

Skrip ini membaca `server/data/trace.db` dan menyalinnya ke Postgres tanpa menimpa data
yang sudah ada.

Mode pengembangan (Vite di 5173, API di 3000):

```bash
npm run dev
```

Reset data demo:

```bash
npm run seed
```

Data disimpan di PostgreSQL. Foto kunjungan tetap di `server/uploads/` (butuh disk permanen di server).

## Akun demo

Kata sandi semua akun: `Bps2026!`

| Peran | Email | Akses |
|---|---|---|
| Admin Sistem | `admin@bps.go.id` | Seluruh menu dan data |
| Pimpinan | `pimpinan@bps.go.id` | Dashboard, peta, rute, kunjungan, peringatan, rekap (lihat + ekspor) |
| PML | `rina@bps.go.id` | Survei & wilayah tanggung jawabnya, verifikasi, PCL yang diawasi |
| PML | `budi@bps.go.id` | Survei & wilayah tanggung jawabnya |
| Petugas (pegawai) | `andi@bps.go.id` | Aplikasi mobile, sesi aktif demo |
| Petugas (mitra) | `joko@mitra.bps.go.id` | Aplikasi mobile, sesi aktif demo |
| Petugas (mitra) | `fajar@mitra.bps.go.id` | Aplikasi mobile, belum menyetujui lokasi (demo gating) |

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
server/
  index.js      API Express + penyajian frontend hasil build
  db.js         koneksi PostgreSQL + skema (pengguna, survei, wilayah, penugasan,
                sesi, log_lokasi, kunjungan, foto, peringatan, rekap, audit, pengaturan)
  migrate-sqlite.js  salin data dari database SQLite lama ke PostgreSQL
  seed.js       data demo 7 hari + rekap
  geo.js        haversine, point-in-polygon, poligon radius
  auth.js       scrypt hash, token sesi
src/
  pages/        dashboard web
  pages/mobile/ aplikasi petugas
  components/   layout, peta Leaflet, modal, tabel, toast, import Excel
  offline.js    antrean lokal
```

## Deploy: backend + Supabase

Backend Express tetap dijalankan di host yang menyala terus (VPS, Railway, Render, atau
Fly.io) karena membutuhkan proses Node dan disk untuk foto. Database memakai Supabase.

1. Buat project Supabase, pilih region **Singapore**.
2. Salin connection string dari Settings → Database ke `DATABASE_URL` di server. Untuk
   backend yang menyala terus, pakai **Direct connection** (port `5432`); port pooler `6543`
   hanya untuk fungsi serverless berumur pendek. Aplikasi otomatis memakai TLS untuk host
   Supabase.
3. Jalankan `npm run build`, lalu `npm start` di server. Tabel dibuat otomatis saat start.
4. Frontend bisa dipisah ke Vercel: build dengan `VITE_API_URL=https://api.contoh.go.id`,
   lalu set `WEB_ORIGIN=https://app.vercel.app` di backend agar CORS dan cookie lintas domain
   aktif (cookie otomatis memakai `Secure; SameSite=None`). Tanpa pemisahan, biarkan dua
   variabel itu kosong dan Express menyajikan `dist/` seperti biasa.

Catatan Supabase free tier: database 500 MB, storage 1 GB, dan project di-pause setelah
sekitar seminggu tanpa aktivitas.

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
