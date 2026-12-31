---
name: "Nusantara Wealth (AdminLTE Modern + AdminDek)"
description: "Sistem desain administratif berkontras tinggi untuk Nusantara Wealth yang memadukan struktur teratur AdminLTE Modern, aksen cobalt-blue dan teal AdminDek, navigasi gelap slate-navy, serta permukaan kertas terang untuk pembukuan keuangan pribadi berbasis Master Kategori tunggal."
---

# Nusantara Wealth Design System

## Overview

Nusantara Wealth menerapkan arah visual **AdminLTE Modern + AdminDek** yang diadaptasi penuh untuk aplikasi manajemen keuangan pribadi, portofolio investasi, perencanaan utang/KPR, dan pembukuan personal mandiri (**Mode Ringkas** dan **Mode Lengkap**, keduanya berbasis Master Kategori tunggal tanpa COA).

Sistem ini memadukan tata letak administratif terstruktur dengan identitas warna cobalt-blue (`#0054CD` / `#4680FF`) dan teal (`#006B58` / `#1ABC9C`), jangkar sidebar gelap slate-navy (`#263544`), serta permukaan kartu kertas terang (`#FFFFFF`) di atas kanvas biru-kertas sejuk (`#F7F9FF`). Fokus utamanya adalah keterbacaan angka `tabular-nums`, hirarki saldo yang tegas, konsistensi lintas tab laporan (`Rp 0` selisih), dan interaksi operasional yang tenang.

- **Dial Desain:** `ENERGY 1 / RHYTHM 2 / MOTION 1`
  - **ENERGY 1 (Calm):** Keterbacaan nominal, hirarki saldo, dan pengambilan keputusan finansial menjadi prioritas utama tanpa kilau atau dekorasi berlebihan.
  - **RHYTHM 2 (Balanced):** Struktur shell konsisten antar-tab, dengan variasi komposisi mengikuti kebutuhan tiap modul (misalnya Master-Detail 4+8 pada Rekening & Dompet, atau ringkasan metrik di atas register tabel pada Transaksi dan Laporan).
  - **MOTION 1 (Minimal):** Gerakan cepat dan fungsional hanya sebagai umpan balik interaksi pengguna. Tidak ada animasi loop dekoratif.
- **Mode Tema (Light-First):** Sesuai `src/ThemeContext.tsx`, tampilan produksi menggunakan **Light Mode** sebagai kanvas utama yang konsisten (termasuk layar `LoginScreen`), dengan navigasi gelap slate-navy (`#263544`) yang memisahkan menu secara tegas dari kanvas data terang (`#F7F9FF`). Token `dark` pada YAML disimpan sebagai spesifikasi referensi resmi jika dukungan tema gelap diaktifkan di masa mendatang.

## Colors

Palet berasal langsung dari identitas cobalt-blue primary (`#4680FF` disesuaikan ke `#0054CD` agar lolos WCAG AA `6.67:1` di atas `#FFFFFF`) dan teal secondary (`#1ABC9C` disesuaikan ke `#006B58`, rasio `6.47:1` di atas `#FFFFFF`), dipasangkan dengan rel navigasi slate-navy (`#263544`) dan kanvas kertas sejuk (`#F7F9FF`). Warna status semantik (`success`, `warning`, `info`, `error`) dibatasi ketat untuk status operasional, badge, dan indikator tren.

