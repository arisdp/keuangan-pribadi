# Protokol Sinkronisasi Data (Neon PostgreSQL Single Source of Truth)

Panduan teknis mendalam berbahasa Indonesia untuk tim pengembang **Nusantara Wealth** mengenai mekanisme sinkronisasi data antara state aplikasi di `src/App.tsx` dan **Neon PostgreSQL** (`Drizzle ORM` + Express API), termasuk hidrasi otoritatif, *debouncing*, deduplikasi *signature*, kontrol konkurensi optimistik (`syncRevision` HTTP `409`), validasi jurnal double-entry (`422`), dan pemulihan kegagalan.

---

## 1. Arsitektur Persistensi & Sinkronisasi

Aplikasi menempatkan **Neon PostgreSQL** sebagai **Sumber Tunggal (*Single Source of Truth*)** untuk seluruh data finansial dan konfigurasi master. Browser tidak menyimpan salinan data keuangan di `localStorage` (`secureStorage` hanya menyimpan metadata sesi `fin_current_user` dan preferensi non-finansial ringan):

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ LAYER 1: IN-MEMORY ORCHESTRATOR (src/App.tsx)                                │
│  State domain finansial, Master COA/Kategori/KPR, Audit 7-Pilar, &           │
│  Jurnal Double-Entry (buildJournalLedger)                                    │
└──────────────────────────────────┬───────────────────────────────────────────┘
                                   │ 450ms Debounce + Signature Deduplication
                                   │ + expectedRevision (Optimistic Locking)
                                   ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ LAYER 2: NEON POSTGRESQL (23 TABEL USER-SCOPED)                              │
│  GET / POST /api/db/sync (Cookie HttpOnly: nw_session HMAC-SHA256)           │
│  Validasi Double-Entry (422) + Period Lock (422) + syncRevision (409)        │
│  Retry 3x Exp (Client) + withDbRetry 3x + db.transaction Atomik (Server)     │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Alur Siklus Hidup Hidrasi & Simpan Otomatis

```text
[Pengguna Login via POST /api/db/auth/login atau /register]
       │
       ├──► Server menerbitkan cookie sesi HttpOnly (`nw_session` HMAC-SHA256)
       │
       └──► Hidrasi Penuh PostgreSQL: syncFromPostgres()
                ├── GET /api/db/sync (identitas userId diambil eksklusif dari cookie sesi)
                ├── Server mengambil seluruh 23 tabel terfilter `user_id` + `syncRevision`
                ├── Berhasil? -> applySyncPackage(pgData) + simpan `syncRevisionRef`
                │                setIsPgHydrated(true)
                └── 401 Unauthorized? -> reset sesi & kembali ke LoginScreen

[Mutasi State Domain di Aplikasi (setelah isPgHydrated === true)]
       │
       └──► Debounce 450ms:
              1. Hitung signature `${activeUserId}:${JSON(payload)}`
              2. Jika === lastPgSyncSignatureRef -> lewati (deduplikasi)
              3. Kirim POST /api/db/sync disertai `expectedRevision`
              4. Sukses -> perbarui `syncRevisionRef` dari respons server
              5. HTTP 409 Conflict -> muat ulang revisi terbaru dari PostgreSQL
              6. Gagal jaringan -> reset `lastPgSyncSignatureRef = ''` agar percobaan berikutnya tetap berjalan
```

---

## 3. Protokol Sinkronisasi Neon PostgreSQL (`src/apiClient.ts` & `src/server/api.ts`)

### A. Protokol Sisi Klien (`syncToPostgres` & `syncFromPostgres`)
1. **Autentikasi Cookie `HttpOnly`**: Seluruh permintaan `/api/db/*` mengirim kredensial cookie `nw_session` yang diverifikasi server (`extractSessionFromRequest`).
2. **Exponential Backoff & Klasifikasi Error SQLSTATE (`maxRetries = 3`)**:
   - Jeda tunggu antar percobaan untuk gangguan jaringan/timeout: `Math.pow(2, attempt - 1) * 1000` (`1.000ms`, `2.000ms`, `4.000ms`).
   - **Fail-Fast (Tanpa Retry)**: Status `401` (sesi kedaluwarsa), `409` (`SYNC_REVISION_CONFLICT`), `422` (`JOURNAL_VALIDATION_FAILED` / `PERIOD_LOCK_VIOLATION`), atau error skema SQL (`42703`, `42P01`, `23502`, `23505`, `22P02`, `42000`) langsung dihentikan tanpa pengulangan sia-sia.
   - **Connection / Compute Cold-Start Error (`08000`–`08006`, `57P01`–`57P03`, HTTP `>= 500`, atau `FETCH_NET_ERR`)**: Memanggil `checkPostgresHealth()` lalu mengulang hingga 3 kali.

