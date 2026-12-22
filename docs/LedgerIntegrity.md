# Protokol Validasi Integritas Dataset & Panduan `AccountingIntegrityModal`

Dokumen ini menjelaskan siklus hidup validasi integritas buku besar dompet (*Wallet Ledger*) dan **Master Kategori sebagai Sumber Referensi Tunggal (tanpa COA)** pada **Nusantara Wealth**, matriks perbaikan untuk setiap jenis anomali kategori maupun transaksi, serta panduan langkah demi langkah penggunaan **`AccountingIntegrityModal`**.

> **Kebijakan Sumber Tunggal (*Single Source of Truth*)**: Seluruh data transaksi (`categoryId` & `financialImpact`), saldo rekening/dompet, hierarki `masterCategories` (`systemRole`, `aliases`, `isArchived`), konfigurasi KPR, target investasi, dan log perubahan master (`masterChangeLogs`) **disimpan dan dimuat langsung dari PostgreSQL** (`/api/db/sync`)—bukan dari `localStorage` browser—sehingga hasil audit integritas di komputer mana pun selalu identik.

---

## 1. Arsitektur & Diagram Alur Siklus Validasi Integritas

Validasi integritas berjalan secara berlapis: mulai dari hidrasi PostgreSQL + migrasi idempoten kategori v1 (`migrateWorkspaceToCategorySingleReference`), pemeriksaan buku besar dompet (`auditLedgerIntegrity`, `calculateAccountGLBalance`, & `calculateCategoryLedgerBalances`), pemindaian pemetaan kategori (`resolveCategoryReference` & `auditMasterDataHealth`), hingga simulasi dampak saldo sebelum perbaikan diterapkan (`previewSafeAnomalyCleanupImpact`). **Tidak ada lagi penalti atau peringatan COA palsu.**

### 1.1 Diagram Alur Siklus Validasi Integritas (*Flowchart*)

```mermaid
flowchart TD
    A[Login / Reload Aplikasi] --> B[Hidrasi Penuh dari PostgreSQL<br/>GET /api/db/sync]
    B --> C{Data Terhidrasi?<br/>isPgHydrated === true}
    C -- Gagal / Offline --> D[Tahan UI pada Gate Error<br/>Tombol Muat Ulang / Keluar Akun]
    C -- Berhasil --> E[Migrasi Kategori Idempoten v1 & Audit Otomatis<br/>migrateWorkspaceToCategorySingleReference]

    E --> F1[Audit 1: Pemetaan Master Kategori<br/>resolveCategoryReference: categoryId / name / aliases]
    E --> F2[Audit 2: Integritas Buku Besar Dompet<br/>auditLedgerIntegrity]
    E --> F3[Audit 3: Rekonsiliasi Saldo Dompet vs Mutasi<br/>calculateAccountGLBalance & calculateCategoryLedgerBalances]

    F1 --> G1{Ada Kategori Belum<br/>Terdaftar di Master Kategori?}
    G1 -- Ya --> H1[Tampilkan Tabel Anomali Kategori<br/>di Tab 1 Audit Kategori & Dompet]

    F2 --> G2{Ada duplicate_id,<br/>same_day_identical, atau<br/>orphan_transaction?}
    G2 -- Ya --> H2[Populasi Panel Anomali Terpadu<br/>Tab 1 & IntegrityReport]

    F3 --> G3{Ada Selisih<br/>actualCashBalance - glCalculatedBalance != 0?}
    G3 -- Ya --> H3[Hitung Usulan Penyesuaian Saldo<br/>Tab 2: Auto-Reconcile]

    H1 & H2 & H3 --> I[Eksekusi Perbaikan di AccountingIntegrityModal]
    I --> J[Update State React + Catat MasterChangeLog]
    J --> K[Debounce 450ms → POST /api/db/sync<br/>Simpan Atomik ke PostgreSQL]
    K --> L[Skor Integritas = 100%<br/>Konsisten di Semua Perangkat]
```

### 1.2 Diagram Urutan Eksekusi Perbaikan Anomali (*Sequence Diagram*)