- **Primary (`#0054CD` / container `#2E6DEC`):** Tombol tindakan utama (`Catat Cepat`, `Simpan Rekening`, `Ekspor Laporan`), item navigasi aktif di sidebar, indikator fokus keyboard, dan tautan primer.
- **Secondary (`#006B58` / container `#6CF7D4`):** Arus kas masuk positif, saldo surplus, kartu dompet tunai, dan penekanan sekunder yang membutuhkan kontras jelas di atas kartu putih.
- **Tertiary (`#934600` / container `#B95A00`):** Aksen penanda kategori khusus atau peringatan hangat saat dibedakan dari status operasional standar.
- **Sidebar & Inverse Surface (`#263544` / `#1D2A37` / `#233241`):** Rel navigasi desktop (`AppSidebar`), drawer mobile (`AppHeaderAndMobileDrawer`), lingkaran tombol tambah sekunder, serta kontainer toast notifikasi (`GlobalToastContainer`). Teks `#E9EFF5` (`10.82:1`) dan muted `#A9B7D0` (`6.19:1`) di atas `#263544` seluruhnya memenuhi WCAG AA.
- **Semantic Status:** `success` (`#15803D`, `5.02:1` dengan `#FFFFFF`), `warning` (`#B45309`, `5.02:1` dengan `#FFFFFF`), `info` (`#0369A1`, `5.93:1` dengan `#FFFFFF`), dan `error` (`#BA1A1A`, `6.46:1` dengan `#FFFFFF`). Warna status selalu dipasangkan dengan teks atau ikon yang eksplisit, tidak pernah mengandalkan warna saja.
- **Aturan Restraint Warna:** Batasi warna aktif per layar pada 2 warna merek inti (`primary`, `secondary`) ditambah netral permukaan dan status semantik nyata. Hindari mencampur warna Tailwind generik acak (`purple`, `violet`, `pink`, `cyan`) atau gradasi dekoratif tanpa tujuan hirarki.

```yaml
colors:
  success: "#15803D"
  on-success: "#FFFFFF"
  warning: "#B45309"
  on-warning: "#FFFFFF"
  info: "#0369A1"
  on-info: "#FFFFFF"
  sidebar-bg: "#263544"
  sidebar-surface: "#1D2A37"
  sidebar-text: "#E9EFF5"
  sidebar-muted: "#A9B7D0"
  sidebar-border: "#324354"
  light:
    primary: "#0054CD"
    on-primary: "#FFFFFF"
    primary-container: "#2E6DEC"
    on-primary-container: "#FEFCFF"
    secondary: "#006B58"
    on-secondary: "#FFFFFF"
    secondary-container: "#6CF7D4"
    on-secondary-container: "#00705C"
    tertiary: "#934600"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#B95A00"
    on-tertiary-container: "#FFFBFF"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F7F9FF"
    on-background: "#0D1D2B"
    surface: "#F7F9FF"
    surface-dim: "#CCDCEF"
    surface-bright: "#F7F9FF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#EDF4FF"
    surface-container: "#E3EFFF"
    surface-container-high: "#DAEAFE"
    surface-container-highest: "#D4E4F8"
    on-surface: "#0D1D2B"
    surface-variant: "#DFE2F3"
    on-surface-variant: "#424654"
    outline: "#737786"
    outline-variant: "#C3C6D7"
    inverse-surface: "#233241"
    inverse-on-surface: "#E8F2FF"
    inverse-primary: "#B2C5FF"
  dark:
    primary: "#B2C5FF"
    on-primary: "#002C72"
    primary-container: "#5B8CFF"
    on-primary-container: "#001C4F"
    secondary: "#4EDDBB"
    on-secondary: "#00382C"
    secondary-container: "#00B596"
    on-secondary-container: "#003F33"
    tertiary: "#FFB688"
    on-tertiary: "#512400"
    tertiary-container: "#E17211"
    on-tertiary-container: "#361600"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#051522"
    on-background: "#D4E4F8"
    surface: "#051522"
    surface-dim: "#051522"
    surface-bright: "#2C3B4A"
    surface-container-lowest: "#010F1D"
    surface-container-low: "#0D1D2B"
    surface-container: "#11212F"
    surface-container-high: "#1C2B3A"
    surface-container-highest: "#273645"
    on-surface: "#D4E4F8"
    surface-variant: "#424654"
    on-surface-variant: "#C3C6D7"
    outline: "#8C90A0"
    outline-variant: "#424654"
    inverse-surface: "#D4E4F8"
    inverse-on-surface: "#233241"
    inverse-primary: "#0056D2"
```