### B. Protokol Sisi Server (`GET /api/db/sync` & `POST /api/db/sync`)
1. **Pembacaan (`GET /api/db/sync`)**:
   - Memverifikasi sesi `nw_session`, lalu mengambil seluruh 23 tabel yang terfilter ketat `eq(table.userId, session.userId)` (beserta `investment_price_history`, `debt_payments`, `journal_entries`, `journal_lines`, dan `user_master_configs`).
   - Tipe numerik `NUMERIC/DECIMAL` PostgreSQL dikonversi kembali menjadi tipe `number` JavaScript melalui helper `mapToNum()` khusus untuk kolom finansial agar kolom tanggal string tetap utuh.
2. **Penulisan Atomik (`POST /api/db/sync`)**:
   - Memvalidasi keseimbangan jurnal double-entry (`validateBalancedJournalPayload`, HTTP `422`) dan immutabilitas periode tutup buku terkunci (`validateLockedPeriodIntegrity`, HTTP `422 PERIOD_LOCK_VIOLATION`).
   - Memeriksa `expectedRevision` terhadap `user_master_configs.sync_revision` (`HTTP 409 Conflict` jika basi).
   - Dibungkus `withDbRetry(..., 3)` untuk menangani *compute wake-up* Neon (`57P01/02/03`, `08000/01/03/06`) dan berjalan di dalam **satu transaksi atomik SQL (`db.transaction`)**.
   - **Isolasi Multi-Tenant Ketat**: Seluruh penghapusan dibatasi `WHERE user_id = ${userId}` (atau subquery kepemilikan `debt_id` / `asset_id` milik `userId`), dan setiap ID baris di-scope ketat dengan prefix `${userId}_` (`ensureStrictUserScopedId`) serta dideduplikasi sebelum `INSERT`.

---

## 4. Cadangan Portabel & Impor Lokal
- **Backup & Restore Terenkripsi (`BackupDataModal` + `src/utils/cryptoBackup.ts`)**: Pengguna dapat mengekspor dan memulihkan cadangan lokal `.json` terenkripsi **PBKDF2 (100.000 iterasi SHA-256) + AES-GCM-256** kapan saja.
- **Impor Referensi Setup Sheet Lokal (`MasterSetupSheetReferencePanel`)**: Berjalan 100% offline dengan mengunggah berkas CSV atau menempel teks TSV untuk menambahkan referensi kategori & COA secara aditif tanpa mengubah aturan yang sudah berjalan.

---

## 5. Matriks Penanganan Kegagalan Sinkronisasi

| Skenario Kegagalan | Perilaku Sistem Saat Ini | Dampak ke Data Pengguna | Langkah Pemulihan Otomatis / Manual |
| :--- | :--- | :--- | :--- |
| **Jaringan Terputus Saat Simpan (`POST /api/db/sync`)** | Client retry 3x dengan jeda eksponensial + `checkPostgresHealth()`. Signature `lastPgSyncSignatureRef` di-reset ke `''`. | State aktif di memori tetap utuh selama sesi berjalan; perubahan belum tertulis ke DB ditandai untuk dicoba ulang. | Setelah koneksi pulih, perubahan berikutnya (atau reload/simpan ulang) mengirim state terbaru ke PostgreSQL. |
| **Neon Compute Cold-Start / Koneksi Terputus Sementara** | Server `withDbRetry(3)` menunggu backoff lalu mengulang transaksi atomik. | Transaksi di-rollback penuh oleh PostgreSQL apabila gagal di tengah jalan (tidak ada kondisi terhapus separuh). | Retry otomatis mengeksekusi transaksi dari kondisi bersih. |
| **Perubahan Bersamaan di Dua Perangkat (`HTTP 409`)** | Server menolak `expectedRevision` yang basi dengan `SYNC_REVISION_CONFLICT`. | Mencegah tab/perangkat lama menimpa perubahan terbaru secara diam-diam. | Klien otomatis memuat ulang revisi terbaru dari PostgreSQL. |
| **Jurnal Tak Seimbang / Periode Terkunci (`HTTP 422`)** | Server menolak penyimpanan sebelum transaksi DB berjalan. | Menjaga integritas pembukuan double-entry & immutabilitas tutup buku. | Pengguna memperbaiki entri atau menggunakan jurnal pembalik sesuai prosedur audit. |

---

## Rujukan Berkas Terkait
- Indeks Dokumentasi Utama: [`README.md`](./README.md)
- Referensi Arsitektur Sistem: [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- Referensi Siklus Hidup & Integritas: [`ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md`](./ACCOUNTING_ENGINE_LIFECYCLE_AND_INTEGRITY.md)
- Spesifikasi Tabel & Endpoint API: [`API_AND_DATABASE.md`](./API_AND_DATABASE.md)
