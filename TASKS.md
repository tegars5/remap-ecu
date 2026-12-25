# TASKS

Setiap fase selesai jika `npm run test` dan `npm run build` lulus, lalu di-commit.

## Fase 1: Fondasi & core engine
- [ ] Scaffold Vite + React + TypeScript + Tailwind + Vitest
- [ ] Baca/tulis elemen binary (8/16/32 bit, signed, endian, float)
- [ ] Kompilator persamaan MATH dan inversnya
- [ ] Parser XDF (tables, constants, flags)
- [ ] Operasi tabel, interpolasi, checksum modular, compare
- [ ] Generator sample BIN stock/tuned dan XDF

## Fase 2: Aplikasi & core editor UI
- [ ] Store project dengan undo/redo
- [ ] Toolbar, buka/ekspor file, daftar parameter
- [ ] Editor scalar & flag
- [ ] Hex viewer tersinkron
- [ ] Panel Compare dan Checksum

## Fase 3: Map editor 2D & 3D
- [ ] Grid heatmap dengan seleksi multi-sel
- [ ] Operasi `+ - * % =`, interpolasi H/V, copy/paste
- [ ] Surface 3D interaktif dan grafik garis untuk tabel 1D

## Fase 4: Real-time & logging
- [ ] ECU Simulator yang memakai map dari BIN
- [ ] Web Serial: stream teks dan ELM327
- [ ] Dashboard gauge dan grafik live
- [ ] Map tracing
- [ ] Rekam, impor/ekspor CSV, playback
- [ ] Sample log bawaan

## Fase 5: Integrasi & rilis
- [ ] Sample project dimuat otomatis
- [ ] Penanganan error dan peringatan perubahan belum disimpan
- [ ] Smoke test di browser sungguhan dan pemeriksaan visual
- [ ] README
