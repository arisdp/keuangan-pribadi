---
name: "Nusantara Wealth"
description: "Sistem desain manajemen keuangan pribadi dan pembukuan personal berbasis Master Kategori tunggal dengan fokus keterbacaan angka, hirarki saldo, dan interaksi tenang."
---

# Nusantara Wealth Design System

## Overview

Nusantara Wealth adalah aplikasi manajemen keuangan pribadi, portofolio investasi, perencanaan utang/KPR, dan pembukuan personal mandiri (**Mode Ringkas** dan **Mode Lengkap** — keduanya tanpa ketergantungan COA) untuk pengguna individu dan keluarga di Indonesia yang membutuhkan ringkasan kas yang cepat dibaca serta konsistensi laporan keuangan lintas tab (`Rp 0` selisih).

Kepribadian visual aplikasi adalah **Minimalism & Corporate Ledger Modern**: tenang, presisi, tepercaya seperti buku kas modern dan laporan finansial editorial, bukan tampilan startup AI yang penuh kilau atau gradasi dekoratif. Motif identitasnya adalah **ketepatan buku besar**: keterbacaan angka `tabular-nums`, hirarki saldo yang tegas, pemisahan jelas antara jangkar navigasi gelap (`#0F172A`) dan kanvas laporan terang (`#F8FAFC`/`#FFFFFF`), serta satu warna aksen biru untuk tindakan utama.

- **Dial Desain:** `ENERGY 1 / RHYTHM 2 / MOTION 1`
  - **ENERGY 1 (Calm):** Prioritas utama adalah keterbacaan angka, hirarki saldo, dan pengambilan keputusan finansial tanpa gangguan visual.
  - **RHYTHM 2 (Balanced):** Struktur ruang kerja konsisten antar-tab, dengan variasi komposisi yang mengikuti kebutuhan tiap layar (misalnya ringkasan kekayaan bersih di atas dan register tabel di bawah, bukan kartu seragam berulang).
  - **MOTION 1 (Minimal):** Transisi halus hanya pada interaksi pengguna. Tidak ada animasi loop tanpa henti.
- **Mode Tema (Light-First):** Sesuai konfigurasi `ThemeContext.tsx` yang menonaktifkan dark mode, seluruh aplikasi termasuk layar autentikasi (`Login`) menggunakan **Light Mode** sebagai mode utama yang konsisten, dengan jangkar navigasi gelap (`#0F172A`) yang memisahkan menu dari kanvas angka.

## Colors

Palet aktif dibatasi pada **2 warna inti netral + 1 aksen utama** (`#1D4ED8` / `#2563EB`) ditambah warna status semantik yang hanya digunakan untuk menandai kondisi keuangan nyata (surplus, mendekati batas anggaran, atau defisit). Semua kombinasi warna utama telah terverifikasi WCAG AA.

- **Primary & Primary Container:** `#1D4ED8` (`blue-700`, kontras 6.70:1 di `#FFFFFF`) dan `#2563EB` (`blue-600`, kontras 5.17:1) digunakan untuk item navigasi aktif, tombol tindakan utama (`Catat Transaksi`), dan tautan fokus, dengan latar lembut `#EFF6FF` (`blue-50`) untuk badge/status aktif.
- **Nav & Dark Focused Surface:** Permukaan gelap `#0F172A` (`slate-900`) untuk sidebar desktop, header navigasi tablet, drawer mobile, dan kartu sinkronisasi ledger, serta `#020617` (`slate-950`) untuk latar terfokus (halaman gelap/sub-panel internal) dengan batas `#1E293B` (`slate-800`).
- **Semantic Status:** Hijau zamrud (`#047857`, kontras 5.48:1) untuk surplus dan lunas, kuning amber (`#B45309`, kontras 5.02:1) untuk peringatan anggaran, dan merah rose (`#BE123C`, kontras 6.42:1) untuk defisit atau tagihan jatuh tempo. Pada permukaan gelap terfokus, gunakan varian aksen lembut transparan (`blue-500/15`, `emerald-500/15`, `amber-500/15`, `rose-950/60`) dengan teks terang (`-300`).
- **Aturan Restraint Warna:** Hindari mencampur `indigo`, `purple`, `violet`, `teal`, `cyan`, `orange`, atau `pink` secara bebas di halaman yang sama. Jangan gunakan gradasi biru-ungu atau orb blur latar belakang (`blur-3xl`). Warna status selalu dipasangkan dengan label teks atau ikon yang jelas, tidak pernah warna saja.