## Typography

**Source Sans 3** memimpin seluruh heading, judul halaman, dan angka KPI utama agar struktur laporan terasa lugas dan tegas. **Inter** menangani sel tabel padat, menu navigasi, label formulir, dan teks isi dengan keterbacaan konsisten di layar desktop maupun ponsel. **JetBrains Mono** digunakan untuk nominal mata uang (`Rp`), ID referensi, tanggal tabel, dan cuplikan kode. Seluruh angka KPI, persentase rasio, dan kolom nominal wajib menggunakan `tabular-nums`.

- Ukuran teks minimum adalah `12px` (`text-xs` / `body-sm` / `label-sm`). Hindari ukuran mikro di bawah `12px`.
- Batasi gaya `uppercase tracking-wider` hanya pada header kolom tabel (`<thead>`) dan judul grup sidebar, bukan pada label kartu biasa.
- Setiap halaman aktif memiliki tepat satu `<h1>` di header utama tanpa melompati level heading.

```yaml
typography:
  display-lg:
    fontFamily: "Source Sans 3"
    fontSize: 40px
    fontWeight: 700
    lineHeight: 48px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Source Sans 3"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Source Sans 3"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Source Sans 3"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.1px
  title-lg:
    fontFamily: "Source Sans 3"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Source Sans 3"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.25px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Shell aplikasi memakai pola **Fixed Sidebar + Fluid Content Grid**: sidebar gelap `260px` (`bg-sidebar-bg`, `lg:grid-cols-[minmax(240px,260px)_minmax(0,1fr)]`) di desktop (`lg: >= 1024px`) yang berubah menjadi drawer slide-over dan bilah navigasi bawah 5-item (`MobileBottomNav`) di ponsel (`< lg`), dipasangkan dengan topbar lengket `64px` (`min-h-16`) dan grid konten utama 12 kolom (`max-w-[1440px]`). Skala spasi mengikuti ritme ketat `4px` dan `8px`.

- **Pola Master-Detail Split Pane (4+8):** Pada modul berpasangan seperti Rekening & Dompet (`AccountsTab`), gunakan `grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start` dengan daftar entitas di kiri (`lg:col-span-4`) dan panel detail + riwayat transaksi di kanan (`lg:col-span-8`).
- **Anti Nested-Box:** Batasi maksimal satu lapisan kartu berbingkai per kelompok konten. Pisahkan sub-bagian di dalam kartu dengan spasi (`gap-gutter-md` / `gap-gutter-lg`), pembatas halus (`border-light-outline-variant`), dan hirarki tipografi.
- **Aturan Anti-Tumpuk Mobile:**
  - Gunakan satu sumber indentasi untuk pohon kategori (`border-l ml-2.5 sm:ml-4 pl-2 sm:pl-3`), tanpa menggabungkan margin dan inline `paddingLeft`.
  - Baris item dengan metadata dan tombol aksi disusun vertikal di ponsel (`flex-col md:flex-row`) dengan `min-w-0` pada wadah teks dan `shrink-0` pada ikon/nominal.
  - Semua target sentuh di mobile minimal `44x44px`, drawer menggunakan unit `dvh` (bukan `vh`), dan `<main>` wajib memberi `pb-24` agar konten terbawah tidak tertutup navigasi bawah mobile.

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

Hirarki permukaan mengandalkan **Tonal Layers & Crisp Hairline Borders**, bukan bayangan tebal di seluruh layar. Kartu utama duduk di `surface-container-lowest` (`#FFFFFF`) di atas kanvas `surface` (`#F7F9FF`) dengan garis tepi tipis `1px` (`outline-variant` `#C3C6D7`). Panel sekunder, header tabel, dan kolom pencarian menggunakan `surface-container-low` (`#EDF4FF`) atau `surface-container` (`#E3EFFF`). Bayangan lembut hanya dipakai pada elemen melayang seperti modal, dropdown, tooltip, toast, dan drawer mobile.

