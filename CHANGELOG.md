# Changelog

Ringkasan perubahan per Pull Request, terbaru di atas. Nomor merujuk ke issue atau PR di GitHub.

## 2026-12-26: File yang dipilih tidak lagi hilang (#19)
- Membuka BIN, XDF, referensi, atau CSV kadang tidak bereaksi karena browser membuang elemen pemilih file saat dialognya masih terbuka. Bug ini juga membuat smoke test di CI gagal acak.
- Error yang lolos dari pemeriksaan smoke test kini dilaporkan sebagai anotasi CI, dan kegagalan menutup Chrome setelah semua uji selesai tidak lagi menggagalkan deploy.

## 2026-12-26: Perombakan UI/UX (#17)
- Tabel map dan grafik 3D tampil berdampingan dan langsung terlihat penuh di layar 1280×720 hingga 1440×900. Tinggi baris dan jarak kamera mengikuti ukuran panel.
- Panel Hex di Editor tertutup secara default. Tingginya bisa diatur dengan mouse atau keyboard, paling besar setengah area editor.
- Header satu baris: menu **File** (buka BIN/XDF, sample, reset sesi), ikon Undo/Redo, dan tombol **Ekspor BIN** dengan menu untuk Ekspor XDF dan format file.
- Bar real-time dan log menjadi satu baris; Log contoh, Buka CSV, dan Ekspor CSV pindah ke menu **Log**.
- Tampilan baru: permukaan berlapis, sudut membulat, hierarki tombol primary/secondary/ghost/danger, dan status berupa pill dengan titik warna.
- Scalar dan flag tampil sebagai kartu metrik: nilai besar, posisi dalam rentang, selisih dari referensi, raw, dan persamaan.
- Smoke test memeriksa bahwa tata letak tetap muat di 1280×720 dan 1440×900.

## 2026-12-26: Smoke test stabil di CI (#15)
- Smoke test tidak lagi gagal acak di mesin kecil, yang sebelumnya membuat deploy live demo terlewati. Jumlah skenario yang berjalan bersamaan mengikuti jumlah inti CPU, dan pemeriksaan menunggu hasilnya muncul alih-alih memakai jeda tetap.

## 2026-12-26: Live demo dan portofolio (#13)
- Live demo di GitHub Pages, diterbitkan otomatis dari `main` setelah unit test, build, dan smoke test lulus.
- Smoke test berjalan di CI dan menguji build di sub-path yang sama dengan GitHub Pages.
- Panduan singkat untuk pengunjung baru, bisa dibuka lagi lewat tombol **Panduan**.
- README utama berbahasa Inggris dengan GIF dan screenshot; versi Indonesia pindah ke `README.id.md`. Medianya dibuat ulang dengan `npm run media`.
- Lisensi MIT.
- Dialog kini memfokuskan kolom utamanya saat dibuka.

## 2026-12-26: XDF builder (#11)
- Hex viewer: pilih rentang byte dengan drag, Shift+klik, atau Shift+panah, lalu **Buat Parameter dari Pilihan**. Ukuran data, urutan byte, dan dimensi ditebak dari isinya.
- Tambah, ubah, dan hapus definisi tabel, scalar, dan flag dengan preview nilai dari BIN. Tanpa XDF, parameter pertama membuat XDF baru.
- **Ekspor XDF**. Hanya bagian yang diedit yang ditulis ulang; elemen lain, termasuk yang belum didukung, tetap utuh. Pengaturan checksum pengguna ikut diekspor.
- Perubahan definisi masuk riwayat undo/redo dan sesi otomatis, dan dikonfirmasi sebelum dibuang.
- Axis berselang-seling (jarak titik di `mmedmajorstridebits`) kini terbaca benar.
- Membaca XDF besar jauh lebih cepat karena persamaan yang sama tidak dihitung ulang.
- Notifikasi pindah ke kanan bawah agar tidak menutupi tombol di atas editor.

## 2026-12-26: Kompatibilitas XDF asli dan format file (#9)
- Persamaan XDF per-sel, per-baris, dan per-kolom, variabel tertaut (`link`, `address`), serta fungsi `CELL`, `THIS`, `THAT`, `ROW`, `COL`, `INDEX`, `MROUND`, operator bit, dan pemisah `;`.
- Pada 23 XDF publik, item yang hanya tampil sebagai nilai raw turun dari 137 menjadi 3; nilai item lain tidak berubah.
- Compare ikut memperhitungkan byte dari parameter yang ditautkan.
- XDF Windows-1252 dan UTF-16 terbaca dengan benar.
- Impor dan ekspor Intel HEX dan S-Record dengan pemeriksaan checksum per record; alamat dan celah file asal dipertahankan.
- Smoke test berhenti sendiri bila satu skenario melewati 60 detik.

## 2026-12-26: Histogram log dan koreksi AFR (#7)
- Tab **Koreksi AFR**: rata-rata AFR, jumlah sampel, dan selisih terhadap target per sel fuel map, dari log rekaman atau CSV.
- Filter: sampel minimum per sel, suhu mesin minimum, transien TPS, serta fuel cut dan limiter.
- Usulan koreksi dengan batas aman, preview, dan tombol terapkan sebagai satu langkah undo. Log yang sama tidak bisa diterapkan dua kali.

## 2026-12-26: Sesi otomatis, struktur grid, dan grafik 3D (#5)
- BIN yang diedit, referensi, XDF, dan pengaturan checksum tersimpan otomatis di IndexedDB dan pulih setelah reload. **Reset sesi** menghapusnya dan memulai dari sample.
- Peringatan saat menutup halaman hanya muncul jika editan belum tersimpan di sesi, atau ada rekaman yang belum diekspor.
- `MapGrid` dipecah menjadi `useGridSelection`, `useGridClipboard`, dan `useCellEditor`; aksi tabel pindah ke `useMapActions`.
- Ketikan yang belum disimpan tidak lagi masuk ke sel lain bila pilihan berubah dari hex viewer.
- Surface 3D: pilihan dan titik live diperbarui bersama tanpa `plotly.react`, dengan jeda 120 ms. Beban CPU saat drag turun sekitar separuh.

## 2026-12-26: Prioritas menengah (#3)
- Checksum dihitung langsung dari BIN dengan CRC berbasis tabel: 4 MB dari sekitar 550 ms menjadi 11–22 ms.
- Compare hanya menghitung ulang item yang byte-nya berubah: 1.500 tabel dari sekitar 210 ms menjadi 6 ms.
- Tombol **Haluskan** di map editor dengan tiga tingkat kekuatan, mengikuti jarak axis.
- ELM327: PID yang timeout dicoba ulang dan jawaban terlambat dibuang. PID yang terus gagal dilewati; adapter yang diam total tetap dilaporkan.
- Aturan tracking issue, tasks, dan changelog di `CLAUDE.md`.

## 2026-12-25: Perbaikan audit (PR #2)
- XDF dan checksum sample tidak lagi menempel pada BIN pengguna.
- Escape membatalkan ketikan, Enter menyimpan sekali, salin-tempel memakai presisi penuh.
- Interpolasi mengikuti jarak axis.
- Konfirmasi sebelum rekaman yang belum diekspor dibuang; pesan ekspor checksum lebih jujur.
- Render lebih hemat di Toolbar, Compare, Checksum, dan Dashboard; CI untuk test dan build.

## 2026-12-25: Rilis awal (PR #1)
- Editor BIN/XDF, hex viewer, compare, checksum, grafik 3D, simulator, serial, dashboard, dan log.
