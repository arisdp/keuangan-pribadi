# Protokol Sinkronisasi Data (Neon PostgreSQL Single Source of Truth)

Panduan teknis mendalam berbahasa Indonesia untuk tim pengembang **Nusantara Wealth** mengenai mekanisme sinkronisasi data antara state aplikasi di `src/App.tsx` dan **Neon PostgreSQL** (`Drizzle ORM` + Express API), termasuk hidrasi otoritatif + migrasi idempoten Master Kategori v1, *debouncing*, deduplikasi *signature*, kontrol konkurensi optimistik (`syncRevision` HTTP `409`), validasi Period Lock (`422`), peringatan riwayat terpotong (`> 2.500` transaksi), dan pemulihan kegagalan.

---

## 1. Arsitektur Persistensi & Sinkronisasi

Aplikasi menempatkan **Neon PostgreSQL** sebagai **Sumber Tunggal (*Single Source of Truth*)** untuk seluruh data finansial dan konfigurasi master. Browser tidak menyimpan salinan data keuangan di `localStorage` (`secureStorage` hanya menyimpan metadata sesi `fin_current_user` dan preferensi non-finansial ringan):

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ LAYER 1: IN-MEMORY ORCHESTRATOR (src/App.tsx + src/hooks/*)                  │
│  State domain keuangan pribadi, Master Kategori Single Reference             │
│  (`categoryId`, `systemRole`, `aliases`, `financialImpact`), & Audit Pribadi │
│  (Otomatis menjalankan migrateWorkspaceToCategorySingleReference v1)         │
└──────────────────────────────────┬───────────────────────────────────────────┘
                                   │ 450ms Debounce + dirtyDomains Selektif
                                   │ + expectedRevision (FOR UPDATE Locking)
                                   │ (Tanpa payload journalEntries/Lines COA)
                                   ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ LAYER 2: NEON POSTGRESQL (21 TABEL SKEMA + schema_migrations 001–004)        │
│  GET / POST /api/db/sync · CRUD /api/db/transactions · /api/db/receipts      │
│  Cookie HttpOnly (nw_session) + CSRF + RBAC (owner/finance/auditor)          │
│  Period Lock (422) + FOR UPDATE syncRevision (409) + Legacy Safe Guards      │
│  Retry 3x Exp (Client) + withDbRetry 3x + db.transaction Atomik (Server)     │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Alur Siklus Hidup Hidrasi, Migrasi Idempoten & Simpan Otomatis

```text
[Pengguna Login via POST /api/db/auth/login atau /register]
       │
       ├──► Server menerbitkan cookie sesi HttpOnly (`nw_session` HMAC-SHA256)
       │
       └──► Hidrasi Penuh PostgreSQL: syncFromPostgres()
                ├── GET /api/db/sync (identitas userId diambil eksklusif dari cookie sesi)
                ├── Server mengambil seluruh tabel data personal terfilter `user_id` + `syncRevision` + `syncMeta` + `workspaceRole`
                ├── Jalankan `migrateWorkspaceToCategorySingleReference()` (idempoten v1):
                │      • Menormalkan `masterCategories` (`systemRole`, `aliases`, hapus tag `[xxxx]`)
                │      • Mengisi `categoryId` (transactions, budgets, recurring, savingsGoals) & `financialImpact`
                │      • Jika ada data lama yang ditingkatkan -> tandai agar tersimpan 1x ke PG bersama `categoryMigrationVersion = 1`
                ├── Simpan `syncMeta` (jika `truncated === true` / >2.500 tx, tampilkan banner "Muat Semua Riwayat" di ReportsTab)
                ├── setIsPgHydrated(true)
                └── 401 Unauthorized? -> reset sesi & kembali ke LoginScreen

[Mutasi State Domain di Aplikasi (setelah isPgHydrated === true)]
       │
       └──► Debounce 450ms (`usePostgresDebouncedSync`):
              1. Hitung signature per domain (`dirtyDomains`, termasuk `categoryMigrationVersion` di `MASTER_CONFIG_DOMAIN_KEYS`)
              2. Jika === lastPgSyncSignatureRef -> lewati (deduplikasi)
              3. Kirim POST /api/db/sync disertai `expectedRevision` & `dirtyDomains` (tanpa mengirim payload jurnal COA warisan)
              4. Sukses -> perbarui `syncRevisionRef` dari respons server
              5. HTTP 409 Conflict -> muat ulang revisi terbaru dari PostgreSQL
              6. Gagal jaringan -> reset `lastPgSyncSignatureRef = ''` agar percobaan berikutnya tetap berjalan
```

---

## 3. Protokol Sinkronisasi Neon PostgreSQL (`src/apiClient.ts`, `src/server/syncRoutes.ts`, `transactionRoutes.ts`, `receiptRoutes.ts`)

### A. Protokol Sisi Klien (`syncToPostgres`, `syncFromPostgres`, & Receipt/Transaction Helpers)
1. **Autentikasi Cookie `HttpOnly` & CSRF**: Seluruh permintaan `/api/db/*` mengirim kredensial cookie `nw_session` dan header `X-Requested-With: XMLHttpRequest` yang diverifikasi server (`extractSessionFromRequest` & `isCsrfRequestValid`).
2. **Exponential Backoff & Klasifikasi Error SQLSTATE (`maxRetries = 3`)**:
   - Jeda tunggu antar percobaan untuk gangguan jaringan/timeout: `Math.pow(2, attempt - 1) * 1000` (`1.000ms`, `2.000ms`, `4.000ms`).
   - **Fail-Fast (Tanpa Retry)**: Status `401` (sesi kedaluwarsa), `403` (`FORBIDDEN_ROLE` / `CSRF_INVALID`), `409` (`SYNC_REVISION_CONFLICT`), `422` (`JOURNAL_VALIDATION_FAILED` / `PERIOD_LOCK_VIOLATION`), atau error skema SQL (`42703`, `42P01`, `23502`, `23505`, `22P02`, `42000`) langsung dihentikan tanpa pengulangan sia-sia.
   - **Connection / Compute Cold-Start Error (`08000`–`08006`, `57P01`–`57P03`, HTTP `>= 500`, atau `FETCH_NET_ERR`)**: Memanggil `checkPostgresHealth()` lalu mengulang hingga 3 kali.
3. **Penyimpanan Struk Out-of-Band (`/api/db/receipts`)**: Lampiran gambar struk diunggah terpisah via `uploadReceiptPostgres()` (disimpan sebagai `receiptStorageKey` + `receiptStorageProvider: 'server_blob'` pada transaksi) dan dimuat on-demand lintas perangkat via `fetchReceiptPostgres()` agar tidak memenuhi payload sinkronisasi.

### B. Protokol Sisi Server (`syncRoutes.ts` & `transactionRoutes.ts`)
1. **Pembacaan (`GET /api/db/sync`)**:
   - Memverifikasi sesi `nw_session`, lalu mengambil seluruh tabel keuangan personal yang terfilter ketat `eq(table.userId, session.userId)` (beserta `categoryId`, `financialImpact`, `investment_price_history`, `debt_payments`, `workspaceRole`, `syncMeta`, dan `user_master_configs` termasuk `categoryMigrationVersion`).
   - Secara default memuat hingga `2.500` transaksi terbaru demi kecepatan awal dan menandai `syncMeta.truncated = true` bila total transaksi lebih banyak; panggilan dengan `?loadAll=true` (tombol **Muat Semua Riwayat** di `ReportsTab`) memuat seluruh histori agar rekonsiliasi saldo dompet & neraca historis tetap akurat 100%.
   - Tipe numerik `NUMERIC/DECIMAL` PostgreSQL dikonversi kembali menjadi tipe `number` JavaScript melalui helper `mapToNum()` khusus untuk kolom finansial agar kolom tanggal string tetap utuh.
2. **Penulisan Atomik & Penguncian Baris (`POST /api/db/sync` & CRUD `/api/db/transactions`)**:
   - Memvalidasi RBAC (`owner`/`finance`), immutabilitas periode tutup buku terkunci (`validateLockedPeriodIntegrity`, HTTP `422 PERIOD_LOCK_VIOLATION`), dan validasi jurnal opsional hanya jika payload klien warisan menyertakan `journalEntries`/`journalLines` (`hasJournalPayload`).
   - Karena klien aktif berbasis Master Kategori tidak lagi mengirim `journalEntries`/`journalLines`, `syncRoutes.ts` melewatkan domain jurnal secara aman sehingga baris historis lama di PostgreSQL tetap terjaga utuh tanpa terhapus.
   - Dibungkus `withDbRetry(..., 3)` untuk menangani *compute wake-up* Neon dan berjalan di dalam **satu transaksi atomik SQL (`db.transaction`)**.
   - **Row-Level Lock `SELECT ... FOR UPDATE`**: Sebelum menulis perubahan, transaksi memastikan baris `user_master_configs` ada lalu menguncinya dengan `.for('update')` untuk memverifikasi `expectedRevision` secara atomik (HTTP `409 Conflict` jika basi) dan menaikkan `sync_revision`. Langkah ini mencegah *race condition* antar tab atau perangkat pada `POST /sync` maupun `POST/PATCH/DELETE /transactions`.
   - **Penulisan Selektif (`planSelectiveSyncDomains`)**: Hanya tabel dalam domain yang berubah (`dirtyDomains`) yang diperbarui melalui chunked UPSERT + hapus selektif (`notInArray`), bukan menimpa seluruh tabel pada setiap ketikan.
   - **Isolasi Multi-Tenant Ketat**: Seluruh penghapusan dibatasi `WHERE user_id = ${userId}` (atau subquery kepemilikan `debt_id` / `asset_id` milik `userId`), dan setiap ID baris di-scope ketat dengan prefix `${userId}_` (`ensureStrictUserScopedId`) serta dideduplikasi sebelum `INSERT`.

---

## 4. Cadangan Portabel & Impor Lokal
- **Backup & Restore Terenkripsi (`BackupDataModal` + `src/utils/cryptoBackup.ts`)**: Pengguna dapat mengekspor dan memulihkan cadangan lokal `.json` terenkripsi **PBKDF2 (100.000 iterasi SHA-256) + AES-GCM-256** kapan saja. Saat memulihkan berkas cadangan lama (sebelum v2.8), `App.tsx` otomatis menjalankan `migrateWorkspaceToCategorySingleReference()` agar seluruh transaksi & anggaran lama langsung terikat ke `categoryId` tanpa kehilangan data.
- **Impor Referensi Setup Sheet Lokal (`MasterSetupSheetReferencePanel`)**: Berjalan 100% offline dengan mengunggah berkas CSV atau menempel teks TSV untuk menambahkan referensi kategori secara aditif tanpa mengubah aturan yang sudah berjalan.

---

## 5. Matriks Penanganan Kegagalan Sinkronisasi

| Skenario Kegagalan | Perilaku Sistem Saat Ini | Dampak ke Data Pengguna | Langkah Pemulihan Otomatis / Manual |
| :--- | :--- | :--- | :--- |
| **Jaringan Terputus Saat Simpan (`POST /api/db/sync`)** | Client retry 3x dengan jeda eksponensial + `checkPostgresHealth()`. Signature `lastPgSyncSignatureRef` di-reset ke `''`. | State aktif di memori tetap utuh selama sesi berjalan; perubahan belum tertulis ke DB ditandai untuk dicoba ulang. | Setelah koneksi pulih, perubahan berikutnya (atau reload/simpan ulang) mengirim state terbaru ke PostgreSQL. |
| **Neon Compute Cold-Start / Koneksi Terputus Sementara** | Server `withDbRetry(3)` menunggu backoff lalu mengulang transaksi atomik. | Transaksi di-rollback penuh oleh PostgreSQL apabila gagal di tengah jalan (tidak ada kondisi terhapus separuh). | Retry otomatis mengeksekusi transaksi dari kondisi bersih. |
| **Perubahan Bersamaan di Dua Perangkat (`HTTP 409`)** | Server menolak `expectedRevision` yang basi dengan `SYNC_REVISION_CONFLICT`. | Mencegah tab/perangkat lama menimpa perubahan terbaru secara diam-diam. | Klien otomatis memuat ulang revisi terbaru dari PostgreSQL. |
| **Periode Terkunci (`HTTP 422 PERIOD_LOCK_VIOLATION`)** | Server menolak mutasi pada periode tutup buku yang sudah dikunci sebelum transaksi DB berjalan. | Menjaga immutabilitas tutup buku bulanan & arsip audit pribadi. | Pengguna membuka kembali periode (`owner`) atau mencatat entri pembalik / penyesuaian pada periode terbuka. |

---

## Rujukan Berkas Terkait
- Indeks Dokumentasi Utama: [`README.md`](./README.md)
- Referensi Arsitektur Sistem: [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- Referensi Siklus Hidup & Integritas: [`ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md`](./ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md)
- Spesifikasi Tabel & Endpoint API: [`API_AND_DATABASE.md`](./API_AND_DATABASE.md)