## Shapes

Bahasa bentuk **Crisp 8px** menjaga kartu data, tabel, dan kontrol terlihat terstruktur tanpa terasa kaku atau terlalu membulat:

- `6px` (`sm`): Tombol kompak, input formulir, tag kecil, dan kartu rekening mini.
- `8px` (`DEFAULT`): Kartu standar, tombol utama, item navigasi, dan panel ringkasan.
- `12px` (`md`): Panel fitur besar, modal dialog, dan kontainer Master-Detail.
- `16px` (`lg`): Kartu sorotan besar atau modal formulir bertingkat.
- `9999px` (`full`): Status pill badge, indikator titik status nyata, dan avatar inisial pengguna.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

## Motion & Micro-interaction

Gerakan bersifat cepat, ringkas, dan fungsional. Kontrol interaktif merespons dalam `100ms` agar klik tombol dan hover sidebar terasa langsung, sementara drawer, modal, dan dropdown masuk dalam `200ms` dengan kurva melambat dan keluar dalam `150ms`. Tidak ada animasi loop dekoratif (`animate-pulse`, `animate-bounce`, `animate-ping`), dan seluruh transisi CSS serta `motion/react` wajib mematuhi `prefers-reduced-motion: reduce`.

- **Transisi Tab & Drawer (`motion/react`):** Perpindahan tab utama di `App.tsx` menggunakan transisi `opacity` + geser vertikal ringan `8px` (`160ms`, nonaktif saat `useReducedMotion()` bernilai `true`). Jika elemen memakai `motion.*` untuk `y` atau `scale`, jangan menumpuk kelas Tailwind `hover:scale-*` atau `hover:-translate-y-*` di elemen yang sama.
- **Keyframe Global (`src/index.css`):** `slideIn` (`200ms`), `fadeIn` (`200ms`), dan `highlightRow` (`2.4s` sorotan baris `#0054CD` untuk transaksi baru atau tertaut).

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Nada Bahasa:** Bahasa Indonesia lugas, operasional, dan langsung pada fakta keuangan. Tidak promosional, tidak bertele-tele, dan bebas istilah teknis developer maupun kode COA di layar pengguna.
- **Kapitalisasi:** Sentence case untuk judul halaman, subjudul, label kartu, dan item menu (`Ringkasan keuangan`, `Ekspor CSV`, `Riwayat transaksi`).
- **Label Tombol:** Selalu gunakan pola kata kerja + objek (`Catat transaksi`, `Tambah rekening`, `Bayar tagihan`, `Ekspor laporan`), bukan label samar seperti `Submit`, `OK`, atau `Lanjut`.
- **Angka & Tanggal:** Format Rupiah Indonesia (`Rp 142.850.000`) dan angka kompak memakai `tabular-nums` pada seluruh metrik serta sel tabel. Tanggal ringkas memakai format ISO (`2026-12-28`) di tabel mutasi atau format bulan ringkas (`28 Des 2026`) di ringkasan.
- **Kebersihan Teks:** Bebas karakter em dash (U+2014), buzzword AI (`Cerdas`, `AI Powered`, `Revolusioner`, `Seamless`), dan emoji dekoratif. State kosong, memuat, dan galat selalu menyebutkan penyebab dan tindakan berikutnya.

## Components

Seluruh pola komponen dibangun sebagai komponen React 19 + TypeScript (`strict: true`) + Tailwind CSS v4 di bawah `src/components/`. Pemetaan berikut menyelaraskan katalog komponen AdminLTE Modern + AdminDek ke modul produksi Nusantara Wealth:

- **Accordion & Tree Collapse** (`src/components/master/MasterCategoryManager.tsx`, `src/components/layout/AppSidebar.tsx`): Grup navigasi sidebar yang dapat buka-tutup (`aria-expanded`) serta pohon Master Kategori bertingkat.
- **Alert & Inline Banner** (`src/App.tsx`, `src/components/reports/IntegrityReport.tsx`): Banner status operasional (`role="alert"` / `role="status"`) untuk mode hanya-baca Auditor, konflik revisi sinkronisasi, dan batas pemuatan riwayat.
- **Avatar & Brand Mark** (`src/components/layout/AppSidebar.tsx`, `src/components/ui/FinanceIcons.tsx`): Avatar inisial pengguna berbentuk lingkaran (`rounded-full bg-light-primary text-light-on-primary`) serta `AccountBrandBadge` dan `CategoryIconBadge`.
- **Badge & Status Pill** (`src/components/master/AccountsTab.tsx`, `src/components/transactions/TransactionDesktopTable.tsx`): Pill status berkontras tinggi (`bg-success text-on-success`, `bg-warning text-on-warning`, `bg-light-error text-light-on-error`), indikator titik status nyata (`Aktif`, `Saldo Sesuai`, `Perlu Dicek`, `Overlimit`), dan badge jumlah anomali.
- **Breadcrumb & Context Header** (`src/components/layout/AppHeaderAndMobileDrawer.tsx`, `src/components/reports/ReportsTab.tsx`): Header konteks halaman aktif (`<h1>`) dan sub-navigasi laporan.
- **Button** (tersebar lintas modul dengan pola seragam): Primer solid (`bg-light-primary hover:bg-light-primary-container text-light-on-primary`), sekunder tonal (`bg-light-surface-container-low hover:bg-light-surface-container text-light-primary border border-light-outline-variant`), netral outline (`bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface`), bahaya (`bg-light-error text-light-on-error`), serta tombol ikon dengan `aria-label`.
- **Card** (`src/components/master/AccountsTab.tsx`, `src/components/dashboard/DashboardTab.tsx`, `src/components/ui/SpringGlowCard.tsx`): Kartu datar tonal (`bg-light-surface-container-lowest border border-light-outline-variant rounded-md`), kartu KPI ringkas (`AnimatedKpiNumber`), dan kartu aksi Master-Detail.
- **Checkbox & Radio** (`src/components/transactions/ReimbursementAndBulkToolbar.tsx`, `src/components/layout/LoginScreen.tsx`): Pemilihan baris transaksi massal, opsi sesi masuk, dan pilihan paket data awal dengan `<label>` eksplisit.
- **Dropdown Menu & Search Trigger** (`src/components/modals/GlobalSearchModal.tsx`, `src/components/transactions/TransactionFilterPanel.tsx`): Pencarian global (`Ctrl+K`) dan menu filter terstruktur.
- **Icons** (`lucide-react` + `src/components/ui/FinanceIcons.tsx`): Ikon garis seragam (`aria-hidden="true"` pada ikon dekoratif di dalam tombol berlabel) dipadukan dengan `IconPickerButton` dan ilustrasi kartu rekening mini SVG pada `AccountsTab`.
- **Input Field** (`src/components/ui/FormattedNumberInput.tsx`, `src/components/master/AccountFormModal.tsx`): Input teks, angka Rupiah terformat otomatis, tanggal, area teks, unggah struk/mutasi, serta status validasi dengan pesan galat berbasis teks.
- **Layout Shells** (`src/App.tsx`, `src/AppShell.tsx`, `src/components/layout/AppSidebar.tsx`, `src/components/layout/AppHeaderAndMobileDrawer.tsx`, `src/components/layout/MobileBottomNav.tsx`): Fixed Sidebar (`260px`) + Sticky Topbar (`64px`) + Fluid Main Content + Master-Detail Split Pane (4+8) + Mobile Bottom Nav & Slide-over Drawer.
- **List Group** (`src/components/master/AccountsTab.tsx`, `src/components/dashboard/UpcomingRecurringBillsCard.tsx`): Daftar kartu rekening interaktif (`aria-pressed`) dan daftar tagihan rutin jatuh tempo.
- **Modal** (`src/components/master/AccountFormModal.tsx`, `src/components/modals/QuickTransactionModal.tsx`, `src/components/layout/AppConfirmModals.tsx`, `src/components/layout/AppGlobalModals.tsx`): Modal standar, modal formulir scrollable, dan dialog konfirmasi dengan `role="dialog"`, `aria-modal="true"`, serta penutupan via tombol `Escape`.
- **Pagination** (`src/components/ui/TablePaginationBar.tsx`, `src/components/transactions/TransactionServerPaginationBar.tsx`): Paginasi tabel transaksi sisi klien dan server.
- **Progress Bar** (`src/components/budget/BudgetTab.tsx`, `src/components/master/AccountsTab.tsx`, `src/components/budget/EmergencyFundTab.tsx`): Bilah pemakaian anggaran bulanan, pemakaian limit kredit, dan progres dana darurat.
- **Select** (`src/components/master/AccountFormModal.tsx`, `src/components/transactions/TransactionFilterPanel.tsx`): Elemen `<select>` native berlabel jelas untuk rekening, mata uang, kategori, dan periode laporan.
- **Spinner & Skeleton** (`src/App.tsx`, `src/AppShell.tsx`, `src/components/layout/PostgresHydrationScreen.tsx`): Status pemuatan awal dan fallback `<Suspense>` dengan `role="status"` dan label teks eksplisit.
- **Table** (`src/components/master/AccountsTab.tsx`, `src/components/transactions/TransactionDesktopTable.tsx`, `src/components/reports/ReportsBalanceSheetSection.tsx`, `src/components/reports/LaporanLabaRugi.tsx`): Tabel data dengan header `bg-light-surface-container-low border-b border-light-outline-variant`, pembatas baris `divide-light-outline-variant`, hover baris halus, dan kolom angka rata kanan `font-mono tabular-nums`.
- **Tabs** (`src/components/reports/ReportsTab.tsx`, `src/components/master/MasterCategoryManager.tsx`, `src/components/investments/InvestmentTab.tsx`): Tab horizontal dan pill untuk berpindah antar sub-laporan serta katalog master.
- **Toast** (`src/components/layout/GlobalToastContainer.tsx`, `src/utils/toast.ts`): Notifikasi status (`success`, `info`, `warning`, `error`) dengan dukungan tombol aksi `Undo` di atas permukaan `inverse-surface` (`#233241`).
- **Toggle & Segmented Control** (`src/components/layout/AppSidebar.tsx`, `src/components/layout/AppHeaderAndMobileDrawer.tsx`): Pemilih mode tampilan (`Ringkas` vs `Akuntansi`) berbasis `role="group"` dan `aria-pressed`.

