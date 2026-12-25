# Remap ECU Motor

[![CI](https://github.com/tegars5/remap-ecu/actions/workflows/ci.yml/badge.svg)](https://github.com/tegars5/remap-ecu/actions/workflows/ci.yml)

**[Live demo](https://tegars5.github.io/remap-ecu/)** · [English](README.md)

Aplikasi web lokal bergaya TunerPro RT untuk membaca, mengedit, membandingkan, dan menganalisis file binary ECU motor.
Semua data diproses di browser; tidak ada file yang dikirim ke server.

![Edit fuel map, tracing simulator, dashboard, koreksi AFR, dan pembuatan parameter dari byte](docs/media/demo.gif)

> **Peringatan:** sample project adalah ECU fiktif. Jangan flash ke motor. Untuk ECU sungguhan, simpan dump asli
> dan verifikasi hasil remap di dyno dengan wideband AFR. Aplikasi ini tidak melakukan flashing.

## Menjalankan

Butuh Node.js 22.18 atau lebih baru (diuji dengan Node 24).

```bash
npm install
npm run dev
```

Buka alamat yang tampil di terminal (biasanya http://localhost:5173). Sample project dimuat otomatis.

| Perintah | Fungsi |
|---|---|
| `npm run test` | Unit test |
| `npm run build` | Type-check dan build ke `dist/` |
| `npm run preview` | Jalankan hasil build |
| `npm run smoke` | Uji alur utama di Chrome/Edge headless (jalankan build dulu) |
| `npm run samples` | Buat ulang file di `public/samples/` |
| `npm run media` | Buat ulang GIF dan screenshot README (jalankan build dulu) |

## Coba dalam dua menit

1. Pilih **Fuel Map**, drag beberapa sel, pilih `%`, isi `5`, lalu **Terapkan**.
2. Pilih **Dyno pull** di bar bawah dan tekan **Mulai**. Sel aktif disorot oranye di tabel dan grafik 3D.
   Pada sample project, simulator memakai map yang sedang diedit, jadi menambah bahan bakar akan menurunkan AFR.
   Untuk BIN lain, simulator memakai kalibrasi bawaan.
3. Buka **Dashboard** untuk gauge dan grafik live. Tekan **Rekam**, lalu **Selesai rekam** dan **Putar**.
4. Di menu **Log** pilih **Log contoh** untuk log motor stock; klik grafik untuk melompat ke waktu tertentu.
5. Buka **Compare** untuk melihat perbedaan tuned dan stock.
6. **Ekspor BIN** mengoreksi checksum lalu mengunduh file baru. File asli tidak ditimpa.

Saat Anda membuka BIN sendiri, XDF dan checksum sample dilepas; buka XDF yang cocok setelahnya.

## Sesi otomatis

BIN yang sedang diedit, BIN referensi, XDF, dan pengaturan checksum disimpan otomatis di browser ini (IndexedDB) dan
pulih saat halaman dibuka lagi. Riwayat undo dan rekaman log tidak ikut disimpan. Jika aplikasi dibuka di dua tab, tab yang
terakhir menyimpan yang dipulihkan. **Reset sesi** di menu **File** menghapusnya dan memulai ulang dari sample; pakai ini di komputer bersama.
Sesi bukan cadangan: browser dapat menghapusnya, jadi tetap ekspor BIN.

## Format file

- **Buka BIN** (menu **File**) dan **Buka referensi** (tab **Compare**) menerima BIN, Intel HEX (`.hex`), dan Motorola S-Record (`.s19`, `.s28`, `.s37`, `.srec`, `.mot`).
  Format dikenali dari isinya. File dengan checksum record yang salah atau yang terpotong ditolak.
- Jika data HEX tidak mulai dari alamat 0, aplikasi menanyakan alamat yang menjadi offset 0. Isi sesuai BIN yang dipakai XDF Anda.
- Pilih format lewat panah di samping **Ekspor BIN**. Alamat, celah, dan alamat mulai program dari file asal dipertahankan; celah tampil sebagai `FF`.
- XDF dibaca sebagai UTF-8, UTF-16, atau Windows-1252 (file lama).

## Pintasan di tabel

| Tombol | Aksi |
|---|---|
| Panah, Shift+panah | Pindah, perluas pilihan |
| Angka lalu Enter | Isi semua sel terpilih |
| Enter / F2 | Edit sel |
| Escape | Batalkan ketikan |
| PageUp / PageDown | Naik/turun satu langkah raw |
| Ctrl+A, Ctrl+C, Ctrl+V | Pilih semua, salin, tempel (kompatibel spreadsheet) |
| Ctrl+Z, Ctrl+Y | Undo, redo |

Tombol **Hex** di editor membuka panel byte di bawah tabel; geser tepi atasnya untuk mengatur tinggi. Di hex viewer, klik byte lalu ketik dua digit hex. Drag, Shift+klik, atau Shift+panah memilih rentang byte.

Tombol **Haluskan** meredam lonjakan pada sel terpilih dengan mengikuti jarak axis. Sel di ujung tabel dipertahankan
ke arah yang tidak punya dua tetangga. Tekan lagi untuk hasil lebih halus.

## Membuat dan mengedit definisi XDF

1. Buka BIN, lalu pilih rentang byte sebuah tabel di tab **Hex** dan tekan **Buat Parameter dari Pilihan**. Bisa juga lewat
   tombol **+** di daftar parameter.
2. Periksa tebakan alamat, ukuran, dan dimensinya lewat preview. Data yang benar biasanya tampak halus; angka yang melompat-lompat
   berarti alamat, urutan byte, atau jumlah kolomnya salah.
3. Isi judul, persamaan (`X` = nilai raw), satuan, dan axis. Beri satuan seperti `RPM` dan `TPS %` agar tracing mengenali axis.
4. Simpan. **Ubah definisi** dan **Hapus definisi** ada di atas editor, dan semuanya bisa di-undo.
5. **Ekspor XDF** (panah di samping **Ekspor BIN**) mengunduh hasilnya. Alamat di form adalah offset di file BIN; base offset XDF dihitung otomatis.

Mengedit XDF yang sudah ada hanya mengubah bagian yang Anda ganti. Persamaan per-sel dan axis tertaut dipertahankan kecuali Anda
menggantinya. Jika checksum diatur lewat tab **Checksum**, pengaturannya ikut disimpan sebagai elemen khusus aplikasi ini.
Hasil ekspor mengikuti struktur file TunerPro, tetapi belum diuji langsung di TunerPro.

## Koreksi AFR dari log

Tab **Koreksi AFR** memetakan AFR dari log ke sel fuel map, membandingkannya dengan tabel AFR Target (atau nilai tetap),
lalu mengusulkan perubahan bahan bakar dalam persen. Lihat hasilnya di **Fuel map baru** sebelum menekan **Terapkan**.

- Sampel diabaikan saat mesin dingin, gas berubah cepat, atau bahan bakar diputus (deselerasi, limiter), termasuk jeda sesudahnya.
- Sel dengan sampel kurang tidak dikoreksi, dan koreksi dibatasi ±10% (bisa diubah, paling besar ±25%).
- Log harus direkam dengan fuel map yang sedang dibuka. Koreksi closed loop O2 sebaiknya nonaktif, karena ECU menutupi kesalahan map.
- Satu log hanya bisa diterapkan sekali. Rekam log baru untuk memeriksa hasilnya, lalu ulangi bila perlu.
- Keterlambatan pembacaan sensor wideband belum dikompensasi; hasil terbaik didapat dari putaran dan bukaan gas yang ditahan stabil.

Untuk mencoba dengan sample: tekan **Tukar** di Compare agar map stock menjadi BIN kerja, lalu buka **Log contoh**.

## Data dari perangkat

Web Serial butuh Chrome atau Edge desktop, lewat `localhost` atau HTTPS.

- **Stream teks**: perangkat mengirim satu baris per sampel, misalnya `rpm=3000,tps=12.5,afr=13.2,ect=85`,
  JSON `{"rpm":3000,"tps":12.5}`, atau CSV dengan baris header.
- **ELM327**: membaca PID OBD-II standar. Banyak motor memakai protokol pabrikan sehingga tidak menjawab PID ini.
  PID yang timeout dicoba ulang; jika terus gagal, hanya PID itu yang dilewati.
  AFR hanya tampil jika ECU menyediakan sensor wideband (PID 34).

Kedua mode diuji dengan koneksi tiruan, belum dengan adapter dan motor sungguhan.

Impor log menerima CSV dengan kolom waktu (`time_s` atau `time_ms`) dan kolom seperti `rpm`, `tps`, `afr`, `ect`.

## Batasan XDF

- Persamaan per-sel, per-baris, dan per-kolom didukung, begitu juga variabel tertaut (`link` ke constant atau flag, `address` 8-bit)
  dan fungsi `CELL`, `THIS`, `THAT`, `ROW`, `COL`, `INDEX`.
- Tabel yang selnya dihitung dari sel lain (misalnya axis kumulatif Bosch Motronic) tampil dengan nilai benar tetapi read-only.
- Persamaan yang artinya tidak pasti tidak ditebak: itemnya tampil sebagai nilai raw dan read-only, dengan alasannya di daftar peringatan.
- `XDFFUNCTION` dan skema XDF lama versi 0.50 belum dibaca; itemnya dilewati dengan peringatan.
- Plugin checksum TunerPro (`.dll`) tidak bisa dijalankan. Pilih algoritma dan region secara manual di tab **Checksum**.
  Jika checksum belum diatur, ekspor tetap berjalan dengan peringatan.
- Tracing butuh axis yang dikenali dari judul atau satuannya: RPM, TPS, coolant, atau tegangan aki.

## Dokumen

[PRD](PRD.md) · [Arsitektur & rules](CLAUDE.md) · [Desain](DESIGN.md) · [Tasks](TASKS.md) · [Changelog](CHANGELOG.md)

Lisensi: [MIT](LICENSE)
