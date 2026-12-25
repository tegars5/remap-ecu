# TASKS

Setiap fase selesai jika `npm run test` dan `npm run build` lulus, lalu di-commit.

## Fase 1: Fondasi & core engine
- [x] Scaffold Vite + React + TypeScript + Tailwind + Vitest
- [x] Baca/tulis elemen binary (8/16/32 bit, signed, endian, float)
- [x] Kompilator persamaan MATH dan inversnya
- [x] Parser XDF (tables, constants, flags)
- [x] Operasi tabel, interpolasi, checksum modular, compare
- [x] Generator sample BIN stock/tuned dan XDF

## Fase 2: Aplikasi & core editor UI
- [x] Store project dengan undo/redo
- [x] Toolbar, buka/ekspor file, daftar parameter
- [x] Editor scalar & flag
- [x] Hex viewer tersinkron
- [x] Panel Compare dan Checksum

## Fase 3: Map editor 2D & 3D
- [x] Grid heatmap dengan seleksi multi-sel
- [x] Operasi `+ - * % =`, interpolasi H/V, copy/paste
- [x] Surface 3D interaktif dan grafik garis untuk tabel 1D

## Fase 4: Real-time & logging
- [x] ECU Simulator yang memakai map dari BIN
- [x] Web Serial: stream teks dan ELM327
- [x] Dashboard gauge dan grafik live
- [x] Map tracing
- [x] Rekam, impor/ekspor CSV, playback
- [x] Sample log bawaan

## Fase 5: Integrasi & rilis
- [x] Sample project dimuat otomatis
- [x] Penanganan error dan peringatan perubahan belum disimpan
- [x] Smoke test di browser sungguhan dan pemeriksaan visual
- [x] README

## Fase 6: Prioritas menengah (#3)
- [x] Aturan tracking dan changelog
- [x] Checksum tanpa salinan array dan CRC berbasis tabel
- [x] `diffItems` inkremental
- [x] Map smoothing
- [x] Retry timeout ELM327

## Fase 7: Sesi, struktur grid, dan grafik 3D (#5)
- [x] Simpan sesi otomatis ke IndexedDB dan reset sesi
- [x] Pecah `MapGrid` (seleksi, clipboard, editor sel) dan `useMapActions`
- [x] Seleksi Surface 3D tanpa `plotly.react`, dengan jeda antarpembaruan

## Fase 8: Histogram log dan koreksi AFR (#7)
- [x] Engine histogram AFR per sel
- [x] Filter kualitas data
- [x] Usulan koreksi dengan batas aman, preview, dan tombol terapkan

## Fase 9: Kompatibilitas XDF asli dan format file (#9)
- [x] Persamaan per-sel dan variabel tertaut
- [x] Encoding Windows-1252 dan UTF-16 untuk XDF
- [x] Impor/ekspor Intel HEX dan Motorola S-Record
- [x] Fixture, unit test, dan smoke test

## Fase 10: XDF builder (#11)
- [x] Seleksi rentang byte di hex viewer dan tebakan parameter
- [x] Editor definisi tabel, scalar, dan flag dengan preview dari BIN
- [x] Serializer XDF, tombol Ekspor XDF, undo, dan sesi otomatis
- [x] Unit test round-trip dan smoke test

## Fase 11: Live demo dan portofolio (#13)
- [x] Panduan singkat saat pertama dibuka
- [x] Smoke test di CI dan deploy otomatis ke GitHub Pages
- [x] README Inggris dan Indonesia dengan GIF dan screenshot
- [x] Lisensi MIT

## Fase 12: Smoke test stabil di CI (#15)
- [x] Jumlah skenario bersamaan mengikuti jumlah inti CPU
- [x] Pemeriksaan menunggu kondisi, bukan jeda tetap

## Fase 13: Perombakan UI/UX (#17)
- [x] Layout lega di 1280×720 hingga 1440×900: Hex tertutup, tabel dan grafik berdampingan, header dan bar bawah satu baris
- [x] Token, hierarki tombol, tab, pill status, sidebar, dan kartu scalar; `DESIGN.md` diperbarui
- [x] Unit test, smoke test tata letak, dan media README

## Fase 14: Pemilih file dan laporan smoke test (#19)
- [x] Elemen pemilih file tetap hidup selama dialog terbuka
- [x] Error di luar skenario menjadi anotasi CI
- [x] Kegagalan menutup browser hanya menjadi peringatan