```mermaid
sequenceDiagram
    actor User as Pengguna / Auditor
    participant Modal as AccountingIntegrityModal
    participant Engine as accountingEngine & categoryHierarchy
    participant App as App.tsx State Orchestrator
    participant API as Express /api/db/sync
    participant PG as Neon PostgreSQL

    User->>Modal: Buka Modal Audit Data & Dompet (Header Aplikasi)
    Modal->>Engine: calculateAccountGLBalance(), auditLedgerIntegrity(), & resolveCategoryReference()
    Engine-->>Modal: Skor Kesehatan (3 Pilar Bebas COA), Daftar Anomali, & Selisih Dompet
    Modal-->>User: Render Progress Bar + Tabel Temuan

    alt Pembersihan Anomali Transaksi (Duplikat / Yatim)
        User->>Modal: Centang baris anomali & pilih Alihkan / Hapus
        Modal->>Engine: previewSafeAnomalyCleanupImpact(transactions, accounts, options)
        Engine-->>Modal: Proyeksi saldo per rekening (current -> delta -> projected)
        User->>Modal: Klik "Bersihkan Aman" lalu "Konfirmasi & Sinkron Saldo"
        Modal->>App: onUpdateTransactions() + onUpdateAccounts() + addMasterChangeLog()
    else Rekonsiliasi Selisih Saldo Akhir Bulan
        User->>Modal: Verifikasi "Saldo Kas Sebenarnya" di Tab 2
        Modal->>Modal: Hitung proposedAdjustmentEntries (`categoryId` + `financialImpact`)
        User->>Modal: Klik "Eksekusi Penyesuaian Saldo"
        Modal->>App: onApplyAdjustmentEntries() -> Tambah Tx + Update Saldo Rekening
    else Harmonisasi Kategori Belum Terdaftar
        User->>Modal: Klik "Daftarkan Kategori ke Master"
        Modal->>Engine: Tambah node ke masterCategories (`categoryId` + `systemRole`)
        Modal->>App: onHarmonize() + update state transaksi terkait
    end

    App->>API: Debounce 450ms -> POST /api/db/sync (selective dirtyDomains)
    API->>PG: BEGIN TRANSACTION -> SELECT FOR UPDATE -> UPSERT -> COMMIT
    PG-->>User: Data teraudit 100% sinkron di seluruh perangkat
```

---

## 2. Tiga Pilar Skor Kesehatan Integrasi Data (Bebas Penalti COA)

Di bagian atas `AccountingIntegrityModal`, sistem menghitung **Skor Integritas Data** (`overallHealthScore`) secara jujur dari **3 pilar inti** tanpa ketergantungan pada kode COA:

1. **Pemetaan Master Kategori (`categoryMappingPct`)**: Persentase transaksi yang terhubung valid ke `masterCategories` (melalui `categoryId`, nama aktif, atau `aliases` historis).
2. **Keseimbangan Saldo Dompet (`balanceReconciledPct`)**: Persentase rekening/dompet dengan selisih `actualCashBalance - glCalculatedBalance === 0`.
3. **Validitas Buku Besar (`ledgerValidPct`)**: Rasio transaksi bersih terhadap total temuan `auditLedgerIntegrity` (`duplicate_id`, `same_day_identical`, dan `orphan_transaction`).

Predikat kesehatan:
- **`>= 90%`**: *Sangat Sehat* (Hijau)
- **`70% – 89%`**: *Perlu Perhatian* (Kuning/Amber)
- **`< 70%`**: *Anomali Tingkat Tinggi* (Merah/Rose)

---

## 3. Matriks Perbaikan Masalah (*Problem Repair Matrix*)

Gunakan matriks di bawah ini untuk memetakan temuan pada modal audit ke akar penyebab dan tindakan perbaikan yang aman.

### 3.1 Matriks Anomali Master Kategori & Referensi

