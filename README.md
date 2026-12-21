# Nusantara Wealth

**Nusantara Wealth** adalah aplikasi manajemen keuangan pribadi dan pembukuan personal (*Full-Stack Progressive Web App*) yang mengintegrasikan pencatatan transaksi harian, impor mutasi bank PDF/CSV/TXT, lampiran struk lintas perangkat, penganggaran bulanan, pengelolaan utang & simulasi KPR/pinjaman aktuaria, pelacakan investasi, dana darurat, laporan akuntansi double-entry standar PSAK pribadi, serta analisis finansial berbasis **Google Gemini** dengan sinkronisasi cloud **PostgreSQL (Neon)**.

---

## Daftar Isi

- [Fitur Utama](#-fitur-utama)
- [Ringkasan Eksekutif AccountingEngine & Sinkronisasi Data](#-ringkasan-eksekutif-accountingengine--sinkronisasi-data)
- [Teknologi yang Digunakan](#-teknologi-yang-digunakan)
- [Struktur Navigasi Aplikasi](#-struktur-navigasi-aplikasi)
- [Keamanan, Sinkronisasi & PWA](#-keamanan-sinkronisasi--pwa)
- [Instalasi & Konfigurasi Lokal](#-instalasi--konfigurasi-lokal)
- [Cara Menggunakan Aplikasi](#-cara-menggunakan-aplikasi)
- [Ringkasan Endpoint API](#-ringkasan-endpoint-api)

---

## Fitur Utama

### 1. Ringkasan & Analisis
- **Dashboard Utama**:
  - **Panduan Mulai Cepat 60 Detik (`QuickStartSetupCard`)**: Muncul otomatis pada akun baru/kosong untuk menuntun pengisian saldo awal dompet, transaksi pertama, dan cicilan KPR.
  - Ringkasan posisi kekayaan bersih (*Net Worth*), total saldo kas & bank, pemasukan vs pengeluaran bulanan, serta grafik tren dan komposisi arus kas dengan status kosong netral (`Belum Ada Data`).
  - **Goal Tracker (Target Tabungan)**: Membuat dan memantau progres target tabungan (misalnya dana liburan atau DP rumah) lengkap dengan simulasi setoran.
  - **Mode Fokus Privasi**: Menyembunyikan nominal saldo sensitif di layar saat mengakses aplikasi di tempat umum.
  - **Kalkulator Pajak**: Estimasi pajak penghasilan berdasarkan riwayat pemasukan yang tercatat.
- **Analisis Pengeluaran & Anomali (Google Gemini)**:
  - Analisis kesehatan arus kas, ringkasan tren finansial, proyeksi anggaran, dan rekomendasi penyesuaian anggaran.
  - Deteksi anomali pengeluaran (*spend spikes*), **Perbandingan Dua Kategori (Area Chart)** antara kategori utama dengan kategori anomali secara berdampingan, *Smart Cleanup*, serta tanya-jawab riwayat anomali.
  - Perbandingan pengeluaran antar bulan, analisis tren 3 bulan terakhir, strategi pelunasan utang & alokasi arus kas, serta *Goal Tracker*.
  - Ringkasan mingguan (*Weekly Insights*), simulator tabungan *What-If*, dan penjadwal prioritas utang.
- **Laporan & Akuntansi**:
  - **Mode Tampilan Adaptif (Personal Ringkas vs Audit Akuntansi Pribadi Lengkap)**: Pengguna dapat memakai mode **Personal (Ringkas)** untuk ringkasan tutup buku harian/bulanan yang sederhana, atau beralih ke **Mode Audit Lengkap** kapan saja untuk membuka kontrol tutup buku 7-pilar penuh untuk arsip kekayaan pribadi & keluarga.
  - Buku besar **Double-Entry (`journal_entries` & `journal_lines`)**, **Neraca Keuangan Pribadi** berbasis 46 akun COA standar (`1100–5970`) termasuk Mark-to-Market Investasi (`1580` / `3300 OCI`) dengan indikator keseimbangan `Total Debit = Total Kredit`, tabel **Neraca Saldo COA (Trial Balance)** berpaginasi, serta **Pusat Tutup Buku Bulanan & Arsip Audit Pribadi** (Tutup Buku 6/12 Gerbang + Period Lock + Jurnal Penutup Akhir Tahun COA `3200`, Day Book Kas/Bank/Digital 31 kolom, Kas Kecil Imprest COA `1110` 24 kolom, Rekonsiliasi Pihak/Hutang-Piutang 27 kolom, Catatan Bukti Potong PPh Pribadi 25 kolom, Arsip Dokumen `YYYY/MM/PARTY`, Checklist Audit 10 Seksi, Ekspor PDF Paket Tutup Buku A4, dan Paket Audit JSON).
  - Laporan keuangan terstruktur (*Hierarchical Pivot Report*), Laba-Rugi bulanan, diagram aliran dana (**Sankey Flow Chart**), **Rasio Kesehatan Keuangan CFP** (DTI, Rasio Tabungan, Rasio Likuiditas, Solvabilitas), **Kalkulator Pajak PPh 21 / PPh OP (UU HPP 5 Lapis + Pemisahan PPh Final Investasi)**, serta **Kalkulator Zakat Mal (Neto Utang Jatuh Tempo) & Zakat Profesi (Nisab BAZNAS 85g Emas/12 & Qiyas 522 Kg Beras)**.
  - Proyeksi likuiditas jangka pendek–menengah, **Rekonsiliasi Ledger AI**, **Adjusting Entries berbuktikan** dengan jurnal pembalik *immutable*, dan ekspor/cetak laporan CSV & PDF.

### 2. Operasional Harian
- **Transaksi & Mutasi (`Catat Cepat` + Halaman Transaksi)**:
  - **Catat Cepat (`Alt+N`) dengan Template 1-Ketuk**: Preset pengeluaran rutin (`Kopi 25rb`, `Makan Siang 35rb`, `Bensin 50rb`, `Parkir 5rb`, `Belanja Harian 100rb`) untuk pencatatan transaksi harian dalam hitungan detik.
  - Pencatatan transaksi lengkap untuk tipe **Pemasukan**, **Pengeluaran**, **Tabungan**, dan **Investasi** yang otomatis memperbarui saldo rekening, dana darurat, portofolio investasi, dan sisa pokok utang terkait.
  - **Import Mutasi Bank PDF, CSV, TSV, & TXT**: Mendukung unggah e-statement **PDF** (termasuk PDF ber-password bank BCA/Mandiri/BRI/BNI/e-wallet yang diproses 100% lokal di browser via `pdfjs-dist` *lazy-loaded*), deteksi duplikat otomatis, dan pemetaan kolom fleksibel.
  - **Input Natural Language**: Catat transaksi dengan kalimat bebas (misalnya *"Beli kopi 45rb pakai Gopay"*) untuk otomatis mengisi nominal, kategori, dan akun.
  - **Saran Kategori Otomatis**, **Transfer / Mutasi Antar Rekening**, dan **Transaksi Berulang (*Recurring*)** otomatis beserta pengingat jatuh tempo via Service Worker.
  - Pembaruan kategori transaksi secara massal (*batch update*) dan lampiran bukti struk digital yang tersimpan aman di PostgreSQL lintas perangkat (`/api/db/receipts`).

### 3. Perencanaan & Anggaran
- **Rencana Anggaran (*Budgeting*)**:
  - Menetapkan batas anggaran bulanan per kategori pengeluaran, tabungan, atau investasi dengan pemisahan semantik antara batas pengeluaran (*limit*) vs target tabungan/investasi (*goal*).
  - Visualisasi perbandingan *real-time* anggaran vs realisasi serta rekomendasi **Budget Rebalancing**.
- **Dana Darurat**:
  - Kalkulator kebutuhan dana darurat ideal berdasarkan pengeluaran bulanan, stabilitas pekerjaan, dan jumlah tanggungan.
  - Pencatatan mutasi penambahan maupun pencairan dana darurat dengan pelacakan lokasi penyimpanan dana.

### 4. Portofolio & Utang
- **Investasi & Portofolio**:
  - Pencatatan aset investasi berbasis unit (`Gram`, `Lot`, `Lembar`, `Unit`), **Dual-Pricing Emas / Logam Mulia** (Harga Beli untuk menghitung Harga Beli Rata-Rata / *Average Buy Price* & Cost Basis `1500` vs Harga Jual / *Buyback* untuk menilai valuasi bersih NRV, Gain/Loss pasti, Spread, dan titik Impas / BEP), pemisahan biaya broker & pajak penjualan (`5910`), akuntansi **Mark-to-Market (`1580` / `3300 OCI`)** tanpa mencemari Laba-Rugi sebelum dijual, pencatatan dividen/kupon, dan riwayat perubahan harga (*Price History*).
  - Dilengkapi grafik ROI (**D3.js** berbasis riwayat harga nyata tanpa fluktuasi sintetis), **Target Investasi** dengan compounding geometris bulanan, **Simulasi Pertumbuhan Investasi**, **Kalkulator Inflasi & Daya Beli**, serta **Analisis Diversifikasi Portofolio AI** sesuai profil risiko (*Konservatif*, *Moderat*, *Agresif*).
- **Utang & Pelunasan (`DebtTab`)**:
  - **Kapasitas Pembayaran Utang (*Debt Service Ratio*)**: Menghitung otomatis rasio cicilan utang bulanan terhadap total pendapatan bulanan (dari transaksi atau **Simulasi Pendapatan Manual**), dilengkapi meteran risiko visual (`0%–50%+`), indikator tingkat risiko (*Risiko Rendah* ≤ 20%, *Terkendali* ≤ 30%, *Risiko Tinggi* > 30%, *Kritis* > 40%), peringatan otomatis saat melewati batas sehat **30%**, serta simulasi dampak apabila KPR baru ditambahkan.
  - **Kalkulator & Visualisasi Data KPR**: Mendukung **Anuitas Tahunan (Standar BTN / KPR Subsidi FLPP)**, **Anuitas Bulanan**, **Berjenjang (Fixed → Floating)**, dan **Bunga Flat**. Menyajikan grafik **Recharts** bertumpuk untuk membandingkan **Porsi Pokok vs Porsi Bunga** (tampilan **Tahunan sepanjang tenor** maupun **Rincian 12 Bulan Pertama**), **Tren Sisa Pokok**, grafik donat komposisi bulan pertama, tabel amortisasi tahunan, serta tombol **Tambah ke Daftar Utang**.
  - **Preset Pinjaman Akurat & Override Cicilan Aktual**: Mendukung **SPinjam (Anuitas Efektif 2 Desimal)**, **SPayLater**, **GoPay Pinjam**, **Kredivo**, dan **KTA Bank**, dilengkapi toggle **Anuitas 2 Desimal / Flat Murni**, input opsional **Cicilan Aktual / Bln (Rp)** agar cocok Rp 0 dengan tagihan real, serta 2 skenario pencairan pinjaman (*Diterima ke Kas/Bank* vs *Diteruskan Langsung untuk Aset/Biaya*).
  - **Status Pembayaran Siklus & Bayar Sebelum Jatuh Tempo**: Mendeteksi otomatis cicilan yang sudah dibayar pada periode berjalan, termasuk pembayaran **lebih awal sebelum tanggal jatuh tempo** (*Sudah Dibayar Lebih Awal*), menggulirkan tanggal tempo berikutnya, dan menyembunyikannya dari peringatan mendesak di Dashboard.
  - **Bayar Cicilan dengan Proteksi Saldo**: Mencegah pembayaran cicilan melebihi saldo rekening sumber maupun sisa pokok utang, lengkap dengan notifikasi toast jika dana tidak mencukupi.
  - **Strategi Snowball & Avalanche** + **What-If Payoff Simulator**: Menghitung urutan pelunasan optimal serta simulasi percepatan bebas utang dengan cicilan ekstra atau *lump-sum* (bonus/THR).

### 5. Master Data & Konfigurasi Keuangan
- **Master Akun & Rekening**: Mengelola akun Kas Tunai, Rekening Bank, E-Wallet, Kartu Kredit, dan PayLater lengkap dengan **Identitas Pembukuan Akun Kredit** (`openingDate`, `openingBalanceEntryId`, pemisahan `startingBalance` plafon, `initialDebt` hutang awal, `usedLimit` tagihan berjalan, dan status keselarasan terhadap `ledgerLiability` COA).
- **Master Kategori & COA (*Chart of Accounts*)**: Struktur kategori hierarkis yang terhubung dengan kode akun akuntansi (COA), visualisasi **Pohon Interaktif D3.js**, pembersihan kategori berbantuan AI, serta **Audit Integritas Akuntansi** (*Dual-Entry Ledger*).

---

## Ringkasan Eksekutif AccountingEngine & Sinkronisasi Data

Untuk menjaga konsistensi laporan keuangan dan saldo buku besar lintas perangkat, Nusantara Wealth memisahkan orkestrasi akuntansi deterministik dan persistensi database cloud ke dalam dua lapisan terintegrasi:

### 1. Alur Kerja `AccountingEngine` (`src/utils/accountingEngine.ts`)
- **Normalisasi Tanggal Lokal Bebas UTC**: Seluruh perhitungan memakai zona waktu lokal (`toLocalYYYYMMDD`, `parseLocalDate`, `normalizeLedgerDateYYYYMMDD` dengan cache LRU `4096` entri) agar transaksi jam `00:00–07:00` WIB tidak pernah bergeser H-1 ke bulan sebelumnya.
- **Klasifikasi 11 Sifat Akuntansi & Anti-Double-Counting**: Memisahkan arus **Operasional (`income`/`expense`)**, **Tabungan & Investasi**, **Transfer Internal**, **Belanja Non-Tunai Kartu Kredit/PayLater**, **Pelunasan Tagihan Kredit**, serta **Pemecahan Angsuran KPR (Pokok vs Bunga)** sehingga saldo tabungan bersih, kas tunai, ekuitas properti KPR, dan neraca selalu seimbang tanpa penghitungan ganda.
- **Mesin GL & Audit Integritas**: Menghitung saldo buku besar per akun (`calculateAccountGLBalance`), mendeteksi transaksi yatim maupun entri duplikat (`auditLedgerIntegrity`), menyimulasikan dampak koreksi saldo (`previewSafeAnomalyCleanupImpact`), dan membukukan penyusutan aset tetap akhir tahun secara otomatis (`Dr 5960 / Cr 1690`).
- **Visualisasi Sankey Berperforma Tinggi**: Modul `src/utils/cashFlowSankey.ts` membangun indeks periode berbasis `Map` (`O(1)` per periode `Semua`, `Bulanan`, `Kuartal`, `Tahunan`) yang dipadukan dengan `useTransition` dan paginasi `TransactionDrillDownTable` di `ReportsTab`.

### 2. Mekanisme Sinkronisasi Data (`PostgreSQL Single Source of Truth`)
- **PostgreSQL sebagai Sumber Tunggal (*Single Source of Truth*)**: Seluruh data transaksi, rekening (termasuk `coaCode`), anggaran, utang & KPR, aset tetap, investasi & histori harga, dana darurat, transaksi berulang, target tabungan & investasi, hingga konfigurasi master (`coaList`, `masterCategories`, `kprPresets`, `kprCoaMapping`, `masterChangeLogs`) **dimuat langsung saat login dari `/api/db/sync` dan disimpan secara atomik di PostgreSQL** (termasuk CRUD transaksi inkremental `POST/PATCH/DELETE /api/db/transactions` dan migrasi skema SQL berversi melalui tabel `schema_migrations`).
- **Selective Cloud Sync, Atomic Revision Locking & Isolasi User**: Perubahan pada aplikasi memicu pembaruan selektif per domain (*dirtyDomains* + *payload signature*) ke `POST /api/db/sync` (debounce `450ms`), diproses dalam transaksi database PostgreSQL yang terisolasi per `userId` (`withDbRetry` + penguncian baris atomik `SELECT ... FOR UPDATE` pada `sync_revision` + kontrol akses peran `owner`/`finance`/`auditor` untuk kolaborasi keluarga/penasihat keuangan pribadi).

```mermaid
flowchart LR
    PG[(Neon PostgreSQL<br/>Single Source of Truth)] -->|GET /api/db/sync<br/>Hidrasi Penuh Saat Login| State[App State &<br/>Master COA/Kategori/KPR]
    State --> Engine[AccountingEngine<br/>Normalisasi Tanggal Lokal,<br/>11 Sifat Akuntansi & KPR]
    Engine --> UI[ReportsTab Sankey,<br/>Laporan & Audit Integritas]
    State -->|Debounce 450ms<br/>POST /api/db/sync| PG
```

### 3. Panduan Teknis, Audit & Roadmap (`/docs`)
Seluruh dokumentasi teknis terorganisir dalam 5 kelompok pada **[Indeks Dokumentasi Teknis (`./docs/README.md`)](./docs/README.md)**:
- **[Audit Menyeluruh & Roadmap Pengembangan](./docs/AUDIT_AND_ROADMAP.md)** — Riwayat audit perhitungan menyeluruh, verifikasi 46/46 COA PostgreSQL, pemfokusan ulang ruang lingkup Personal Finance, kontrol siklus akuntansi, keamanan, dan roadmap.
- **[Mesin Akuntansi, 46 COA & Emas Dual-Pricing](./docs/ACCOUNTING_ENGINE.md)** — Spesifikasi 46 akun COA (`1100–5970`), 13 sifat transaksi, MTM `1580`/`3300 OCI`, Emas Dual-Pricing, IRR aktuaria KPR flat, Pajak PPh Pribadi UU HPP, dan Zakat Mal/Profesi.
- **[Siklus Hidup AccountingEngine & Integritas Ledger](./docs/ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md)** & **[Protokol Validasi Ledger & Modal Audit](./docs/LedgerIntegrity.md)** — 6 fase siklus hidup mesin akuntansi, diagram alur Mermaid, dan panduan `AccountingIntegrityModal`.
- **[Spesifikasi API & Database 24 Tabel](./docs/API_AND_DATABASE.md)** & **[Protokol Sinkronisasi Data PostgreSQL](./docs/DATA_SYNCHRONIZATION_PROTOCOL.md)**: Rincian 24 tabel Drizzle ORM (termasuk `receipt_attachments` dan `schema_migrations`), router backend modular, cookie sesi `HttpOnly`, kode pemulihan 1x pakai, penguncian revisi atomik `FOR UPDATE` (`409`), validasi double-entry `422`, dan 23 endpoint Gemini AI.
- **[Panduan Keamanan & Hardening](./docs/SECURITY.md)** & **[Analytics Tracking Plan](./docs/ANALYTICS_TRACKING_PLAN.md)**: Kontrol keamanan aktif, RBAC personal/peninjau (`owner`/`finance`/`auditor`), hak privasi UU PDP, dan rencana pengukuran analitik.
- **[Arsitektur Sistem](./docs/ARCHITECTURE.md)**, **[Referensi Modul Inti & Tipe](./docs/CORE_MODULES_AND_TYPES.md)**, & **[Katalog Komponen UI](./docs/COMPONENTS_AND_EXTENSION_GUIDE.md)**: Panduan lengkap pengembang.

---

## Teknologi yang Digunakan

- **Sistem Desain (`DESIGN.md`)**: Minimalism & Corporate Ledger Modern (Light-First `#F8FAFC`/`#FFFFFF` dengan jangkar sidebar gelap `#0F172A`, tipografi 3 font **Plus Jakarta Sans** + **Commissioner** + **IBM Plex Mono `tabular-nums`**, layar login terpusat responsif mobile/tablet/desktop, scrollbar kustom gelap `.sidebar-scroll`, dan kepatuhan aksesibilitas WCAG AA).
- **Frontend**: React 19, TypeScript, Vite (`AppShell` entry ringan, `lazyWithRetry`, struktur terorganisir 11 subfolder domain di `src/components/{ai,budget,dashboard,debt,investments,layout,master,modals,reports,transactions,ui}`, `manualChunks` code-splitting, custom domain hooks), Tailwind CSS v4, Motion
- **Visualisasi Data**: Recharts, D3.js (`d3`, `d3-sankey`), Lucide Icons
- **Backend**: Express.js modular (`server.ts` dengan *graceful shutdown* `SIGTERM`/`SIGINT` & readiness probe `/api/ready`, `authRoutes`, `syncRoutes`, `transactionRoutes`, `receiptRoutes`, `fxRoutes` termasuk `/api/gold-price`, `rbacMiddleware`, `versionedMigrations`, `ai/*`), `tsx`, Strict CSP (`connect-src` Google Fonts + `worker-src 'self' blob:`)
- **Database**: PostgreSQL (Neon Cloud PostgreSQL via `pg` + SSL), Drizzle ORM (**24 tabel** + migrasi SQL berversi `schema_migrations` + paginasi & CRUD transaksi inkremental `/api/db/transactions` + penguncian `SELECT ... FOR UPDATE` + *Smart Merge* konflik `409`)
- **Kecerdasan Buatan**: `@google/genai` (23 endpoint AI modular via `/api/*`)
- **Utilitas & CI**: `pdfjs-dist` (ekstraksi e-statement PDF lokal di browser, *lazy-loaded*), `write-excel-file` (ekspor Excel `.xlsx` bebas CVE, *lazy-loaded*), `jspdf` & `html2canvas` (ekspor laporan PDF), Progressive Web App (`manifest.json` + `sw.js` + antrean offline IndexedDB), dan GitHub Actions CI (`.github/workflows/ci.yml`: `npm audit` security gate + `lint` + `test` + `build` + Playwright Browser E2E `e2e/core-flows.spec.ts`)

---

## Struktur Navigasi Aplikasi

Menu samping (*sidebar*) pada layar desktop terkunci setinggi viewport penuh dengan area konten yang dapat digulir secara mandiri dan menyesuaikan mode tampilan (**Ringkas** / **Akuntansi**):

1. **Utama & Harian**: *Dashboard Utama*, *Transaksi & Mutasi* (atau *Jurnal & Transaksi* di mode Akuntansi), *Dompet & Rekening*
2. **Anggaran & Kekayaan**: *Anggaran Bulanan*, *Dana Darurat*, *Investasi & Portofolio*, *Utang & Cicilan KPR*
3. **Laporan & Analisis**: *Laporan Keuangan*, *Analisis Pengeluaran*
4. **Pengaturan & Audit**: *Master Kategori & COA*, *Audit Akuntansi* (mode Akuntansi), *Log Audit*, *Akun & Keamanan*, *Backup & Restore*

---

## Keamanan, Sinkronisasi & PWA

- **PostgreSQL sebagai Sumber Tunggal (*Single Source of Truth*)**: Seluruh data finansial dan konfigurasi master (`Master COA`, kategori, KPR, `coaCode` rekening, dan log master) diambil dan disimpan langsung pada PostgreSQL (`/api/db/sync` dan `/api/db/transactions`) melalui query berparameter Drizzle ORM yang terisolasi per `userId`, dengan migrasi skema berversi (`schema_migrations`).
- **Autentikasi Sesi `HttpOnly`, Recovery Codes & Proteksi Log Produksi**: Autentikasi menggunakan cookie **`nw_session`** tertandatangani **HMAC-SHA256** (`HttpOnly; SameSite=Lax; Secure` di produksi) dengan `tokenVersion` revocation, **One-Time Recovery Codes** untuk pemulihan kata sandi, password di-hash dengan `crypto.scrypt` asinkron + `timingSafeEqual`, seluruh endpoint auth & endpoint AI dilindungi *rate limiter*, serta log/error sensitif disamarkan secara terpusat (`dbLogger` & `logger`).
- **Backup & Restore**: Fitur cadangkan (*export*) dan pulihkan (*import*) seluruh data aplikasi ke dalam berkas JSON terenkripsi **PBKDF2 + AES-GCM-256** melalui menu **Backup & Restore**.
- **Progressive Web App (PWA) & Antrean Offline**: Mendukung instalasi aplikasi ke perangkat, pengingat transaksi berulang via Service Worker (`/sw.js`), serta **Offline Write Queue dengan mirror IndexedDB** (`src/utils/offlineQueueEngine.ts`) yang menampung pencatatan transaksi saat koneksi terputus dan menyinkronkannya kembali saat perangkat online.

---

## Instalasi & Konfigurasi Lokal

### 1. Prasyarat
- **Node.js** versi `>= 20`
- **npm**
- Instance PostgreSQL (disarankan **Neon PostgreSQL**)
- Kunci API **Google Gemini** (`GEMINI_API_KEY`) untuk fitur AI penuh *(tersedia respons fallback otomatis apabila API key belum diisi)*

### 2. Instalasi Dependensi
```bash
npm install
```

### 3. Konfigurasi Variabel Lingkungan
Salin berkas `.env.example` menjadi `.env` lalu lengkapi nilainya:

```bash
cp .env.example .env
```

Variabel utama di `.env`:
```env
# API Key Google Gemini (untuk fitur Asisten AI, deteksi anomali, & input natural language)
GEMINI_API_KEY="your_gemini_api_key"

# URL Aplikasi
APP_URL="http://localhost:3000"

# Koneksi Database Utama PostgreSQL
DATABASE_URL="postgresql://USER:PASSWORD@ep-your-endpoint.region.aws.neon.tech/neondb?sslmode=require"
DATABASE_SSL_MODE="require"

# Secret penandatangan cookie sesi HttpOnly (nw_session) >= 32 karakter acak
SESSION_SECRET=""
```

### 4. Menjalankan Aplikasi
- **Mode Pengembangan (Development Server port `3000`)**:
  ```bash
  npm run dev
  ```
  Server otomatis melakukan migrasi/pengecekan skema tabel PostgreSQL saat startup (`ensureTablesExist`) dan menyajikan aplikasi di `http://localhost:3000`.

- **Pemeriksaan Tipe TypeScript, Unit Test & Integrasi HTTP Server (38 Berkas Test)**:
  ```bash
  npm run lint
  npm test
  ```

- **Build & Menjalankan Mode Produksi**:
  ```bash
  npm run build
  npm start
  ```

---

## Cara Menggunakan Aplikasi

### Langkah 1: Masuk atau Buat Akun
1. Buka aplikasi di browser (`http://localhost:3000`).
2. Pada halaman login, klik tab **Daftar Akun Baru** untuk membuat akun pengguna baru (atau masuk dengan kredensial yang sudah terdaftar).
3. Saat pertama kali masuk, ikuti panduan singkat (*Onboarding*) atau langsung mulai menata rekening awal Anda.

### Langkah 2: Atur Master Akun & Kategori
1. Buka menu **Master Akun & Rekening** untuk menambahkan dompet tunai, rekening bank, e-wallet, kartu kredit, atau akun paylater beserta saldo awal.
2. Buka **Master Kategori & COA** jika ingin menyesuaikan hierarki kategori pemasukan/pengeluaran atau memeriksa pemetaan kode akuntansi melalui **Audit Integritas Akuntansi** di header atas.

### Langkah 3: Tetapkan Anggaran & Dana Darurat
1. Masuk ke **Rencana Anggaran** untuk mengisi batas pengeluaran bulanan setiap kategori.
2. Buka **Dana Darurat** untuk menghitung target dana darurat ideal sesuai jumlah tanggungan dan stabilitas penghasilan Anda.

### Langkah 4: Catat Transaksi Harian & Transaksi Berulang
1. Buka **Jurnal Transaksi** untuk mencatat pemasukan, pengeluaran, mutasi transfer antar rekening, tabungan, maupun pembelian/penjualan investasi.
2. Gunakan kolom input pintar (*Natural Language*) jika ingin mencatat cepat dengan kalimat sehari-hari.
3. Aktifkan **Transaksi Berulang** untuk tagihan rutin (seperti internet, listrik, atau gaji) agar tercatat otomatis sesuai tanggal jatuh tempo.

### Langkah 5: Kelola Utang, Simulasi KPR & Cek Kapasitas Bayar
1. Buka menu **Utang & Pelunasan**.
2. Di panel teratas **Kapasitas Pembayaran Utang**, periksa rasio cicilan utang terhadap pendapatan bulanan Anda. Jika rasio melebihi **30%**, ikuti saran pelunasan prioritas yang ditampilkan. Anda juga dapat menekan **Ubah / Simulasi Pendapatan** untuk menguji skenario penghasilan berbeda.
3. Pada **Model Perhitungan KPR**, masukkan harga properti, uang muka (DP), tenor, dan skema bunga (*Berjenjang Fixed → Floating*, *Anuitas*, atau *Flat*). Amati rincian **Grafik Recharts** (*Tahunan*, *Rincian 12 Bulan Pertama*, dan *Tren Sisa Pokok*) lalu klik **Tambah ke Daftar Utang** untuk langsung menyimpannya ke daftar kewajiban aktif.
4. Untuk mencatat utang manual, gunakan formulir **Tambah Hutang** (tersedia toggle **Hubungkan ke Akun Bank** untuk sinkronisasi transaksi pengeluaran/pencairan otomatis).
5. Untuk melunasi cicilan, buka tab **Bayar Cicilan**—sistem otomatis memvalidasi kecukupan saldo rekening sumber sebelum transaksi diproses.
6. Gunakan toggle **Snowball / Avalanche** dan **Simulator What-If** di bagian bawah untuk merencanakan percepatan bebas utang.

### Langkah 6: Pantau Investasi, Laporan & Analisis AI
1. Catat portofolio di **Investasi & Portofolio** dan pantau dampaknya terhadap inflasi serta proyeksi target aset Anda.
2. Buka **Laporan & Akuntansi** untuk melihat aliran kas (*Sankey*), pivot laporan, dan rasio kesehatan finansial, atau ekspor laporan ke PDF.
3. Gunakan **Asisten Cerdas AI** kapan saja untuk mendapatkan ringkasan evaluasi keuangan, deteksi anomali pengeluaran, serta rekomendasi penyesuaian anggaran.
4. Gunakan tombol **Backup** di header atas secara berkala untuk menyimpan salinan cadangan data Anda.

---

## Ringkasan Endpoint API

| Method | Endpoint | Fungsi |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Pemeriksaan status server |
| `GET` | `/api/db/health` | Pemeriksaan koneksi database PostgreSQL |
| `POST` | `/api/db/auth/register`, `/login` | Registrasi (`user-UUID`) & login `scrypt` asinkron dengan cookie `nw_session` `HttpOnly` |
| `GET` / `POST` | `/api/db/auth/me`, `/logout`, `/change-password`, `/forgot-password` | Verifikasi sesi aktif, logout cookie, ganti kata sandi, & pemulihan akun seragam |
| `GET` / `POST` | `/api/db/sync` | Mengambil dan menyinkronkan **24 tabel** data keuangan personal (selektif per `dirtyDomains`), validasi jurnal (`422`), Period Lock (`422`), & penguncian revisi atomik `FOR UPDATE` (`409`) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/db/transactions` | Paginasi, filter sisi server, & CRUD transaksi per-resource (`POST/PATCH/DELETE` dengan validasi Period Lock `422`, RBAC, pembaruan saldo akun, & `FOR UPDATE` `syncRevision`) |
| `POST` / `GET` / `DELETE` | `/api/db/receipts` | Penyimpanan lampiran struk lintas perangkat pada PostgreSQL (`receipt_attachments`) dengan validasi *magic bytes* (`JPEG`/`PNG`/`WebP`, maks 2 MB) & isolasi ketat per `userId` |
| `POST` | `/api/analyze`, `/api/detect-anomalies`, `/api/compare-monthly-expenses`, `/api/analyze-3month-trend`, `/api/weekly-insights`, `/api/suggest-category`, `/api/parse-natural-transaction`, `/api/analyze-diversification`, `/api/suggest-category-cleanup`, `/api/analyze-category-consolidation` | 10 endpoint analitik inti (`src/server/ai/coreAnalyticsRoutes.ts`, dengan fallback rules-based) |
| `POST` | `/api/income-statement-summary`, `/api/savings-projection`, `/api/estimate-asset-yield`, `/api/smart-cleanup-suggest-categories`, `/api/anomaly-auto-insights`, `/api/anomaly-history-chat`, `/api/ai-budget-projection`, `/api/ai-financial-insights`, `/api/ai-goal-tracker`, `/api/ai-debt-strategy`, `/api/ai-cashflow-debt-allocation`, `/api/debt-interest-savings-tip`, `/api/debt-refinancing-rates` | 13 endpoint analitik terstruktur (`src/server/ai/reportingAndAnomalyRoutes.ts` & `planningAndDebtRoutes.ts`; rincian di [docs/API_AND_DATABASE.md](./docs/API_AND_DATABASE.md)) |
