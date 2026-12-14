# DESIGN.md — Nusantara Wealth

> Dokumen arah desain dasar yang diekstrak dari aplikasi **Nusantara Wealth** yang sudah berjalan, dirapikan menjadi sistem desain yang konsisten dan siap dikembangkan lebih lanjut.

## 1. Identitas & Karakter Produk

- **Nama Produk**: Nusantara Wealth
- **Jenis Aplikasi**: Aplikasi manajemen keuangan pribadi, portofolio investasi, perencanaan utang/KPR, dan pembukuan akuntansi mandiri (mode Personal & Usaha/Audit).
- **Audiens**: Pengguna individu dan pemilik usaha mikro/mandiri di Indonesia yang membutuhkan ringkasan kas yang cepat dibaca serta akurasi buku besar (PSAK).
- **Kepribadian Visual**: Tenang, presisi, tepercaya seperti buku kas modern dan laporan finansial editorial, bukan tampilan startup AI yang penuh kilau atau gradasi dekoratif.
- **Dial**: `ENERGY 1 / RHYTHM 2 / MOTION 1`
  - **ENERGY 1 (Calm)**: Prioritas utama adalah keterbacaan angka, hirarki saldo, dan pengambilan keputusan finansial tanpa gangguan visual.
  - **RHYTHM 2 (Balanced)**: Struktur ruang kerja konsisten antar-tab, dengan variasi komposisi yang mengikuti kebutuhan tiap layar (misalnya ringkasan kekayaan bersih di atas, register tabel di bawah, bukan kartu seragam berulang).
  - **MOTION 1 (Minimal)**: Transisi halus hanya pada interaksi pengguna (hover, active, buka/tutup panel). Tidak ada animasi loop tanpa henti (`animate-pulse`, `animate-bounce`, `animate-ping` pada ikon/badge).

---

## 2. Mode Tema & Permukaan (Light-First)

Sesuai konfigurasi `ThemeContext.tsx` yang menonaktifkan dark mode, seluruh aplikasi termasuk layar autentikasi (`LoginScreen.tsx`) menggunakan **Light Mode** sebagai mode utama yang konsisten, dengan **sidebar gelap (`#0F172A`)** sebagai jangkar navigasi desktop yang memisahkan menu dari kanvas angka.

| Token | Nilai | Penggunaan |
|---|---|---|
| `--bg-canvas` | `#F8FAFC` (`slate-50`) | Latar utama ruang kerja dan layar login |
| `--bg-surface` | `#FFFFFF` | Permukaan kartu utama, tabel, dan modal |
| `--bg-subtle` | `#F1F5F9` (`slate-100`) | Permukaan sekunder (bar filter, header tabel, chip pasif) |
| `--bg-nav` | `#0F172A` (`slate-900`) | Jangkar sidebar desktop & drawer mobile |
| `--border-default` | `#E2E8F0` (`slate-200`) | Garis pemisah permukaan utama (maksimal 1 lapis kontainer) |
| `--border-strong` | `#CBD5E1` (`slate-300`) | Batas input, tombol sekunder, dan pemisah data |

---

## 3. Palet Warna (Terverifikasi WCAG AA)

Palet aktif dibatasi pada **2 warna inti netral + 1 aksen utama** ditambah warna status semantik yang hanya muncul untuk menandai kondisi keuangan nyata (surplus, defisit, peringatan).

### Warna Inti & Aksen
| Peran | Token / Hex | Kontras di `#FFFFFF` | Penggunaan |
|---|---|---|---|
| Teks Utama | `#0F172A` (`slate-900`) | 17.85:1 (PASS AA) | Judul, angka saldo utama, label penting |
| Teks Sekunder | `#475569` (`slate-600`) | 7.58:1 (PASS AA) | Deskripsi, subjudul, label kolom |
| Teks Muted (Minimum) | `#64748B` (`slate-500`) | 4.76:1 (PASS AA) | Keterangan bantu, timestamp, caption (gantikan `slate-400` yang gagal 2.56:1) |
| Aksen Utama | `#1D4ED8` (`blue-700`) / `#2563EB` (`blue-600`) | 6.70:1 / 5.17:1 (PASS AA) | Item navigasi aktif, CTA primer, tautan fokus |

### Warna Status Semantik (Hanya untuk Makna Data)
| Status | Teks di `#FFFFFF` | Latar Lembut | Kontras Teks |
|---|---|---|---|
| Positif / Surplus / Lunas | `#047857` (`emerald-700`) | `#ECFDF5` (`emerald-50`) | 5.48:1 (PASS AA) |
| Peringatan / Mendekati Batas | `#B45309` (`amber-700`) | `#FFFBEB` (`amber-50`) | 5.02:1 (PASS AA) |
| Negatif / Defisit / Kritis | `#BE123C` (`rose-700`) | `#FFF1F2` (`rose-50`) | 6.42:1 (PASS AA) |