| Kode / Jenis Anomali | Lokasi Deteksi UI | Akar Penyebab | Dampak Jika Dibiarkan | Tindakan Perbaikan di Aplikasi | Fungsi Inti Terkait |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Kategori Transaksi Belum Terdaftar** | Tab **1. Audit Kategori & Dompet** (*Anomali Kategori Belum Terdaftar*) & `IntegrityReport` | Transaksi hasil impor/input lama memakai nama `tx.category` yang belum ada pada node maupun `aliases` di `masterCategories`. | Pivot memasukkan baris ke *Kategori Tambahan / Penyesuaian Lainnya* dan anggaran tidak mencocokkan `categoryId`. | Klik **Otomatis Daftarkan & Harmoniskan Kategori** pada footer Tab 1. Sistem mendaftarkan kategori ke pohon Master Kategori (`categoryId` + `systemRole`) dan menautkannya otomatis. | `onHarmonize`<br>`resolveCategoryReference`<br>`mergeMissingDefaultCategories` |
| **Kategori Duplikat / Mirip di Master** | **Master Kategori** & `AiAnalysisTab` (*Konsolidasi Kategori*) | Pengguna memiliki dua kategori berbeda ID untuk keperluan yang sama (mis. `Makan` dan `Makanan Harian`). | Pengeluaran serupa terpecah menjadi 2 baris di Laba-Rugi & Grafik Belanja. | Gabungkan kategori melalui **Master Kategori** atau **Konsolidasi Kategori AI** — sistem memindahkan `categoryId` transaksi terkait dan menyimpan nama lama ke `aliases`. | `auditMasterDataHealth`<br>`renameCategoryNode`<br>`archiveCategoryNode` |
| **Riwayat Transaksi Terpotong (`> 2.500` tx)** | Banner Peringatan di `ReportsTab` | Muatan awal `GET /api/db/sync` membatasi 2.500 transaksi terbaru demi kecepatan login. | Rekonsiliasi saldo awal dompet atau laporan tahunan lintas banyak tahun dapat menunjukkan selisih semu sebelum riwayat penuh dimuat. | Klik tombol **Muat Semua Riwayat** pada banner di `ReportsTab` untuk memanggil `/api/db/sync?loadAll=true`. | `syncFromPostgres({ loadAll: true })`<br>`calculateCategoryLedgerBalances` |

### 3.2 Matriks Anomali Transaksi & Buku Besar Dompet (*Wallet Ledger*)

| Kode / Jenis Anomali | Lokasi Deteksi UI | Akar Penyebab | Dampak Saldo Dompet | Tindakan Perbaikan Aman | Fungsi Inti Terkait |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`duplicate_id`**<br>*(ID Duplikat)* | Tab **1** (Panel *Validasi Referensi Akun & Duplikasi Buku Besar*, filter **ID Duplikat**) | Dua atau lebih baris transaksi memiliki `tx.id` yang sama akibat impor ganda atau penggabungan konflik lawas. | `calculateAccountGLBalance` sudah menormalkan agar baris ID ganda tidak dihitung dua kali, tetapi baris kotor tetap tampil di mutasi. | Centang baris duplikat (baris asli tetap aman dipertahankan), tinjau **Pratinjau Dampak Saldo per Rekening**, klik **Bersihkan Aman**, lalu **Konfirmasi & Sinkron Saldo**. | `auditLedgerIntegrity`<br>`previewSafeAnomalyCleanupImpact` |
| **`same_day_identical`**<br>*(Identik Harian)* | Tab **1** (Filter **Identik Harian**) | Entri transaksi berbeda ID tercatat pada tanggal lokal, `accountId`, tipe, kategori, nominal, dan deskripsi yang persis sama. | Saldo dompet terhitung ganda apabila kedua entri benar-benar hasil input ganda yang tidak disengaja. | Verifikasi apakah transaksi memang terjadi 2x di hari sama. Jika duplikat tidak sengaja, centang baris salinan, periksa koreksi saldo pada pratinjau, lalu klik **Konfirmasi & Sinkron Saldo**. | `auditLedgerIntegrity`<br>`normalizeLedgerDateYYYYMMDD` |
| **`orphan_transaction`**<br>*(Transaksi Yatim)* | Tab **1** (Filter **Transaksi Yatim**) | `tx.accountId` kosong (`missing_account_id`) atau merujuk pada ID rekening yang sudah dihapus (`account_not_found`). | Transaksi tidak masuk ke `calculateAccountGLBalance` rekening aktif mana pun, sehingga total arus kas/laporan tidak sinkron dengan saldo kas. | Pada kolom **Rekening / Tindakan**, pilih:<br>• **Alihkan**: pilih rekening tujuan valid (disarankan agar histori kas terjaga).<br>• **Hapus Baris**: hapus permanen jika memang entri sampah.<br>Lalu klik **Bersihkan Aman → Konfirmasi & Sinkron Saldo**. | `auditLedgerIntegrity`<br>`previewSafeAnomalyCleanupImpact` |
| **Selisih Saldo Dompet vs Kas Fisik**<br>*(Unreconciled)* | Tab **1** (Tabel *Audit Saldo Dompet*), `ReportsTab` (*Rekonsiliasi Saldo Dompet*), & Tab **2. Auto-Reconcile** | Pencatatan transaksi manual terlewat, biaya admin bank/bunga belum dicatat, atau perubahan saldo awal rekening tidak selaras. | Status akun tampil **Unreconciled** dan `calculateBalanceSheet().isBalanced` bernilai `false` secara jujur (tanpa angka pengisi diam-diam). | Buka **Tab 2. Auto-Reconcile**, masukkan nominal riil di kolom **Saldo Kas Sebenarnya (Rp)**, periksa **Usulan Penyesuaian Otomatis**, lalu klik **Eksekusi Penyesuaian Saldo**. | `calculateAccountGLBalance`<br>`calculateCategoryLedgerBalances`<br>`applyAccountBalanceChange` |
| **Ketidaksinkronan Kredit / PayLater** | Tab **2. Auto-Reconcile** | Tagihan terpakai kartu kredit/paylater (`usedLimit`) bergeser dari riwayat transaksi belanja & pembayaran tagihan. | Proyeksi `Sisa Limit` & tagihan (`getAccountCreditBill`) tidak cocok dengan tagihan kartu sebenarnya. | Masukkan nilai sisa limit aktual di Tab 2; sistem menghasilkan entri penyesuaian berbasis `categoryId` & `financialImpact` yang memperbarui `currentBalance` & `usedLimit` sekaligus. | `isCreditAccount`<br>`getAccountCreditBill`<br>`applyTransactionsToAccounts` |