## Application Shell & Screen Architecture

Seluruh 10 layar ruang kerja terautentikasi berbagi satu shell sinkron (`AppSidebar` + sticky `min-h-16` `AppHeaderAndMobileDrawer` + `<main>` `max-w-[1440px]` + `MobileBottomNav`), sedangkan layar autentikasi, sinkronisasi awal, dan pemulihan galat tampil mandiri tanpa sidebar. State dan aksi lintas tab dibagikan melalui `src/context/WorkspaceContext.tsx`.

- **Sidebar (`AppSidebar.tsx`):** `bg-sidebar-bg text-sidebar-text border-r border-sidebar-border` lebar `260px` pada desktop (`lg:`), memuat header merek `Nusantara Wealth`, 4 grup navigasi yang dapat dilipat (`NAV_GROUPS`), switcher `Mode Tampilan` (`Ringkas` / `Akuntansi`), tautan panduan, serta kartu profil pengguna dan tombol `Keluar`. Di layar `< lg`, navigasi berpindah ke tombol drawer di topbar (`#mobile-nav-drawer`) dan `MobileBottomNav`.
- **Grup Utama & Harian (3 layar):**
  - `src/components/dashboard/DashboardTab.tsx` (`dashboard`): Ringkasan Keuangan, kekayaan bersih, arus kas bulanan, kalender kas, dan antrean prioritas.
  - `src/components/transactions/TransactionsTab.tsx` (`transactions`): Transaksi & Mutasi (Mode Ringkas) / Jurnal & Transaksi (Mode Lengkap), filter, transaksi rutin, dan impor mutasi.
  - `src/components/master/AccountsTab.tsx` (`accounts`): Rekening & Dompet dalam tata letak Master-Detail 4+8 (daftar rekening bank/tunai/e-wallet/kartu kredit/PayLater + detail rekening & tabel riwayat transaksi + modal tambah rekening `AccountFormModal.tsx`).
