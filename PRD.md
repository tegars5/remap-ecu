# PRD: Remap ECU Motor

## Tujuan
Aplikasi web lokal bergaya TunerPro RT untuk membaca, mengedit, membandingkan, dan menganalisis
file binary ECU sepeda motor. Semua data diproses di browser; tidak ada file yang diunggah ke server.

## Pengguna
- Tuner/mekanik yang sudah punya dump `.bin` beserta definisi `.xdf`.
- Pelajar yang ingin memahami remapping lewat simulator, tanpa motor atau kabel.

## Kebutuhan fungsional
| ID | Fitur | Kriteria terima |
|---|---|---|
| F1 | Baca/tulis BIN | Buka `.bin`, edit, ekspor; byte di luar editan tidak berubah (kecuali checksum) |
| F2 | Parser XDF | Tables, constants, flags, kategori, base offset, axis (embedded/label/link), persamaan MATH |
| F3 | Hex viewer | Pilihan sel <-> byte tersinkron dua arah; byte bisa diedit |
| F4 | Compare | Daftar item & region yang berbeda, tampilan delta, salin item dari referensi |
| F5 | Checksum | Algoritma modular (sum, XOR, CRC); verifikasi dan koreksi |
| F6 | Map editor | Heatmap, multi-cell `+ - * % =`, interpolasi H/V, copy/paste, undo/redo |
| F7 | Grafik 3D | Surface interaktif yang mengikuti editan; tabel satu baris memakai grafik garis |
| F8 | Akuisisi data | Web Serial (stream teks & ELM327) serta ECU Simulator |
| F9 | Dashboard | Gauge RPM, TPS, AFR, suhu coolant; grafik live |
| F10 | Tracing & log | Sorot sel aktif, rekam, impor/ekspor CSV, playback dengan kecepatan & seek |
| F11 | Sample project | BIN stock, BIN tuned, XDF, dan log CSV dimuat otomatis |

## Kebutuhan non-fungsional
- Kesalahan input (XDF rusak, alamat di luar BIN) tampil sebagai pesan, tidak membuat aplikasi crash.
- Item dengan persamaan yang tidak didukung menjadi read-only, tidak ditebak.
- Logika inti murni (tanpa React/DOM kecuali parser XML) dan diuji dengan Vitest.

## Di luar cakupan
- Flashing/dumping ECU, emulasi ROM hardware, bypass immobilizer atau seed-key.
- Protokol diagnostik khusus pabrikan (dapat ditambahkan sebagai `DataSource` baru).
- Plugin checksum biner TunerPro (`.dll`).

## Catatan keselamatan
Sample adalah ECU fiktif dan **tidak boleh** di-flash ke motor. Hasil edit harus diverifikasi di dyno dengan
wideband AFR, dan dump asli harus selalu disimpan.