---

## 4. Panduan Langkah demi Langkah Menggunakan `AccountingIntegrityModal`

### Langkah 0: Membuka Modal Audit Integritas
1. Pastikan aplikasi sudah selesai memuat data dari PostgreSQL (tidak ada pesan error koneksi cloud).
2. Klik tombol ikon **Perisai / Audit Data & Dompet** pada header atas aplikasi (tersedia di **Mode Lengkap** atau melalui tab **Integritas Dataset** di `ReportsTab`).
3. Di bagian paling atas modal, periksa panel **Tingkat Kesehatan Integrasi Data** untuk melihat skor persentase keseluruhan dan **3 *progress bar* pilar utama** (*Pemetaan Master Kategori*, *Keseimbangan Saldo Dompet*, & *Validitas Buku Besar*).

---

### Langkah 1: Audit Kategori, Anomali Buku Besar, & Saldo Dompet (**Tab `1. Audit Kategori & Dompet`**)
1. Baca **Banner Status** di bagian atas tab:
   - Hijau (*Seluruh Struktur Transaksi & Referensi Valid!*): tidak ada kategori liar, duplikat, atau transaksi yatim.
   - Kuning (*Anomali Integritas Terdeteksi!*): menampilkan ringkasan jumlah kategori belum terdaftar, ID duplikat, identik harian, dan transaksi yatim.
2. **Jika muncul tabel `Anomali Kategori Belum Terdaftar`**:
   - Periksa daftar nama kategori beserta jumlah transaksi (`tx`) dan akumulasi nominalnya.
   - Klik tombol **Otomatis Daftarkan & Harmoniskan Kategori** di footer kanan bawah modal untuk mendaftarkan kategori tersebut ke Master Kategori secara otomatis.
3. **Jika muncul temuan pada panel `Validasi Referensi Akun & Duplikasi Buku Besar`**:
   - Klik **Pindai Ulang** kapan saja untuk menyegarkan hasil scan terbaru.
   - Gunakan filter segmen: **Semua**, **ID Duplikat**, **Identik Harian**, atau **Transaksi Yatim**.
   - Untuk **Transaksi Yatim**, pilih mode **Alihkan** (lalu pilih rekening tujuan) atau **Hapus Baris** pada kolom *Rekening / Tindakan*.
   - Centang baris yang ingin diperbaiki (atau klik **Pilih Semua**).
   - Periksa tabel **Pratinjau Dampak Saldo per Rekening** (*Saldo Saat Ini → Koreksi Bersih → Proyeksi Saldo Akhir*).
   - Klik **Bersihkan Aman (N Baris)**, baca ringkasan konfirmasi, lalu klik **Konfirmasi & Sinkron Saldo**.
4. **Periksa tabel `Audit Saldo Buku Besar Dompet & Log Transaksi`**:
   - Pastikan seluruh rekening berstatus hijau **Reconciled**. Jika ada rekening berstatus **Unreconciled**, lanjutkan ke **Tab 2**.

---

### Langkah 2: Menyeimbangkan Saldo Dompet & Kas Fisik (**Tab `2. Auto-Reconcile`**)
1. Buka tab **2. Auto-Reconcile** (lencana angka merah menandakan jumlah rekening yang memiliki selisih).
2. Pada tabel **1. Verifikasi Saldo Kas Fisik Sebenarnya (End-of-Month Statement)**:
   - Cocokkan kolom **Saldo Terhitung** dengan mutasi rekening bank/dompet fisik Anda.
   - Ubah angka pada kolom input **Saldo Kas Sebenarnya (Rp)** jika berbeda dari angka yang tercatat.
   - Kolom **Selisih (Variance)** otomatis menampilkan nominal surplus (`+`) atau defisit (`-`).