```yaml
colors:
  nav-bg: "#0F172A"
  nav-bg-deep: "#020617"
  on-nav: "#F8FAFC"
  nav-muted: "#94A3B8"
  nav-active: "#1E293B"
  primary-tint: "#EFF6FF"
  positive: "#047857"
  on-positive: "#FFFFFF"
  positive-container: "#ECFDF5"
  on-positive-container: "#064E3B"
  warning: "#B45309"
  on-warning: "#FFFFFF"
  warning-container: "#FFFBEB"
  on-warning-container: "#78350F"
  negative: "#BE123C"
  on-negative: "#FFFFFF"
  negative-container: "#FFF1F2"
  on-negative-container: "#881337"
  light:
    primary: "#1D4ED8"
    on-primary: "#FFFFFF"
    primary-container: "#2563EB"
    on-primary-container: "#FFFFFF"
    secondary: "#4D5B94"
    on-secondary: "#FFFFFF"
    secondary-container: "#DCE1FF"
    on-secondary-container: "#1D2C63"
    background: "#F8FAFC"
    on-background: "#0F172A"
    surface: "#FFFFFF"
    surface-container-low: "#F1F5F9"
    surface-container: "#E2E8F0"
    surface-container-high: "#CBD5E1"
    on-surface: "#0F172A"
    on-surface-variant: "#475569"
    outline: "#64748B"
    outline-variant: "#E2E8F0"
  dark:
    primary: "#B7C4FF"
    on-primary: "#002682"
    primary-container: "#1D4ED8"
    on-primary-container: "#FFFFFF"
    secondary: "#B7C4FF"
    on-secondary: "#1D2C63"
    secondary-container: "#35437B"
    on-secondary-container: "#DCE1FF"
    background: "#0F172A"
    on-background: "#F8FAFC"
    surface: "#1E293B"
    surface-container-low: "#0F172A"
    surface-container: "#334155"
    surface-container-high: "#475569"
    on-surface: "#F8FCFF"
    on-surface-variant: "#CBD5E1"
    outline: "#94A3B8"
    outline-variant: "#334155"
```

## Typography

Sistem tipografi memadukan **Plus Jakarta Sans** untuk judul dan metrik utama agar antarmuka Bahasa Indonesia terasa modern dan tegas (fallback `system-ui, sans-serif`), **Commissioner** untuk teks fungsional dan label antarmuka dengan tingkat keterbacaan tinggi di layar kecil, serta **IBM Plex Mono** dengan fitur `tabular-nums` untuk angka mata uang (`Rp`), saldo dompet, persentase rasio, dan tanggal transaksi agar kolom angka sejajar vertikal saat dipindai.

- Tidak ada teks informasi di bawah `12px` (`text-xs`); hindari ukuran mikro seperti `9px` atau `10px`.
- Batasi `uppercase tracking-wider` hanya pada label grup sidebar atau header tabel kecil, bukan tersebar di setiap label kartu.
- Setiap tampilan aktif memiliki satu `<h1>` yang tetap terlihat jelas di desktop, tablet, maupun mobile.

```yaml
typography:
  display-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Commissioner"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Commissioner"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Commissioner"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Commissioner"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-lg:
    fontFamily: "IBM Plex Mono"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.25px
    fontFeature: "'tnum' 1"
  mono-md:
    fontFamily: "IBM Plex Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
    fontFeature: "'tnum' 1"
```

## Layout & Spacing

Tata letak menggunakan **Fluid Grid** pada perangkat mobile (`< 640px`, 1 kolom `grid-cols-1`, `flex-col`), **2-Column Compact Grid** pada `sm:` (`>= 640px`), **Collapsible Sidebar + 2/3-Column Symmetric Grid** pada tablet (`md: >= 768px`), **Fixed Sidebar + Fluid Workspace** pada desktop (`lg: >= 1024px`, `lg:grid-cols-[minmax(240px,260px)_minmax(0,1fr)]`), dan toolbar satu baris pada layar lebar (`xl: >= 1280px`, maks kontainer `1280px` / `80rem`). Skala spasi berbasis kelipatan `4px` dan `8px` menjaga ritme yang konsisten.