**Aturan Restraint Warna:**
- Hindari mencampur `indigo`, `purple`, `violet`, `teal`, `cyan`, `orange`, `pink` secara bebas di halaman yang sama.
- Jangan gunakan gradasi biru-ungu atau orb blur latar belakang (`blur-3xl`).
- Warna status selalu dipasangkan dengan teks atau ikon yang jelas, tidak pernah warna saja.

---

## 4. Tipografi & Angka Finansial

- **Sans Utama**: `Plus Jakarta Sans` (untuk keterbacaan antarmuka Bahasa Indonesia yang modern dan tegas, menggantikan default sistem generik), fallback `system-ui, sans-serif`.
- **Angka & Monospace**: `IBM Plex Mono` atau `tabular-nums` pada angka mata uang (`Rp`), saldo GL, dan tanggal agar kolom angka sejajar vertikal saat dipindai.
- **Skala Minimum**:
  - Tidak ada teks di bawah `12px` (`text-xs`) untuk informasi yang harus dibaca pengguna (gantikan `text-[9px]` dan `text-[10px]`).
  - Batasi `uppercase tracking-wider` hanya pada label grup sidebar atau header tabel kecil, bukan tersebar di setiap label kartu.
  - Gunakan satu `<h1>` per tampilan aktif yang tetap terlihat di mobile maupun desktop.

---

## 5. Radius, Elevasi & Kepadatan

- **Skala Radius**:
  - `6px` (`rounded-md`): Badge status, tag kategori, input kompak.
  - `8px` (`rounded-lg`): Tombol, item navigasi, field formulir.
  - `12px` (`rounded-xl`): Kartu utama, panel analisis, modal.
  - `9999px` (`rounded-full`): Hanya avatar inisial pengguna.
- **Elevasi (Shadow)**:
  - Kartu data di ruang kerja duduk rata (`border` tipis tanpa `shadow-lg`/`shadow-xl`).
  - Shadow hanya dipakai untuk elemen yang benar-benar melayang di atas kanvas: modal, dropdown, tooltip, dan toast.
- **Anti Nested-Box**: Maksimal 1 kontainer berbingkai per kelompok konten. Gunakan spasi putih (`gap-6`, `space-y-6`) dan tipografi untuk mengelompokkan sub-bagian.

---

## 6. Interaksi, Aksesibilitas & Responsivitas Mobile

- **Kursor & Fokus**: Atur `cursor: pointer` pada seluruh elemen interaktif aktif dan `cursor: not-allowed` pada kontrol `:disabled` di base layer `src/index.css`. Fokus keyboard menggunakan `:focus-visible` dengan ring kontras minimal 3:1.
- **Keyboard & Modal**: Seluruh modal dan mobile drawer wajib bisa ditutup dengan tombol `Escape` dan mengembalikan fokus ke tombol pemicu.
- **Reduced Motion**: Semua keyframe CSS dan animasi `motion/react` wajib menghormati `prefers-reduced-motion: reduce`.
- **Target Sentuh Mobile**: Semua tombol dan kontrol interaktif di layar sentuh memiliki area tekan minimal `44x44px` dengan jarak aman antar tombol.
- **Navigasi Mobile**: Tombol menu menyertakan label `"Menu"` yang terlihat, drawer mobile menggunakan unit `dvh` (bukan `vh`), dan tidak memaksa wrapper 12-kolom di layar sempit.

---

## 7. Nada Bahasa (Copywriting)

- Bahasa Indonesia lugas, profesional, dan langsung pada fakta keuangan.
- Bebas karakter em dash (`—`), buzzword AI (`Cerdas`, `AI Powered`, `Revolusioner`, `Seamless`), dan emoji dekoratif (`💡`, `🚨`, `🎉`, `🔒`) di dalam teks UI.
- Status kosong, memuat, dan galat selalu menjelaskan penyebab dan tindakan berikutnya.

---

## 8. Motif Identitas

Motif identitas **Nusantara Wealth** adalah **ketepatan buku besar**: tipografi angka `tabular-nums` yang rapi, pemisahan tegas antara jangkar navigasi gelap (`#0F172A`) dan kanvas laporan terang (`#F8FAFC`/`#FFFFFF`), serta satu warna aksen biru (`#2563EB`) yang hanya muncul pada tindakan utama dan penanda lokasi aktif.