3. Gulir ke bagian **2. Usulan Penyesuaian Otomatis**:
   - **Defisit kas (`difference < 0`)** → mengusulkan transaksi `expense` (*Biaya Operasional Lainnya*, dengan `categoryId` & `financialImpact: 'expense'`).
   - **Surplus kas (`difference > 0`)** → mengusulkan transaksi `income` (*Pendapatan Lainnya*, dengan `categoryId` & `financialImpact: 'income'`).
   - Periksa proyeksi saldo (`Proyeksi Saldo` atau `Sisa Limit` untuk kartu kredit/paylater).
4. Klik tombol **Eksekusi Penyesuaian Saldo (N)** untuk membukukan entri penyesuaian resmi dan menyamakan saldo dompet menjadi **100% Match**.

---

### Langkah 3: Audit Jejak Perubahan & Ekspor CSV (**Tab `Log Riwayat Master`**)
1. Buka tab **Log Riwayat Master** untuk meninjau jejak audit setiap aksi `CREATE`, `UPDATE`, `DELETE`, `RECONCILE`, dan `SYNC` pada `Account`, `Category`, maupun `KPR`.
2. Gunakan kotak pencarian teks dan filter dropdown aksi (**Semua Aksi**, **CREATE**, **UPDATE**, **DELETE**, **RECONCILE**, **SYNC**).
3. Klik **Ekspor Log (CSV)** untuk mengunduh berkas `Log_Perubahan_MasterData_YYYY-MM-DD.csv` sebagai arsip audit eksternal.
4. *(Opsional)* Klik **Bersihkan Log → Ya, Bersihkan** hanya jika arsip CSV sudah diamankan; log yang dibersihkan juga akan ikut tersinkron ke tabel `user_master_configs` di PostgreSQL.

---

## 5. Contoh Skenario Perbaikan Anomali Nyata

### Skenario A: Transaksi Impor Memakai Kategori Belum Terdaftar di Master
- **Kondisi Awal**:
  - Pengguna mengimpor mutasi bank CSV yang berisi 4 transaksi berkategori `"Langganan Cloud"`, yang belum ada di `masterCategories`.
  - `Skor Integritas Data` turun ke `92%` karena pilar *Pemetaan Master Kategori* mendeteksi kategori belum terhubung `categoryId`.
- **Langkah Perbaikan**:
  1. Buka **Tab 1. Audit Kategori & Dompet** → lihat tabel *Anomali Kategori Belum Terdaftar*.
  2. Klik **Otomatis Daftarkan & Harmoniskan Kategori**.
- **Hasil Akhir**:
  - Node `"Langganan Cloud"` ditambahkan ke `masterCategories` dengan `categoryId` permanen, seluruh 4 transaksi terikat otomatis, dan Pivot/Anggaran langsung menampilkan kategori tersebut secara konsisten (`Skor = 100%`).

### Skenario B: Transaksi Duplikat Identik Harian & Transaksi Yatim Setelah Hapus Dompet
- **Kondisi Awal**:
  - Pengguna mencatat pengeluaran makan siang `"Nasi Padang"` sebesar `Rp 45.000` di rekening `"Gopay"` dua kali pada tanggal yang sama (`same_day_identical`), sehingga saldo `"Gopay"` terpotong `Rp 90.000` (saldo tercatat `Rp 410.000`, seharusnya `Rp 455.000`).
  - Selain itu, terdapat 1 transaksi pemasukan `Rp 250.000` berstatus `orphan_transaction` karena `accountId` merujuk ke dompet lama yang sudah dihapus.
- **Langkah Perbaikan & Membaca Pratinjau**:
  1. Buka **Tab 1. Audit Kategori & Dompet** → panel **Validasi Referensi Akun & Duplikasi Buku Besar**.
  2. Centang baris salinan `"Nasi Padang"` (`-Rp 45.000`).
  3. Pada baris transaksi yatim (`+Rp 250.000`), pilih mode **Alihkan** dan arahkan ke rekening tujuan `"BCA Utama"` (saldo saat ini `Rp 10.000.000`), lalu centang baris tersebut.
  4. Periksa tabel **Pratinjau Dampak Saldo per Rekening**:
     - `"Gopay"`: `Rp 410.000` → Koreksi Bersih `+Rp 45.000` → Proyeksi Saldo Akhir **`Rp 455.000`**.
     - `"BCA Utama"`: `Rp 10.000.000` → Koreksi Bersih `+Rp 250.000` → Proyeksi Saldo Akhir **`Rp 10.250.000`**.
  5. Klik **Bersihkan Aman (2 Baris)** → **Konfirmasi & Sinkron Saldo**.
