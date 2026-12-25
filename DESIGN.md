# DESIGN: Dark Engineering Tool

## Prinsip
Alat kerja yang rapi dan lega di layar laptop (1280×720 ke atas). Angka adalah konten utama. Kedalaman berasal dari permukaan berlapis dan garis 1px, tanpa gradien atau glow; bayangan hanya untuk yang melayang (menu, notifikasi).

## Token (didefinisikan di `src/index.css`)
| Token | Nilai | Pakai |
|---|---|---|
| `bg` | `#0a0c0f` | area kerja, isian |
| `panel` | `#101318` | header, sidebar, bar bawah, dialog |
| `card` | `#171b21` | kartu, tombol, permukaan grafik |
| `elevated` | `#222831` | menu, notifikasi, hover, header tabel |
| `line` / `edge` | `#252b34` / `#38424e` | garis biasa / garis hover dan elemen melayang |
| `ink` / `dim` | `#e8ebef` / `#9ba6b3` | teks utama / sekunder |
| `accent` | `#f08c2e` | aksi utama, pilihan, sel aktif tracing |
| `good` / `warn` / `bad` | `#3fb56b` / `#e0b020` / `#f27474` | status, selalu disertai teks |

Warna di Plotly (`Surface3D.tsx`) harus ditulis sebagai hex; samakan bila token berubah. SVG memakai `var(--color-…)`.

Font: sans sistem untuk UI, monospace dengan angka tabular (`.num`) untuk data.
Radius: `rounded-md` untuk kontrol, `rounded-lg` untuk kartu dan menu, `rounded-xl` untuk dialog, 3px untuk sel tabel.
Jarak: kelipatan 4px; kontrol setinggi 28px dengan jarak 8px.

## Komponen
| Kelas | Pakai |
|---|---|
| `.btn` | sekunder, bawaan |
| `.btn-primary` | aksi utama: Terapkan, Mulai, Ekspor, simpan dialog. Satu per kelompok kontrol |
| `.btn-ghost` | aksi ringan dan ikon |
| `.btn-danger` | menghapus, atau menghentikan rekaman |
| `.btn-on` | toggle yang sedang aktif |
| `.seg` | pilihan eksklusif yang menempel, memakai `aria-pressed` |
| `.pill` + `<Dot>` | status: titik warna dan teks |
| `.card`, `.bar`, `.field`, `.head` | permukaan, baris kontrol, isian, judul kelompok |

Ikon berasal dari `Icon.tsx` (SVG inline, garis 2px) dan selalu dekoratif; tombol yang hanya berisi ikon wajib punya `aria-label` dan `title`. Aksi yang jarang dipakai masuk ke `<Menu>`.

## Warna data
- **Heatmap & surface 3D:** satu hue biru, gelap ke terang (nilai rendah ke tinggi). Bukan pelangi, sehingga urutan nilai terbaca dan sorotan oranye tracing tetap jelas.
- **Delta compare:** divergen biru (turun), abu-abu (nol), merah (naik).
- **Kanal log:** RPM `#3987e5`, TPS `#d95926`, AFR `#199e70`, ECT `#c98500`. Warna mengikuti kanal, tidak pernah berubah.
- Tiap kanal punya grafik sendiri; tidak ada grafik dua sumbu Y.

## Tata letak
- Header dan bar real-time masing-masing satu baris mulai lebar 1280px. Lebar status dibuat tetap agar tombol tidak bergeser.
- Daftar parameter di kiri (224px); area kerja bertab di tengah.
- Editor: tabel dan grafik berdampingan. Tabel mendapat lebar agar semua kolom terbaca (maksimum 72%), grafik sisanya. Tabel satu baris ditumpuk di atas kurvanya.
- Panel Hex di editor tertutup secara default; tingginya 120–480px dan tidak melebihi setengah area editor.
- Smoke test menjaga aturan ini di 1280×720 dan 1440×900.

## Interaksi
- Grid: drag/Shift untuk memilih, panah untuk pindah, ketik angka untuk mengisi, `Ctrl+Z/Y`, `Ctrl+C/V`.
- Menu: panah, Home, dan End untuk pindah, Escape untuk menutup.
- Semua kontrol bisa difokus dengan keyboard dan memiliki label.