- **Anti Nested-Box:** Maksimal satu kontainer berbingkai per kelompok konten. Gunakan spasi putih (`24px` / `gap-6`) dan hirarki tipografi untuk memisahkan sub-bagian di dalam kartu.
- **Aturan Anti-Tumpuk Mobile:**
  - **Satu Sumber Indentasi Pohon:** Jangan menggabungkan `ml-*` pada wadah anak sekaligus inline `paddingLeft` pada baris anak. Gunakan satu sumber saja: `border-l ml-2.5 sm:ml-4 pl-2 sm:pl-3`.
  - **Susun Vertikal di Mobile (`flex-col` -> `md:flex-row`):** Baris item dengan ikon, nama, metadata, dan tombol aksi harus memisahkan baris teks (`w-full min-w-0 flex-1`) dan baris tombol aksi (di bawahnya dengan `border-t` halus pada mobile, lalu rata kanan pada `md:`).
  - **Perlindungan Flex Item:** Beri `min-w-0` pada kontainer teks, `shrink-0` pada ikon/badge pendek, `break-words sm:truncate` pada nama kategori/akun, dan hindari separator titik (`·`) berdiri sendiri di `flex-wrap`.
  - **Simetri Grid Dua Kolom Tablet:** Hindari `md:pr-*` sepihak ketika grid sudah memakai `gap-*`. Gunakan padding seragam (`p-6 md:p-8 lg:p-9`), gap terkalibrasi (`gap-6 md:gap-8 lg:gap-10`), dan `flex flex-col justify-between min-w-0`.
- **Kursor, Fokus & Aksesibilitas:** Atur `cursor: pointer` pada seluruh elemen interaktif aktif dan `cursor: not-allowed` pada kontrol `:disabled`. Fokus keyboard menggunakan `:focus-visible` dengan outline `#2563EB` (`2px`, offset `2px`). Tombol non-submit wajib mencantumkan `type="button"`, kontrol expandable/dropdown menyertakan `aria-expanded`, `aria-controls`, `aria-haspopup`, atau `aria-pressed`, dan status dinamis (auto-save, toast) memakai `aria-live="polite"`.
- **Keyboard & Modal:** Seluruh modal dan mobile drawer wajib bisa ditutup dengan tombol `Escape` dan mengembalikan fokus ke tombol pemicu.
- **Target Sentuh & Navigasi Mobile:** Semua tombol dan kontrol interaktif di layar sentuh memiliki area tekan minimal `44x44px` dengan jarak aman antar tombol. Tombol menu mobile menyertakan label `"Menu"` yang terlihat, drawer mobile menggunakan unit `dvh` (bukan `vh`), dan tidak memaksa wrapper 12-kolom di layar sempit.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

Permukaan data di ruang kerja duduk rata di atas kanvas (`#F8FAFC`) menggunakan batas garis tipis (`1px solid #E2E8F0` untuk pemisah permukaan utama dan `#CBD5E1` untuk batas input, tombol sekunder, serta pemisah data) tanpa bayangan berat (`shadow-lg` atau `shadow-xl`). Shadow hanya dipakai untuk elemen yang benar-benar melayang di atas kanvas seperti modal, dropdown filter, tooltip, toast, dan drawer navigasi mobile. Untuk kartu gelap terfokus (`#0F172A`), elevasi menggunakan bayangan berlapis halus (`0 20px 44px -16px rgba(2, 6, 23, 0.72)` default, dan aksen biru lembut saat hover).

## Shapes

Bentuk sudut membulat secara terukur untuk membedakan elemen kontrol kecil dari kontainer data utama, tanpa sudut yang terlalu bulat kecuali untuk avatar inisial pengguna:

- `6px` (`sm`): Badge status, tag kategori, input kompak.
- `8px` (`DEFAULT`): Tombol, item navigasi, field formulir.
- `12px` (`md`): Kartu utama, panel analisis, modal.
- `16px` (`lg`): Kartu sorotan besar atau modal utama.
- `9999px` (`full`): Hanya avatar inisial pengguna.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

## Motion & Micro-interaction