- **Hasil Akhir**:
  - Kedua saldo rekening langsung tersinkronisasi tanpa membuang histori transaksi valid, dan buku besar kembali bersih (`0` anomali).

### Skenario C: Selisih Saldo Dompet vs Rekening Koran Akhir Bulan (Biaya Admin & Bunga Bank)
- **Kondisi Awal**:
  - Menurut perhitungan mutasi di sistem (`Saldo Terhitung`), rekening `"Mandiri Tabungan"` bernilai `Rp 8.525.000`.
  - Saat mengecek mutasi m-banking akhir bulan, saldo fisik riil adalah `Rp 8.510.000` (terpotong biaya admin bank `Rp 15.000` yang belum sempat dicatat).
- **Langkah Perbaikan**:
  1. Buka **Tab 2. Auto-Reconcile**.
  2. Pada baris `"Mandiri Tabungan"`, ubah kolom **Saldo Kas Sebenarnya (Rp)** menjadi `8510000`.
  3. Kolom **Selisih (Variance)** otomatis menampilkan `-Rp 15.000` (`Selisih Rp 15.000`).
  4. Pada bagian **2. Usulan Penyesuaian Otomatis**, sistem menyiapkan entri `expense` (*Penyesuaian Defisit (-)*) sebesar `Rp 15.000` dengan `categoryId` & `financialImpact: 'expense'` (`Proyeksi Saldo: Rp 8.525.000 → Rp 8.510.000`).
  5. Klik **Eksekusi Penyesuaian Saldo (1)**.
- **Hasil Akhir**:
  - Entri penyesuaian resmi tercatat pada tanggal lokal hari ini, saldo `"Mandiri Tabungan"` turun ke `Rp 8.510.000`, dan status di Tab 1 serta `ReportsTab` berubah menjadi **Reconciled** (`Match 100%`).

---

## 6. Checklist Audit Bulanan Praktis

Jalankan daftar periksa berikut setiap akhir bulan (atau sebelum melakukan Tutup Buku & Ekspor SPT/Excel 8-Sheet):

- [ ] **1. Pastikan Sinkronisasi PostgreSQL Aktif & Riwayat Lengkap**: Pastikan halaman utama terbuka normal tanpa peringatan kegagalan koneksi, dan tekan **Muat Semua Riwayat** di `ReportsTab` bila akun memiliki `> 2.500` transaksi.
- [ ] **2. Tinjau Skor Integritas Data**: Buka `AccountingIntegrityModal` dan pastikan skor keseluruhan bernilai **`100%` (Sangat Sehat)** pada ketiga *progress bar* (*Pemetaan Master Kategori*, *Keseimbangan Saldo Dompet*, & *Validitas Buku Besar*).
- [ ] **3. Daftarkan Kategori Baru (*Tab 1*)**: Jika muncul tabel *Anomali Kategori Belum Terdaftar*, klik **Otomatis Daftarkan & Harmoniskan Kategori** agar laporan pivot dan anggaran akurat.
- [ ] **4. Bersihkan Duplikat & Transaksi Yatim (*Tab 1*)**: Klik **Pindai Ulang**, periksa filter *ID Duplikat*, *Identik Harian*, dan *Transaksi Yatim*, lalu tinjau *Pratinjau Dampak Saldo per Rekening* sebelum menekan **Konfirmasi & Sinkron Saldo**.
- [ ] **5. Cocokkan Mutasi Rekening & Kartu Kredit (*Tab 2*)**: Bandingkan *Saldo Terhitung* dengan saldo riil m-banking, dompet tunai, e-wallet, serta tagihan kartu kredit/paylater, lalu jalankan **Eksekusi Penyesuaian Saldo** bila ada selisih admin/bunga.
- [ ] **6. Tinjau Tutup Buku & Ekspor Arsip (*ReportsTab & Header*)**: Jalankan verifikasi di **Tutup Buku Bulanan**, unduh **Excel 8-Sheet** / **PDF Paket Tutup Buku**, ekspor **Log Riwayat Master (CSV)**, serta simpan berkas JSON terenkripsi melalui tombol **Backup**.

