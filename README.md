# Nusantara Wealth

Nusantara Wealth adalah aplikasi pencatatan dan manajemen keuangan pribadi berbasis web (PWA). Anda dapat mencatat transaksi harian, mengimpor mutasi bank (PDF, CSV, TXT), melampirkan struk, menyusun anggaran bulanan, memantau investasi emas dan portofolio, menghitung simulasi KPR dan utang, serta melihat laporan keuangan yang selaras di semua halaman. Seluruh data tersimpan di server cloud PostgreSQL (Neon) dan dilengkapi fitur analisis pengeluaran berbasis Google Gemini.

---

## Daftar Isi

- [Fitur Utama](#fitur-utama)
- [Cara Kerja Perhitungan & Sinkronisasi](#cara-kerja-perhitungan--sinkronisasi)
- [Teknologi yang Digunakan](#teknologi-yang-digunakan)
- [Struktur Menu Aplikasi](#struktur-menu-aplikasi)
- [Keamanan & Cadangan Data](#keamanan--cadangan-data)
- [Instalasi Lokal](#instalasi-lokal)
- [Panduan Penggunaan Singkat](#panduan-penggunaan-singkat)
- [Ringkasan Endpoint API](#ringkasan-endpoint-api)

---

## Fitur Utama

### 1. Ringkasan Keuangan & Analisis
- Panduan mulai cepat untuk pengguna baru agar bisa langsung mengisi saldo awal rekening, transaksi pertama, dan cicilan utang.
- Ringkasan kekayaan bersih, total saldo kas dan bank, perbandingan pemasukan terhadap pengeluaran bulanan, serta grafik tren kekayaan bersih.
- Target tabungan (*Goal Tracker*) lengkap dengan progres dan simulasi setoran.
- Mode privasi untuk menyembunyikan angka saldo di layar saat membuka aplikasi di tempat umum.
- Analisis pengeluaran dan deteksi lonjakan biaya dengan Google Gemini: perbandingan pengeluaran antar bulan, tren 3 bulan terakhir, perbandingan dua kategori, ringkasan mingguan, dan tanya-jawab riwayat lonjakan belanja.

### 2. Laporan Keuangan & Tutup Buku
- Dua mode tampilan: **Mode Ringkas** untuk pemantauan harian dan **Mode Lengkap** untuk tutup buku bulanan, penyesuaian non-kas, audit data, serta ekspor lengkap.
- Seluruh laporan membaca satu daftar **Master Kategori** yang sama, tanpa pemetaan kode COA yang membingungkan. Angka di Dashboard, Neraca, Neraca Saldo, Laba-Rugi, Pivot, Arus Kas, Rasio Kesehatan CFP, Tutup Buku, PDF, SPT, dan Excel cocok tanpa selisih.
- **Neraca & Neraca Saldo**: menampilkan posisi Aset, Kewajiban, Ekuitas (Kekayaan Bersih), tabel Neraca Saldo dengan kolom Debit dan Kredit per kategori, serta tabel cek kesesuaian saldo rekening terhadap riwayat mutasi.
- **Tutup Buku Bulanan & Penyesuaian Non-Kas**: daftar periksa tutup buku bulanan, penguncian periode agar transaksi bulan yang sudah ditutup tidak berubah tidak sengaja, arsip dokumen pendukung, dan pencatatan penyesuaian non-kas (penyusutan aset tetap, akrual bunga utang) lengkap dengan entri pembalik.
- **Pajak PPh & Zakat**: estimasi PPh 21 Karyawan dan Pekerja Bebas (tarif 5 lapis UU HPP dengan pemisahan hasil investasi PPh Final), serta kalkulator Zakat Mal dan Zakat Profesi (standar BAZNAS 85 gram emas/12 dan Qiyas 522 kg beras).
- **Ekspor Lengkap**: unduh laporan ke PDF, CSV, paket SPT Tahunan (Harta & Utang), dan **Excel 8-Sheet** (Ringkasan, Transaksi, Rekap Kategori, Rekonsiliasi Dompet, Neraca Keuangan, Portofolio & Aset, Utang & KPR, serta SPT).

### 3. Transaksi Harian & Anggaran
- Catat cepat (`Alt+N`) dengan preset pengeluaran harian (kopi, makan siang, bensin, parkir, belanja harian), preset kustom buatan sendiri yang tersinkron di cloud, serta input kalimat bebas (contoh: *"Beli kopi 45rb pakai Gopay"*).
- Mendukung transaksi Pemasukan, Pengeluaran, Tabungan, Investasi, transfer antar rekening, transaksi berulang otomatis, pengingat jatuh tempo, dan ubah kategori secara massal.
- Impor mutasi rekening dari CSV, TSV, TXT, maupun **PDF e-statement bank** (termasuk PDF ber-password yang diproses lokal di browser) dengan deteksi transaksi ganda.
- Lampiran foto struk yang tersimpan di server sehingga bisa dibuka kembali dari perangkat lain.
- Rencana anggaran bulanan yang memisahkan batas pengeluaran dengan target tabungan/investasi, dilengkapi saran penyeimbangan pos anggaran dan kalkulator dana darurat.

### 4. Investasi, Utang & Simulasi KPR
- Pelacakan portofolio berbasis unit (Gram, Lot, Lembar, Unit), pencatatan dividen, riwayat perubahan harga, grafik ROI, kalkulator inflasi, dan simulasi pertumbuhan investasi.
- **Dual-Pricing Emas / Logam Mulia**: memisahkan harga beli (untuk modal rata-rata) dan harga jual kembali/*buyback* (untuk nilai pasar bersih, selisih *spread*, dan titik impas).
- **Kapasitas Cicilan Utang**: menghitung rasio cicilan terhadap pendapatan bulanan dengan peringatan saat melewati batas sehat 30%.
- **Kalkulator KPR & Pinjaman**: mendukung KPR Subsidi FLPP (anuitas tahunan BTN), anuitas bulanan, bunga berjenjang (*fixed* ke *floating*), bunga flat, serta preset pinjaman (SPinjam, SPayLater, GoPay Pinjam, Kredivo, KTA) dengan kolom penyesuaian cicilan aktual.
- Status pembayaran siklus otomatis (termasuk tagihan yang dibayar sebelum jatuh tempo), proteksi saldo saat bayar cicilan, serta simulasi percepatan pelunasan *Snowball* dan *Avalanche*.

### 5. Pengaturan Rekening & Master Kategori
- Pengelolaan Dompet Tunai, Rekening Bank, E-Wallet, Kartu Kredit, dan PayLater dengan pemantauan limit, tagihan berjalan, dan tanggal jatuh tempo.
- Pengelolaan **Master Kategori** hierarkis. Saat Anda mengganti nama kategori, seluruh riwayat transaksi dan laporan otomatis mengikuti nama baru tanpa memecah catatan lama. Kategori yang tidak lagi dipakai dapat diarsipkan tanpa menghapus riwayatnya.

---

## Cara Kerja Perhitungan & Sinkronisasi

### Mesin Perhitungan Berbasis Kategori
Semua perhitungan keuangan dipusatkan di `src/utils/accountingEngine.ts` dan `src/utils/categoryLedgerBalances.ts`. Tanggal transaksi selalu memakai waktu lokal perangkat agar pencatatan dini hari (00:00 sampai 07:00 WIB) tidak bergeser ke hari sebelumnya.

Setiap transaksi diklasifikasikan ke 14 sifat keuangan agar tidak terjadi penghitungan ganda. Transfer antar rekening, pembelian investasi, talangan piutang, uang muka titipan, dan cicilan pokok utang tidak dihitung sebagai pengeluaran operasional. Khusus cicilan KPR, porsi bunga masuk ke Laba-Rugi sedangkan porsi pokok mengurangi sisa utang.

### Sinkronisasi Cloud PostgreSQL
Data keuangan dan pengaturan kategori dimuat langsung dari Neon PostgreSQL saat login dan disimpan otomatis setelah jeda 450 ms ketika ada perubahan. Sinkronisasi hanya mengirim bagian data yang berubah, dilindungi pengecekan versi revisi agar dua perangkat tidak saling menimpa secara diam-diam.

Untuk akun dengan data lama sebelum pembaruan Master Kategori tunggal, aplikasi menjalankan migrasi otomatis satu kali saat login atau saat memulihkan file backup. Data lama tidak dihapus dan kolom/tabel historis di database tetap dipertahankan secara pasif agar kompatibel.

```mermaid
flowchart LR
    PG[(Neon PostgreSQL)] -->|Login & Muat Data| State[State Aplikasi & Master Kategori]
    State --> Engine[Mesin Perhitungan & Neraca Saldo]
    Engine --> UI[Dashboard, Laporan, PDF, SPT & Excel 8-Sheet]
    State -->|Simpan Otomatis 450ms| PG
```

### Dokumentasi Teknis (`/docs`)
Penjelasan teknis lengkap untuk pengembang tersedia di [Indeks Dokumentasi Teknis](./docs/README.md):
- [Arsitektur Sistem](./docs/ARCHITECTURE.md), [Referensi Modul & Tipe](./docs/CORE_MODULES_AND_TYPES.md), dan [Katalog Komponen UI](./docs/COMPONENTS_AND_EXTENSION_GUIDE.md).
- [Mesin Perhitungan & Aturan Keuangan](./docs/ACCOUNTING_ENGINE.md), [Siklus Hidup Mesin & Integritas](./docs/ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md), dan [Panduan Audit Data](./docs/LedgerIntegrity.md).
- [Spesifikasi API & Database](./docs/API_AND_DATABASE.md), [Protokol Sinkronisasi PostgreSQL](./docs/DATA_SYNCHRONIZATION_PROTOCOL.md), dan [Panduan Keamanan](./docs/SECURITY.md).
- [Riwayat Audit & Roadmap](./docs/AUDIT_AND_ROADMAP.md) serta [Rencana Analitik Produk](./docs/ANALYTICS_TRACKING_PLAN.md).

---

## Teknologi yang Digunakan

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Motion, Recharts, D3.js (`d3`, `d3-sankey`), Lucide Icons.
- **Sistem Desain**: Light-first dengan sidebar gelap (`#0F172A`), tipografi Plus Jakarta Sans, Commissioner, dan IBM Plex Mono (`tabular-nums`), terdokumentasi di [DESIGN.md](./DESIGN.md).
- **Backend**: Express.js modular (`server.ts`, `src/server/*`), validasi skema payload **Zod** (`src/server/requestSchemas.ts`, `HTTP 400 VALIDATION_ERROR`), autentikasi cookie `HttpOnly`, proteksi CSRF, pembatasan laju (*rate limiter*), kompresi respons Brotli/Gzip (`src/server/httpCompression.ts`), cache `immutable` untuk aset `/assets/*`, header `X-Frame-Options: DENY`, dan strict CSP (`script-src 'self'`, `frame-ancestors 'none'`).
- **Kualitas Kode & Struktur Modular**: TypeScript ketat (`strict: true`, `noUnusedLocals: true`, `0` tipe `any` eksplisit, `0` `eslint-disable`), **ESLint 9** (`@typescript-eslint`, `react-hooks`, `jsx-a11y`), klien API modular di `src/api/*`, `WorkspaceContext` di `src/context/WorkspaceContext.tsx`, mesin akuntansi modular di `src/utils/accounting/*`, router sinkronisasi server modular di `src/server/sync*.ts`, hook domain di `src/hooks/*`, komponen terpecah per fitur (`src/components/layout/`, `reports/closing/`, `debt/`, `transactions/`, `investments/`, `dashboard/`, `ai/`), bundel awal Login ramping (`index-*.js` `11,9 kB`, `LoginScreen` lazy tanpa `vendor-motion`, serta `vendor-react` dan `icon-catalog` terpisah), dan pengujian E2E Playwright terhadap server Express nyata (`scripts/e2e-express-server.ts`).
- **Database**: Neon PostgreSQL (`pg` + SSL), Drizzle ORM (21 tabel skema + migrasi SQL berversi `001` sampai `005`).
- **AI & Dokumen**: `@google/genai` (23 endpoint AI dengan estimasi lokal jika API key belum diatur), `pdfjs-dist` (ekstraksi e-statement PDF lokal), `write-excel-file` (ekspor Excel 8-sheet), `jspdf` dan `html2canvas` (ekspor PDF), serta PWA Service Worker + antrean offline IndexedDB.

---

## Struktur Menu Aplikasi

1. **Utama & Harian**: Dashboard Utama, Transaksi & Mutasi, Dompet & Rekening.
2. **Anggaran & Kekayaan**: Anggaran Bulanan, Dana Darurat, Investasi & Portofolio, Utang & Cicilan KPR.
3. **Laporan & Analisis**: Laporan Keuangan, Analisis Pengeluaran.
4. **Pengaturan & Audit**: Master Kategori, Audit Data & Saldo (Mode Lengkap), Log Audit, Akun & Keamanan, Backup & Restore.

---

## Keamanan & Cadangan Data

- **Sesi & Password**: autentikasi menggunakan cookie sesi `nw_session` bertanda tangan HMAC-SHA256 (`HttpOnly; SameSite=Lax; Secure` di produksi) dengan tombol **Keluar dari Semua Perangkat Lain** (`POST /api/db/auth/revoke-all-sessions`), pencabutan sesi saat ganti password, kode pemulihan 1x pakai, dan hashing password `crypto.scrypt` asinkron.
- **Isolasi Data & Korelasi Log**: setiap query database difilter ketat per pengguna dengan kontrol peran (`owner`, `finance`, `auditor`), header korelasi `X-Request-Id` antar klien dan server, serta penyamaran log sensitif.
- **Backup Terenkripsi Portabel**: pengguna bisa mengunduh dan memulihkan seluruh data beserta foto struk tersimpan di server ke file JSON terenkripsi PBKDF2 + AES-GCM-256 melalui menu Backup & Restore.
- **Antrean Offline PWA & Pemulihan Tutup Tab**: pencatatan transaksi saat koneksi terputus diisolasi per akun (`userId`), dicek revisi server sebelum dikirim ulang, dan perubahan tertunda saat menutup tab berukuran besar (`> 60 KB`) otomatis diamankan lalu dipulihkan pada sesi berikutnya.

---

## Instalasi Lokal

### 1. Prasyarat
- Node.js versi `>= 20` dan npm.
- Database PostgreSQL (disarankan Neon PostgreSQL).
- API Key Google Gemini (`GEMINI_API_KEY`), opsional karena tersedia fallback estimasi lokal.

### 2. Pasang Dependensi & Konfigurasi
```bash
npm install
cp .env.example .env
```

Isi variabel utama di `.env`:
```env
GEMINI_API_KEY="your_gemini_api_key"
APP_URL="http://localhost:3000"
DATABASE_URL="postgresql://USER:PASSWORD@ep-your-endpoint.region.aws.neon.tech/neondb?sslmode=require"
DATABASE_SSL_MODE="require"
SESSION_SECRET="minimal-32-karakter-acak-untuk-cookie-sesi"
```

### 3. Jalankan Aplikasi & Pengujian
```bash
# Server development pada http://localhost:3000
npm run dev

# Cek tipe TypeScript ketat + ESLint (TS, React Hooks, a11y, 0 eslint-disable) dan jalankan 56 berkas test
npm run lint
npm test

# Build dan jalankan produksi
npm run build
npm start
```

---

## Panduan Penggunaan Singkat

1. **Masuk atau daftar akun** di `http://localhost:3000`, lalu pilih mulai dari data kosong atau data contoh.
2. **Siapkan rekening dan kategori** di menu Dompet & Rekening serta Master Kategori. Anda bisa mengganti nama atau mengarsipkan kategori kapan saja.
3. **Atur anggaran dan dana darurat** di menu Anggaran Bulanan dan Dana Darurat.
4. **Catat transaksi harian** melalui tombol Catat Cepat (`Alt+N`), input kalimat bebas, impor mutasi bank PDF/CSV, atau jadwal transaksi berulang.
5. **Pantau utang, KPR, dan investasi** di menu Utang & Cicilan KPR serta Investasi & Portofolio.
6. **Buka Laporan Keuangan dan Analisis Pengeluaran** untuk memeriksa Neraca, Neraca Saldo, Laba-Rugi, diagram arus kas, estimasi pajak dan zakat, tutup buku bulanan, serta ekspor PDF/Excel. Simpan cadangan terenkripsi secara berkala lewat tombol Backup.

---

## Ringkasan Endpoint API

| Method | Endpoint | Fungsi |
| :--- | :--- | :--- |
| `GET` | `/api/health`, `/api/ready`, `/api/db/health` | Status server, kesiapan layanan, dan koneksi database |
| `POST` | `/api/db/auth/register`, `/login` | Registrasi dan login dengan cookie `nw_session` `HttpOnly` |
| `GET` / `POST` | `/api/db/auth/me`, `/logout`, `/revoke-all-sessions`, `/change-password`, `/forgot-password` | Cek sesi, keluar, cabut semua sesi perangkat lain, ganti kata sandi, dan pemulihan akun |
| `GET` / `POST` | `/api/db/sync` | Muat dan sinkronkan data keuangan per domain, dengan pengecekan kunci periode (`422`) dan revisi (`409`) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/db/transactions` | Daftar transaksi berpaginasi (termasuk filter `categoryId`) serta tambah, ubah, dan hapus transaksi |
| `POST` / `GET` / `DELETE` | `/api/db/receipts` | Unggah, baca, dan hapus lampiran struk (JPEG/PNG/WebP, maks 2 MB) |
| `POST` | `/api/analyze`, `/api/detect-anomalies`, `/api/compare-monthly-expenses`, `/api/analyze-3month-trend`, `/api/weekly-insights`, `/api/suggest-category`, `/api/parse-natural-transaction`, `/api/analyze-diversification`, `/api/suggest-category-cleanup`, `/api/analyze-category-consolidation` | 10 endpoint analisis keuangan inti dengan fallback lokal |
| `POST` | `/api/income-statement-summary`, `/api/savings-projection`, `/api/estimate-asset-yield`, `/api/smart-cleanup-suggest-categories`, `/api/anomaly-auto-insights`, `/api/anomaly-history-chat`, `/api/ai-budget-projection`, `/api/ai-financial-insights`, `/api/ai-goal-tracker`, `/api/ai-debt-strategy`, `/api/ai-cashflow-debt-allocation`, `/api/debt-interest-savings-tip`, `/api/debt-refinancing-rates` | 13 endpoint analisis terstruktur (rincian lengkap di [docs/API_AND_DATABASE.md](./docs/API_AND_DATABASE.md)) |