Gerakan bersifat cepat, fungsional, dan semua keyframe CSS serta animasi `motion/react` wajib menghormati `prefers-reduced-motion: reduce` (melalui `useReducedMotion()` atau media query CSS yang menonaktifkan pergeseran `transform`). Transisi hanya terjadi pada respons interaksi pengguna dengan durasi singkat. Tidak ada animasi loop tanpa henti (`animate-pulse`, `animate-bounce`, `animate-ping` pada ikon atau badge). Jika elemen memakai `motion.*` untuk `y`, `scale`, atau `boxShadow`, jangan sisakan kelas Tailwind `hover:scale-*` atau `hover:-translate-y-*` pada elemen yang sama.

- **Preset Fisika Spring Resmi (`motion/react`):**
  - **Card Hover Lift & Scale:** `whileHover={{ y: -6, scale: 1.016 }}`, `whileTap={{ y: -2, scale: 1.005 }}` (spring `stiffness: 320, damping: 24, mass: 0.78`).
  - **Expand / Collapse Drawer:** `<AnimatePresence initial={false}>`, `height: 0 -> 'auto'` + `opacity` + `staggerChildren: 0.045` (buka `stiffness: 280, damping: 21`; tutup `stiffness: 360, damping: 28`).
  - **Chevron / Icon Toggle:** Rotasi `0deg -> 180deg` dengan skala `1 -> 1.08` (`stiffness: 440, damping: 19, mass: 0.65`).
  - **Tactile Button Press:** `whileTap={{ scale: 0.96 }}` hingga `0.98`.
- **Keyframe Global (`src/index.css`):** `slideIn` (`0.25s`), `fadeIn` (`0.25s`), dan `highlightRow` (`2.4s` sorotan baris `#2563EB` untuk transaksi baru/terkait).

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Nada Bahasa:** Bahasa Indonesia lugas, profesional, dan langsung pada fakta keuangan.
- **Batasan Copywriting:** Bebas karakter em dash (`—`), buzzword AI (`Cerdas`, `AI Powered`, `Revolusioner`, `Seamless`), dan emoji dekoratif di dalam teks UI.
- **Status Kosong, Memuat & Galat:** Selalu menjelaskan penyebab dan tindakan berikutnya dengan jelas.
- **Kapitalisasi & Label Tindakan:** Sentence case untuk judul halaman, label kartu, dan tombol tindakan (`Catat Transaksi`, `Lihat Semua Mutasi`, `Mode Lengkap`). Selalu gunakan kata kerja yang jelas tujuannya (`Catat Transaksi`, `Ekspor Laporan`, `Atur Anggaran`), bukan kata umum seperti `OK` atau `Lanjut`.
- **Format Angka & Tanggal:** Format mata uang Rupiah Indonesia (`Rp 142.850.000`) dengan pemisah ribuan titik dan perataan `tabular-nums`, serta tanggal ringkas Bahasa Indonesia (`16 Des 2026`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`

### Pola & Komponen Bersama Repositori (`src/components/`)

- **Ikonografi & Badge Keuangan:** Menggunakan `lucide-react` dengan ketebalan garis seragam dipadukan dengan komponen bersama `CategoryIconBadge`, `AccountBrandBadge` (badge brand bank/e-wallet/transportasi di `FinanceIcons.tsx`), `IconPickerButton`, dan `FormattedNumberInput` (tanpa lencana COA).
- **Visualisasi Data:** `Recharts` dan `D3` dengan tooltip serta label angka wajib memakai `font-mono tabular-nums`.
- **Kartu Sinkronisasi & Status Ledger (`src/App.tsx`):** Permukaan gelap `#0F172A`, header dengan dropdown status ARIA (`Aktif`, `Tertunda`, `Selesai`), grid dua kolom simetris (ringkasan sesi di kiri; sub-kategori Properti/Kendaraan + detail metadata expandable dengan auto-save `320ms` ke `localStorage` di kanan).
- **Master Kategori Tunggal & Katalog Referensi:** Pohon hirarki `renderTreeNodes` (`flex-col md:flex-row`) dengan *rename* langsung, arsip non-destruktif, dan `systemRole`, grid kartu `grid-cols-1 sm:grid-cols-2 md:grid-cols-3`, serta kebersihan UI produksi tanpa fitur debug skema internal maupun pemilih COA.
