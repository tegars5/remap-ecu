# CLAUDE.md

## Perintah
- `npm run dev`: server development
- `npm run test`: Vitest
- `npm run build`: type-check lalu build produksi
- `npm run samples`: buat ulang `public/samples/*` dari `src/sample/buildSample.ts`
- `npm run smoke`: uji browser (butuh Chrome/Edge, jalankan `npm run build` dulu)
- `npm run media`: buat ulang GIF dan screenshot README (jalankan `npm run build` dulu)

## Arsitektur
```
src/core/      logika murni: binary, mathExpr, cellMath, xdf, xdfText, xdfWrite, guess, hexFormats, table, checksum, compare
src/rt/        real-time: simulator, protocol serial, source, log CSV, playback, tracing
src/sample/    generator sample project (deterministik)
src/store/     state Zustand: project.ts (BIN/XDF/undo), rt.ts (live/rekam/playback), session.ts + sessionDb.ts (simpan otomatis), builder.ts (dialog definisi)
src/ui/        komponen React
scripts/       generator sample, smoke test, dan pembuat media README
```
Arah dependensi: `ui -> store -> rt/core`. `core` tidak boleh mengimpor `store`, `ui`, atau React.

## Rules
1. BIN bersifat immutable di store. Semua perubahan lewat `commit()` agar undo/redo dan sinkronisasi berjalan.
2. Nilai fisik selalu dibaca ulang dari byte; jangan simpan salinan nilai tabel di state.
3. Jangan pernah `eval` persamaan XDF. Gunakan `compileExpr`.
4. Persamaan yang tidak bisa di-parse atau dibalik berarti item read-only. Konversi bisa berbeda tiap sel; pakai `cellConversions`, jangan `conv.toPhysical` langsung.
5. Alamat di XDF dikonversi ke offset file (base offset) hanya di parser.
6. Impor lokal memakai ekstensi `.ts`/`.tsx`; hanya sintaks TS yang bisa dihapus (tanpa enum), karena script dijalankan langsung oleh Node.
7. Sumber data baru mengimplementasikan `DataSource`; algoritma checksum baru ditambahkan ke `CHECKSUMS`.
8. Fitur inti baru wajib punya unit test. Test dan build harus hijau sebelum commit.
9. Warna dan gaya mengikuti `DESIGN.md`.
10. State project yang harus bertahan setelah reload ditambahkan ke `SESSION_KEYS`; nilainya harus bisa di-clone (tanpa fungsi).
11. `xdfText` adalah sumber definisi. Ubah lewat `applyDraft`/`removeItem` di `xdfWrite.ts`, yang hanya menulis bagian yang berubah agar elemen XDF yang tidak dikenal tidak hilang.

## Alur kerja & tracking
1. Sebelum mulai fitur atau perbaikan baru, buat GitHub Issue lewat GitHub MCP dan catat itemnya di `TASKS.md` dengan status `- [ ]`.
2. Selalu kerjakan di branch baru: `feat/...` atau `fix/...`.
3. Setelah selesai dan semua test serta build lulus: centang `- [x]` di `TASKS.md`, catat ringkasannya di `CHANGELOG.md`, lalu push dan buat Pull Request ke `main` dengan deskripsi lengkap serta `Closes #<nomor-issue>`.