- **Grup Anggaran & Kekayaan (4 layar):**
  - `src/components/budget/BudgetTab.tsx` (`budget`): Anggaran Bulanan, burn rate, dan penyeimbangan amplop.
  - `src/components/budget/EmergencyFundTab.tsx` (`emergency-fund`): Target dan pencatatan Dana Darurat.
  - `src/components/investments/InvestmentTab.tsx` (`investments`): Investasi, Portofolio, dan Aset Tetap beserta penyusutan.
  - `src/components/debt/DebtTab.tsx` (`debts`): Utang, Cicilan KPR, dan simulator percepatan pelunasan.
- **Grup Laporan & Analisis (2 layar):**
  - `src/components/reports/ReportsTab.tsx` (`reports`): Laporan Keuangan berbasis Master Kategori tunggal (Arus Kas, Laba Rugi, Neraca Posisi Keuangan, Pivot Kategori, Rasio Kesehatan Finansial, Pajak/Zakat, Penyesuaian, dan Tutup Buku Bulanan).
  - `src/components/ai/AiAnalysisTab.tsx` (`ai-analysis`): Analisis Pengeluaran, deteksi lonjakan kategori, proyeksi anggaran, dan perapian kategori.
- **Grup Pengaturan & Audit (1 layar + 4 modal operasional):**
  - `src/components/master/MasterCategoryManager.tsx` (`master-categories`): Master Kategori tunggal, preset KPR, dan katalog referensi.
  - Modal operasional di sidebar (`AppGlobalModals.tsx`): `AccountingIntegrityModal` (Audit Data & Saldo), `AuditLogModal` (Log Audit), `AccountSecurityModal` (Akun & Keamanan), dan `BackupDataModal` (Backup & Restore).
- **Layar Mandiri Tanpa Sidebar (3 layar):**
  - `src/components/layout/LoginScreen.tsx`: Masuk, pendaftaran akun baru (pilihan ruang kerja kosong atau data contoh), dan pemulihan kata sandi (tautan email / kode pemulihan).
  - `src/components/layout/PostgresHydrationScreen.tsx`: Status sinkronisasi awal PostgreSQL dan pemulihan galat koneksi.
  - `src/components/layout/ErrorBoundary.tsx`: Pemulihan galat komponen dengan opsi muat ulang aman.

## Web Implementation Guidelines

