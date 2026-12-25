# DESIGN: Industrial Dark Mode

## Prinsip
Alat bengkel: padat, kontras tinggi, tanpa ornamen. Angka adalah konten utama. Sudut maksimal 4px, garis 1px, tanpa gradien atau glow.

## Token (didefinisikan di `src/index.css`)
| Token | Nilai | Pakai |
|---|---|---|
| `bg` | `#0d1013` | latar aplikasi |
| `panel` | `#14181d` | panel & permukaan grafik |
| `raised` | `#1d232a` | tombol, header |
| `line` | `#2c343d` | garis |
| `ink` / `dim` | `#e6e9ec` / `#9aa5b1` | teks utama / sekunder |
| `accent` | `#f08c2e` | aksi, pilihan, sel aktif tracing |
| `good` / `warn` / `bad` | `#3fb56b` / `#e0b020` / `#ef5b5b` | status, selalu disertai teks |

Font: sans sistem untuk UI, monospace dengan angka tabular untuk data.

## Warna data
- **Heatmap & surface 3D:** satu hue biru, gelap ke terang (nilai rendah ke tinggi). Bukan pelangi, sehingga urutan nilai terbaca dan sorotan oranye tracing tetap jelas.
- **Delta compare:** divergen biru (turun), abu-abu (nol), merah (naik).
- **Kanal log:** RPM `#3987e5`, TPS `#d95926`, AFR `#199e70`, ECT `#c98500`. Warna mengikuti kanal, tidak pernah berubah.
- Tiap kanal punya grafik sendiri; tidak ada grafik dua sumbu Y.

## Tata letak
Toolbar atas; daftar parameter di kiri; area kerja bertab di tengah (Editor, Hex, Compare, Checksum, Dashboard); bar real-time di bawah yang selalu tampak.

## Interaksi
- Grid: drag/Shift untuk memilih, panah untuk pindah, ketik angka untuk mengisi, `Ctrl+Z/Y`, `Ctrl+C/V`.
- Semua kontrol bisa difokus dengan keyboard dan memiliki label.