- **Head, Fonts & Tokens:** Muat Google Fonts **Source Sans 3** (500, 600, 700), **Inter** (400, 500, 600, 700), dan **JetBrains Mono** (400, 500, 600, 700) di `index.html`. Definisikan seluruh token warna, tipografi, spasi gutter, dan durasi transisi di `@theme` pada `src/index.css` (Tailwind CSS v4, tanpa script CDN). Pertahankan aturan `[hidden] { display: none !important; }` di `@layer base`.
- **Layout & Sizing:** Gunakan `min-h-dvh` atau `min-h-screen` pada wrapper akar dan container vertikal agar konten panjang tidak pernah terpotong. Pada desktop split-scroll (`lg:h-dvh`), pastikan wadah scroll memiliki `min-h-0 overflow-y-auto`.
- **WCAG AA Contrast Guardrails (Terverifikasi Matematis):**
  - Pasangkan selalu `bg-success` (`#15803D`) dengan `text-on-success` (`#FFFFFF`, `5.02:1`), `bg-warning` (`#B45309`) dengan `text-on-warning` (`#FFFFFF`, `5.02:1`), `bg-info` (`#0369A1`) dengan `text-on-info` (`#FFFFFF`, `5.93:1`), dan `bg-light-error` (`#BA1A1A`) dengan `text-light-on-error` (`#FFFFFF`, `6.46:1`) untuk pill badge.
  - Hindari menempatkan `text-success` (`#15803D`) langsung di atas `bg-light-surface-container` (`#E3EFFF`, rasio hanya `4.31:1`, gagal AA teks normal). Gunakan `text-light-secondary` (`#006B58`, rasio `5.57:1` di atas `#E3EFFF`) untuk teks positif di atas permukaan biru lembut.
  - Jangan gunakan `text-light-outline` (`#737786`, rasio `4.46:1` di atas `#FFFFFF` dan `4.03:1` di atas `#EDF4FF`) untuk teks tubuh atau label normal. Gunakan `text-light-on-surface-variant` (`#424654`, rasio `9.39:1` di atas `#FFFFFF` dan `8.49:1` di atas `#EDF4FF`).
- **Interactive Patterns & A11y:** Setiap `<main>` wajib memakai `pb-24` agar konten bawah tidak tertutup `MobileBottomNav` atau bilah aksi mengambang. Gunakan `text-balance` pada deskripsi kartu multi-baris agar pemenggalan baris rapi. Semua kontrol interaktif aktif memakai `cursor: pointer`, kontrol non-aktif memakai `cursor: not-allowed`, dan `:focus-visible` menampilkan outline `2px solid #0054CD` dengan offset `2px`.

## Do's and Don'ts

- **Do** pasangkan setiap warna teks `on-<role>` dengan latar `<role>` pasangannya (`bg-light-primary text-light-on-primary`, `bg-success text-on-success`, `bg-warning text-on-warning`).
- **Do** pertahankan pemisahan visual yang tegas antara sidebar gelap slate-navy (`bg-sidebar-bg text-sidebar-text`) dan kanvas kerja terang (`bg-light-surface` dengan kartu `bg-light-surface-container-lowest`).
- **Do** pakai token semantik dari `@theme` (`src/index.css`) untuk setiap komponen baru atau komponen yang diperbarui (`bg-light-surface-container-lowest`, `border-light-outline-variant`, `text-light-on-surface`, `text-light-on-surface-variant`, `font-headline`, `font-body`, `font-mono tabular-nums`).
- **Do** pastikan setiap elemen interaktif memiliki aksi nyata, bisa diakses lewat keyboard (`Tab`, `Enter`/`Space`, `Escape` untuk modal/drawer), dan memenuhi target sentuh `44x44px` di layar sentuh.
- **Don't** sebar warna Tailwind mentah yang melenceng dari palet (misalnya `bg-purple-600`, `text-pink-500`) atau nilai hex acak di komponen baru saat token semantik tersedia.
- **Don't** pasang garis aksen kiri dekoratif (`border-l-4`) pada kartu KPI atau bayangan tebal (`shadow-lg`/`shadow-xl`) pada kartu data datar.
- **Don't** gunakan `bg-light-primary` solid pada status badge non-interaktif; simpan isian biru primer solid khusus untuk tombol CTA utama yang bisa diklik dan penanda item navigasi aktif.
- **Don't** tampilkan teks jargon developer, kode COA, data palsu, atau karakter em dash (U+2014) di antarmuka pengguna maupun dokumentasi produk.
