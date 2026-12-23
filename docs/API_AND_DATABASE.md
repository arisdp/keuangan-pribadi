# Spesifikasi Backend API, Gemini AI, & Database PostgreSQL

Dokumen ini merinci lapisan server modular (`server.ts`, `src/server/api.ts`, `authRoutes.ts`, `syncRoutes.ts`, `transactionRoutes.ts`, `receiptRoutes.ts`, `requestSchemas.ts`, `rbacMiddleware.ts`, `syncDomainPlanner.ts`, `httpCompression.ts`, `schemaMigration.ts`, `versionedMigrations.ts`, `security.ts`, `fieldEncryption.ts`, `fxRoutes.ts`, dan `src/server/ai/*`), lapisan klien HTTP modular (`src/api/httpCore.ts`, `authApi.ts`, `syncApi.ts`, `transactionsApi.ts`, `receiptsApi.ts`, `aiDebtApi.ts`, `diagnosticsApi.ts`, diekspor ulang oleh `src/apiClient.ts`), skema Drizzle ORM (21 tabel di `src/db/schema.ts`: 19 tabel operasional aktif + 2 tabel jurnal warisan pasif, ditambah `schema_migrations` berversi `001` sampai `005`), isolasi data per pengguna berbasis cookie `HttpOnly` dan RBAC (`owner`/`finance`/`auditor`), endpoint REST `/api/db/*`, dan 23 endpoint Gemini AI di `/api/*`.

> Untuk detail kontrol keamanan aktif serta evolusi audit & roadmap, lihat **[SECURITY.md](./SECURITY.md)** dan **[AUDIT_AND_ROADMAP.md](./AUDIT_AND_ROADMAP.md)**.

---

## 1. Konfigurasi Database & Migrasi (`src/db/`)

### 1.1 Resolusi Koneksi & SSL (`src/db/index.ts`)
- Fungsi `resolveDatabaseUrl()` membaca string koneksi tunggal dari variabel environment `DATABASE_URL`.
- Fungsi `buildPostgresPoolConfig()` mendeteksi `DATABASE_SSL_MODE` (`disable`, `allow`, `prefer`, `require`, `verify-ca`, `verify-full`), opsi `DATABASE_SSL_STRICT`, serta sertifikat CA opsional (`DATABASE_SSL_CA` / `PGSSLROOTCERT`). Metadata publik (`publicDbConnectionMetadata`) menyembunyikan hostname, port, nama database, dan kredensial.
- Pool `pg.Pool` (`max: 10`, `idleTimeoutMillis: 20000`, `connectionTimeoutMillis: 15000`, `keepAlive: true`) diekspor bersama instance Drizzle ORM (`db`).
- Fungsi **`ensureTablesExist()`** (`src/server/schemaMigration.ts`) dan **`runVersionedMigrations()`** (`src/server/versionedMigrations.ts`) dijalankan saat startup `server.ts` untuk memastikan seluruh tabel tersedia (`CREATE TABLE IF NOT EXISTS`), menerapkan migrasi SQL berversi **`001` sampai `005`** (termasuk **`004` `category_single_reference_columns`** dan **`005` `cloud_snapshots_and_quick_add_presets`** yang menambahkan `user_master_configs.net_worth_snapshots` & `user_master_configs.quick_add_presets`), menambahkan kolom migrasi dengan `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, dan menjalankan **`fixFkConstraints()`** yang **100% non-destruktif**.

### 1.2 Skema 21 Tabel PostgreSQL (`src/db/schema.ts`) + `schema_migrations`

| # | Nama Tabel SQL | Kolom Kunci & Relasi Utama |
| :--- | :--- | :--- |
| 1 | `users` | `id` (PK), `username` (unique), `password` (`'***'` untuk akun ter-hash), `password_hash` (`scrypt$salt$hash`), `email` (unique), `full_name`, `is_premium`, `token_version`, `created_at` |
| 2 | `accounts` | `id` (PK), `user_id` (FK → `users.id`), `name`, `type`, `starting_balance`, `current_balance`, `account_number`, `credit_limit`, `used_limit`, `initial_debt`, `opening_date`, `opening_balance_entry_id`, `due_day`, `interest_rate`, `min_payment`, `coa_code` *(pasif warisan)* |
| 3 | `transactions` | `id` (PK), `user_id` (FK), `date`, `account_id` (FK → `accounts.id`), `type`, `receipt_type` (`operating_income` \| `receivable_collection` \| `customer_advance` \| `loan_proceeds` \| `capital_injection`), **`category_id`** *(FK logis ke `Master Kategori`, terindeks `idx_tx_user_category_id`)*, `category` *(snapshot nama tampilan)*, **`financial_impact`** (`'income'` \| `'expense'` \| `'neutral'` untuk `subledger_posting`/`reversal` tanpa COA), `description`, `amount`, relasi `linked_debt_*`, `linked_investment_*` + `investment_cost_basis*` + `investment_fee_or_tax` + `investment_tax_treatment`, `linked_fixed_asset_*`, `linked_emergency_tx_id`, `linked_account_id`, `linked_reimbursement_source_tx_id`, `is_adjustment`, `adjustment_type`, `reversal_of_tx_id`, `reconciliation_evidence_*`, `linked_kpr_breakdown` (jsonb: `principalPart`, `interestPart`, `principalCategoryId`, `interestCategoryId`), `debt_disbursement_mode`, `coa_debit_code` / `coa_credit_code` / `debt_disbursement_coa_code` *(kolom pasif warisan)* |
| 4 | `journal_entries` *(Pasif Warisan)* | `id` (PK), `user_id` (FK → `users.id`), `transaction_id`, `date`, `description`, `source_type`, `evidence_reference`, `evidence_confirmed_at`, `reconciliation_actual_balance`. Tidak lagi ditulis oleh klien aktif; dipertahankan pasif demi kompatibilitas mundur dan rollback aman |
| 5 | `journal_lines` *(Pasif Warisan)* | `id` (PK), `user_id` (FK → `users.id`), `journal_entry_id` (FK → `journal_entries.id` cascade), `line_number`, `coa_code`, `debit`, `credit`. Dipertahankan pasif bersama `journal_entries` |
| 6 | `recurring_transactions` | `id` (PK), `user_id`, `title`, `type`, **`category_id`**, `category`, `amount`, `account_id` (FK → `accounts.id`), `frequency`, `day_of_month`, `is_active`, `description`, `last_processed_date` |
| 7 | `investments` | `id` (PK), `user_id`, `name`, `category`, `balance`, `date_added`, `initial_capital`, `quantity`, `unit_price`, `units`, `unit_name`, `purchase_unit_price` (Avg Price dari Harga Beli), `current_unit_price` (Harga Pasar / Buyback Emas), `market_buy_price` (Harga Beli Pasar Emas, Dual-Pricing), `dividends_or_interest` |
| 8 | `investment_price_history` | `id` (PK), `asset_id` (FK → `investments.id` cascade), `asset_name`, `date`, `unit_price` (Harga Pasar / Buyback), `buy_unit_price` (Harga Beli Emas), `previous_unit_price`, `change_percentage`, `note` |
| 9 | `budgets` | `id` (PK), `user_id`, **`category_id`** *(terindeks `idx_budgets_user_category_id`)*, `category`, `type` (`expense` \| `saving` \| `investment`), `limit_amount` |
| 10 | `debts` | `id` (PK), `user_id`, `name`, `balance`, `interest_rate`, `min_payment`, `purpose`, `category`, `due_day`, `due_date`, `start_date`, kolom KPR (`kpr_scheme`, `kpr_preset_id`, `property_price`, `down_payment`, `tenor_months`, `fixed_rate`, `fixed_years`, `floating_rate`, `kpr_fees_summary`, `kpr_coa_snapshot` *(pasif)*) |
| 11 | `fixed_assets` | `id` (PK), `user_id`, `name`, `category`, `purchase_price`, `acquisition_date`, `annual_rate_pct`, `rate_effective_date`, `funding_mode`, `linked_account_id`, `linked_transaction_id`, `linked_debt_id`, `is_kpr_linked`, `kpr_paid_principal_lock`, `kpr_is_paid_off`, `manual_adjustments` (jsonb), `notes` |
| 12 | `debt_payments` | `id` (PK), `debt_id` (FK → `debts.id` cascade), `date`, `amount_paid` |
| 13 | `emergency_fund_configs` | `user_id` (PK & FK → `users.id`), `job_stability`, `dependents`, `monthly_expense` |
| 14 | `emergency_fund_transactions` | `id` (PK), `user_id`, `date`, `type`, `amount`, `location`, `description` |
| 15 | `savings_goals` | `id` (PK), `user_id`, `title`, `target_amount`, `current_amount`, `target_date`, **`category_id`**, `category`, `notes` |
| 16 | `user_master_configs` | `user_id` (PK & FK → `users.id`), `sync_revision` (integer, kontrol konkurensi optimistik HTTP `409`), `workspace_role`, **`category_migration_version`** (integer, melacak migrasi idempoten Master Kategori Single Reference v1), **`master_categories`** (`jsonb`: pohon kategori dengan `id`, `systemRole`, `aliases`, `isArchived`), **`net_worth_snapshots`** (`jsonb`, riwayat snapshot kekayaan bersih lintas perangkat), **`quick_add_presets`** (`jsonb`, template Catat Cepat kustom lintas perangkat), `kpr_presets`, `master_change_logs`, `investment_goals`, `reference_catalog`, serta `coa_list` & `kpr_coa_mapping` *(pasif warisan untuk kompatibilitas mundur)*, `updated_at` |
| 17 | `monthly_closing_statements` | `id` (PK), `user_id` (FK → `users.id`), `closing_number` (`CL-YYYY-MM`), `period_key`, `period_start`, `period_end`, gerbang rekonsiliasi dompet & laporan, snapshot angka (`revenue`, `gross_profit`, `net_profit_loss`, `depreciation_recorded`, `receivables_outstanding`, `payables_outstanding`, `working_capital`, `cash_flow_position`), `financial_position`, `open_adjustments`, `status`, `is_period_locked`, `reopened_reason` |
| 18 | `source_document_filings` | `id` (PK), `user_id` (FK → `users.id`), `document_reference` (`DOC-YYYY-XXXX`), `document_type`, `document_number`, `document_date`, `party_name`, `party_tax_id`, `amount`, `currency`, `tax_amount`, `tds_amount`, `source_department`, `index_key` (`YYYY/MM/PARTY`), `storage_location`, `retention_period`, `linked_voucher`, `linked_transaction_id`, `document_availability`, `verification_status`, `verified_by`, `verified_date` |
| 19 | `audit_preparation_items` | `id` (PK), `user_id` (FK → `users.id`), `audit_item`, `section`, `document_required`, `reference_location`, `period_covered`, `requested_date`, `received_date`, `days_pending`, `prepared_by`, `reviewed_by`, `query_raised`, `query_detail`, `auditor_note`, `adjustment_required`, `adjustment_reference`, `adjusted`, `status`, `notes` |
| 20 | `receipt_attachments` | `id` (PK, format `rcpt_...`), `user_id` (FK → `users.id` cascade), `transaction_id`, `file_name`, `mime_type` (`image/jpeg` \| `image/png` \| `image/webp`), `size_bytes` (maks 2 MB), `data_base64`, `created_at` (penyimpanan lampiran struk digital terpisah / *out-of-band*) |
| 21 | `rate_limit_buckets` | `bucket_key` (PK), `count`, `window_start`, `expires_at` (penyimpanan jendela rate-limiter persisten PostgreSQL) |

> **Catatan Migrasi SQL Berversi (`src/server/versionedMigrations.ts`)**:
> - `001`: Fondasi `sync_revision`, `workspace_role`, dan indeks inti.
> - `002`: Kolom lampiran struk & `receipt_attachments`.
> - `003`: Kolom `token_version` & `rate_limit_buckets`.
> - `004` (`category_single_reference_columns`): Menambahkan `category_id` pada `transactions`, `budgets`, `recurring_transactions`, `savings_goals`; `financial_impact` pada `transactions`; `category_migration_version` pada `user_master_configs`; serta indeks `idx_tx_user_category_id` dan `idx_budgets_user_category_id` secara non-destruktif (`ADD COLUMN IF NOT EXISTS`).
> - `005` (`cloud_snapshots_and_quick_add_presets`): Menambahkan kolom `net_worth_snapshots jsonb` dan `quick_add_presets jsonb` pada `user_master_configs` secara non-destruktif agar snapshot kekayaan bersih dan preset Catat Cepat tersinkron di seluruh perangkat.
> - **Kompatibilitas Mundur Pasif**: Tabel/kolom COA & jurnal warisan (`journal_entries`, `journal_lines`, `coa_list`, `kpr_coa_mapping`, `coa_debit_code`, `coa_credit_code`, plus 4 tabel korporat lama) dipertahankan secara pasif agar tidak ada `DROP TABLE`/`DROP COLUMN` destruktif pada database produksi yang sudah memiliki data.
>
> **Drizzle Kit (`src/db/drizzle.config.ts`)**: Mengarahkan `schema` ke `./src/db/schema.ts` dengan dialect `postgresql`.

---

## 2. Router Database Modular & Kontrol Akses (`src/server/`)

Router Express `apiRouter` (`src/server/api.ts`) dipasang pada prefix **`/api/db`** di `server.ts` dan mengagregasi 4 sub-router domain:
- **`src/server/authRoutes.ts`**: Kesehatan DB, autentikasi (`/auth/*`), diagnostik terisolasi, & penghapusan akun UU PDP (`DELETE /api/db/me`).
- **`src/server/syncRoutes.ts`** (`369` baris): Router HTTP tipis untuk `GET /api/db/sync-revision`, `GET /api/db/sync`, dan `POST /api/db/sync` dengan validasi Zod, RBAC, penguncian baris `SELECT ... FOR UPDATE`, serta delegasi ke modul khusus: `syncPayloadUtils.ts` (normalisasi & *windowing*), `syncReadHydration.ts` (pembacaan 17 tabel & dekripsi), `syncCoreLedgerWriters.ts` (rekening, transaksi, anggaran, utang, investasi, aset tetap), `syncMasterAndAuditWriters.ts` (transaksi rutin, target tabungan, dana darurat, tutup buku, arsip dokumen, audit, & `user_master_configs`), serta `syncLegacyJournalWriter.ts` (isolasi pasif kompatibilitas jurnal lama).
- **`src/server/transactionRoutes.ts`**: Paginasi server-side `GET /api/db/transactions` & CRUD per-resource `POST` / `PATCH` / `DELETE /api/db/transactions` dengan pembaruan saldo akun, validasi Period Lock `422`, dan penguncian revisi `FOR UPDATE`.
- **`src/server/receiptRoutes.ts`**: Penyimpanan lampiran struk lintas perangkat (`POST /receipts`, `GET /receipts/:key`, `DELETE /receipts/:key`) dengan validasi *magic bytes* biner (`JPEG`/`PNG`/`WebP`, maks 2 MB) dan kepemilikan ketat `user_id`.

### 2.1 Utilitas Keamanan & Ketahanan (`src/server/security.ts`, `rbacMiddleware.ts`, `fieldEncryption.ts`)
- **Password Hashing Asinkron (S7)**: `hashPasswordAsync` / `verifyPasswordAsync` memakai `crypto.scrypt` non-blocking (`util.promisify`) dengan salt acak 16-byte (`format: scrypt$<salt>$<hash>`) dan `crypto.timingSafeEqual`, termasuk migrasi otomatis ke format `scrypt$` saat akun legacy berhasil login.
- **Sesi Cookie `HttpOnly` Tertandatangani & Proteksi CSRF (S1)**: Login dan registrasi PostgreSQL menerbitkan cookie **`nw_session`** bertanda tangan **HMAC-SHA256** (`HttpOnly; SameSite=Lax; Path=/; Secure` di produksi) menggunakan `SESSION_SECRET`. Seluruh request mutasi divalidasi oleh `isCsrfRequestValid`, dan seluruh endpoint `/api/db/*` privat serta endpoint AI `/api/*` menurunkan `userId` eksklusif dari `extractSessionFromRequest(req)`.
- **RBAC Server-Side (`rbacMiddleware.ts`)**: Menegakkan peran `owner`, `finance`, dan `auditor` langsung di server berdasarkan `user_master_configs.workspace_role` (peran `auditor` ditolak `HTTP 403 FORBIDDEN_ROLE` pada seluruh mutasi tulis; hanya `owner` yang diizinkan membuka kembali periode terkunci atau menghapus akun).
- **Isolasi Multi-Tenant Ketat (S2)**: Seluruh penghapusan dibatasi ketat `WHERE user_id = ${userId}` (dan subquery kepemilikan `debt_id`/`asset_id`). `ensureStrictUserScopedId` mewajibkan prefix persis `${userId}_` untuk mencegah *prefix aliasing* (`user-1` vs `user-10`).
- **Validasi Jurnal Opsional untuk Kompatibilitas Klien Lama (A2)**: Jika payload `POST /api/db/sync` menyertakan `journalEntries`/`journalLines` secara eksplisit (`hasJournalPayload`), `validateBalancedJournalPayload` memvalidasi keseimbangannya (`HTTP 422`). Klien modern berbasis Master Kategori tidak lagi mengirim payload jurnal COA sehingga baris historis tetap terjaga tanpa penulisan ulang.
- **Validasi Skema Payload Zod (`src/server/requestSchemas.ts`)**: Seluruh body autentikasi (`authRoutes.ts`), query & body CRUD transaksi (`transactionRoutes.ts`), serta payload `POST /api/db/sync` (`syncRoutes.ts`, termasuk validasi rekursif kedalaman pohon `masterCategories <= 8` dan batas `<= 1.000` node, angka valid pada `netWorthSnapshots` & `fxRates`, serta batas ukuran koleksi `quickAddPresets` dan `categorizationRules`) divalidasi ketat dengan Zod sebelum menyentuh database, mengembalikan `HTTP 400` dengan `code: 'VALIDATION_ERROR'` dan daftar `issues`.
- **Kontrol Konkurensi Atomik `SELECT ... FOR UPDATE` & Probe Revisi Ringan (S6)**: Kolom `user_master_configs.sync_revision` dikunci pada level baris PostgreSQL (`SELECT ... FOR UPDATE`) di dalam `db.transaction` baik pada `POST /api/db/sync` maupun `POST/PATCH/DELETE /api/db/transactions`. Endpoint ringan `GET /api/db/sync-revision` memungkinkan klien mendeteksi perubahan dari perangkat lain saat kembali ke tab sebelum konflik terjadi; bila tetap ada selisih revisi saat menulis, server membalas **HTTP `409 Conflict` (`SYNC_REVISION_CONFLICT`)**.
- **Rate Limiter Sliding-Window (S4/S7)**: Pembatasan laju terpasang pada `/api/db/auth/*` (12 req / 15 menit per IP) dan seluruh 23 endpoint AI `/api/*` (60 req / 15 menit per sesi/IP).
- **Redaksi Error & Log (`src/utils/dbLogger.ts`)**: `formatSafeServerError` dan `sanitizeSensitiveText` menyamarkan token, API key, URL database, dan pesan error SQL mentah sebelum dicatat atau dikembalikan ke klien.
- **Retry Koneksi (`withDbRetry`)**: Menjalankan operasi query/transaksi hingga 3 percobaan ulang dengan jeda backoff apabila Neon PostgreSQL mengalami *timeout* atau *cold start*.

### 2.2 Daftar Endpoint `/api/db/*`

**A. Kesehatan & Autentikasi:**

| Method & Path | Fungsi |
| :--- | :--- |
| `GET /api/db/health` | Memeriksa koneksi pool Neon PostgreSQL, kesiapan tabel `users`, dan latensi (metadata host/kredensial teredaksi). |
| `POST /api/db/auth/register` | Mendaftarkan pengguna baru dengan ID `user-${crypto.randomUUID()}` (password minimal 6 karakter, hash asinkron `scrypt$`, rate-limited) dan menerbitkan cookie `nw_session`. |
| `POST /api/db/auth/login` | Autentikasi `username`/`email` + `password` via `verifyPasswordAsync` (`timingSafeEqual`, rate-limited) + upgrade hash otomatis + penerbitan cookie `nw_session`. |
| `GET /api/db/auth/me` | Mengembalikan identitas sesi aktif dari cookie `nw_session` terverifikasi (`401` bila sesi tidak valid/kedaluwarsa). |
| `POST /api/db/auth/logout` | Menghapus cookie sesi `nw_session` (`Max-Age=0`). |
| `POST /api/db/auth/revoke-all-sessions` | Menaikkan `users.token_version` untuk mencabut seluruh sesi perangkat lain secara instan (`keepCurrentSession: true` menerbitkan cookie/token baru untuk perangkat aktif, `false` mengeluarkan semua perangkat). |
| `POST /api/db/auth/change-password` | Mengganti kata sandi pengguna terautentikasi (memverifikasi `currentPassword` dan menyimpan hash `scrypt$` baru). |
| `POST /api/db/auth/forgot-password` | Memproses permintaan pemulihan kata sandi secara seragam tanpa membocorkan token/resetLink pada respons JSON maupun log (rate-limited). |

**B. Diagnostik, Paginasi & Sinkronisasi (memerlukan cookie sesi `nw_session` terverifikasi):**

| Method & Path | Fungsi & Proteksi |
| :--- | :--- |
| `GET /api/db/transactions` | Endpoint paginasi & filter transaksi sisi server (`page`, `limit` maks 200, `type`, `category`, **`categoryId`**, `accountId`, `dateFrom`, `dateTo`, `search`) dengan dekripsi `decryptTableRow` & isolasi tenant ketat `userId`. |
| `POST / PATCH / DELETE /api/db/transactions` | CRUD transaksi per-resource (RBAC `write_transaction`, validasi Period Lock `422`, persistensi `categoryId`, `financialImpact`, `receiptType`, `receiptStorageKey`, `receiptStorageProvider`, pembaruan saldo akun termasuk perpindahan `accountId` & delta akun kredit yang benar, tanpa menulis baris jurnal COA, enkripsi baris, & `FOR UPDATE` increment `sync_revision`). |
| `POST / GET / DELETE /api/db/receipts` | Unggah, unduh on-demand, & hapus lampiran struk digital lintas perangkat pada tabel `receipt_attachments` (RBAC `write_transaction` untuk tulis/hapus, validasi *magic bytes* `JPEG`/`PNG`/`WebP` maks 2 MB, & filter ketat `user_id`). |
| `GET /api/db/logs` | Mengembalikan log operasional DB teredaksi khusus milik `session.userId` (`?limit=`, maks 20, aturan S9). Memerlukan sesi valid. |
| `DELETE /api/db/me` | Menghapus permanen akun terautentikasi (RBAC `delete_account` / `owner`) beserta seluruh tabel data pengguna terkait (cascade) setelah verifikasi password & konfirmasi `HAPUS AKUN`, lalu menghapus cookie `nw_session` (hak hapus UU PDP, aturan S10). |
| `GET /api/db/schema` | Inspeksi kolom tabel pada `information_schema.columns` terbatas pada whitelist tabel resmi (`ALLOWED_SCHEMA_TABLES`). Memerlukan sesi valid. |
| `GET /api/db/inspect-users` | Menginspeksi ringkasan **1 baris milik pengguna terautentikasi** (`WHERE id = $1`) dengan kolom password teredaksi. Memerlukan sesi valid. |
| `POST /api/db/fix-users-schema` | Dinonaktifkan secara default (`403 SCHEMA_MIGRATION_DISABLED`) kecuali `ALLOW_SCHEMA_MIGRATION_ENDPOINT=true` & RBAC `owner`. |
| `POST /api/db/rebuild-schema` | **Dinonaktifkan secara default (`403 SCHEMA_MIGRATION_DISABLED`)** kecuali environment `ALLOW_SCHEMA_MIGRATION_ENDPOINT=true` & `ALLOW_DESTRUCTIVE_DB_REBUILD=true` diaktifkan. |
| `GET /api/db/sync-revision` | Endpoint ringan pembacaan tunggal `user_master_configs.sync_revision` (`Cache-Control: no-store`) untuk pengecekan pembaruan lintas perangkat saat jendela/tab kembali aktif. |
| `GET /api/db/sync` | Mengambil seluruh entitas keuangan personal milik `session.userId` (termasuk `syncRevision`, `workspaceRole`, `syncMeta: { totalTransactionCount, loadedTransactionCount, truncated }`, `accounts`, `transactions` dengan `categoryId` & `financialImpact`, `budgets`, `debts`, `investments`, `fixedAssets`, `recurringTransactions`, `savingsGoals`, `emergencyFundConfig`, `emergencyFundTransactions`, `monthlyClosings`, `sourceDocuments`, `auditPreparationItems`, serta `user_master_configs` termasuk `categoryMigrationVersion`) dalam satu respons JSON (mendukung `?loadAll=true` bila pengguna menekan **Muat Semua Riwayat** saat `truncated === true`). Tanpa auto-provisioning user. |
| `POST /api/db/sync` | Memvalidasi RBAC, immutabilitas periode tutup buku terkunci (`422 PERIOD_LOCK_VIOLATION`), dan validasi jurnal opsional bila `hasJournalPayload` aktif (`422`), mengunci baris `user_master_configs` dengan `SELECT ... FOR UPDATE` (`409` jika `expectedRevision` basi), lalu menyimpan seluruh domain yang berubah (`dirtyDomains`) memakai **chunked batch diff-based UPSERT (`onConflictDoUpdate`) + penghapusan selektif hanya ID yang benar-benar dihapus (`notInArray`)** (tanpa pola *wipe-and-replace* maupun loop N+1) di dalam `db.transaction` dengan `withDbRetry` secara atomik dan ketat per tenant. |

---

## 3. Endpoint Utama Server & 23 Endpoint Gemini AI (`server.ts` & `src/server/ai/*`)

### 3.1 Utilitas & Hardening HTTP (`server.ts`, `src/server/requestContext.ts`, `src/server/httpCompression.ts`, & `src/server/ai/shared.ts`)
- Middleware global memasang `app.disable("x-powered-by")`, middleware korelasi `X-Request-Id` (`createRequestIdMiddleware()` di `src/server/requestContext.ts`, tercatat di `dbLogger` dan `httpCore.ts`), header `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Strict-Transport-Security` (di produksi), CSP produksi ketat (`script-src 'self'` tanpa `'unsafe-inline'`, `frame-ancestors 'none'`), kompresi respons Brotli/Gzip tanpa dependensi eksternal (`createHttpCompressionMiddleware` untuk respons JSON/JS/CSS/HTML/SVG `>= 1024 byte`), header `Cache-Control: public, max-age=31536000, immutable` untuk bundel Vite `/assets/*` (dengan `no-cache` untuk `index.html` dan `sw.js`), port dinamis `process.env.PORT || 3000`, dan batas payload `express.json({ limit: "5mb" })`.
- Middleware `/api` mewajibkan cookie sesi `nw_session` terverifikasi dan menerapkan *sliding-window rate limiter* (60 permintaan / 15 menit per sesi/IP) untuk seluruh endpoint AI (mengecualikan `/api/health`, `/api/fx/*`, dan `/api/db/*`).
- Seluruh 23 endpoint AI dibagi ke 3 router domain (`src/server/ai/coreAnalyticsRoutes.ts`, `reportingAndAnomalyRoutes.ts`, `planningAndDebtRoutes.ts`) yang digabung oleh `src/server/aiRoutes.ts`, berbagi helper retry & error handler di `src/server/ai/shared.ts`.
- Pada `/api/parse-natural-transaction`, fallback rules-based jujur (`isFallback: true`, `needsManualAmount: true` bila nominal tidak terdeteksi, tidak mengisi `50000` fiktif).

| Method & Path | Fungsi |
| :--- | :--- |
| `GET /api/health` | Status kesehatan server Express (`{ status: "ok" }`). |

### 3.2 10 Endpoint AI Berbasis `gemini-2.5-flash` (dengan Fallback Rules-Based)
Jika `GEMINI_API_KEY` kosong atau panggilan API gagal, endpoint berikut mengembalikan objek fallback bertanda `isFallback: true`:

| # | Endpoint (`POST`) | Fungsi Utama |
| :-: | :--- | :--- |
| 1 | `/api/analyze` | Analisis kesehatan keuangan menyeluruh (`AIAnalysisResult`), saran anggaran, utang, dana darurat, dan investasi. |
| 2 | `/api/detect-anomalies` | Deteksi lonjakan pengeluaran (*spend spikes*) dan transaksi mencurigakan. |
| 3 | `/api/compare-monthly-expenses` | Perbandingan pengeluaran bulan berjalan vs. bulan lalu per kategori (`AIMonthlyComparisonResult`). |
| 4 | `/api/analyze-3month-trend` | Analisis tren pengeluaran 3 bulan terakhir dan rekomendasi efisiensi. |
| 5 | `/api/suggest-category` | Saran kategori otomatis dari deskripsi & nominal transaksi baru. |
| 6 | `/api/analyze-diversification` | Evaluasi diversifikasi portofolio investasi sesuai profil risiko (`AIDiversificationResult`). |
| 7 | `/api/weekly-insights` | Ringkasan dan peluang penghematan pengeluaran 7 hari terakhir. |
| 8 | `/api/parse-natural-transaction` | Ekstraksi transaksi terstruktur dari kalimat natural Bahasa Indonesia. |
| 9 | `/api/suggest-category-cleanup` | Rekomendasi perbaikan kategori transaksi yang tidak rapi/yatim. |
| 10 | `/api/analyze-category-consolidation` | Pemindaian & rekomendasi penggabungan kategori master terfragmentasi (`AICategoryConsolidationResult`). |

### 3.3 13 Endpoint AI Analitik Terstruktur (`reportingAndAnomalyRoutes.ts` & `planningAndDebtRoutes.ts`)
Endpoint analitik terstruktur menggunakan `gemini-4-hydrogen` dengan validasi skema respons ketat (mengembalikan HTTP `503` jika `GEMINI_API_KEY` tidak tersedia atau `502` jika respons AI kosong, kecuali endpoint yang memiliki fallback):

| # | Endpoint (`POST`) | Router Domain | Fungsi Utama |
| :-: | :--- | :--- | :--- |
| 11 | `/api/income-statement-summary` | `reportingAndAnomalyRoutes` | Ringkasan eksekutif naratif Laba-Rugi & efisiensi beban bulanan. |
| 12 | `/api/savings-projection` | `reportingAndAnomalyRoutes` | Proyeksi pencapaian target tabungan (`on_track` / `needs_boost` / `stagnant`) & *nearest goal spotlight*. |
| 13 | `/api/estimate-asset-yield` | `reportingAndAnomalyRoutes` | Estimasi yield dividen/pertumbuhan aset + ekstraksi ticker menggunakan `googleSearch` grounding. |
| 14 | `/api/smart-cleanup-suggest-categories` | `reportingAndAnomalyRoutes` | Saran pengelompokan ulang transaksi pemicu anomali untuk *Smart Cleanup*. |
| 15 | `/api/anomaly-auto-insights` | `reportingAndAnomalyRoutes` | Wawasan otomatis mendalam terhadap pola lonjakan pengeluaran per kategori. |
| 16 | `/api/anomaly-history-chat` | `reportingAndAnomalyRoutes` | Tanya-jawab kontekstual riwayat anomali pengeluaran berbasis data transaksi. |
| 17 | `/api/ai-budget-projection` | `planningAndDebtRoutes` | Proyeksi kebutuhan anggaran dan potensi penghematan berbasis histori transaksi. |
| 18 | `/api/ai-financial-insights` | `planningAndDebtRoutes` | Wawasan finansial lintas metrik untuk dasbor (`AiFinancialInsightsCard`). |
| 19 | `/api/ai-goal-tracker` | `planningAndDebtRoutes` | Evaluasi dan rekomendasi percepatan pencapaian target tabungan (`AiFinancialGoalTrackerCard`). |
| 20 | `/api/ai-debt-strategy` | `planningAndDebtRoutes` | Rekomendasi strategi pelunasan utang (Avalanche vs. Snowball) & simulasi beban bunga. |
| 21 | `/api/ai-cashflow-debt-allocation` | `planningAndDebtRoutes` | Alokasi optimal arus kas bulanan untuk dana darurat vs. percepatan pelunasan utang berbunga tertinggi. |
| 22 | `/api/debt-interest-savings-tip` | `planningAndDebtRoutes` | Rekomendasi penghematan bunga cicilan utang personal & KPR. |
| 23 | `/api/debt-refinancing-rates` | `planningAndDebtRoutes` | Estimasi acuan suku bunga refinancing KPR/pinjaman berbasis data pasar. |

---

## 4. Alur Kerja Sinkronisasi Data: Neon PostgreSQL (Single Source of Truth)

Nusantara Wealth menerapkan **Neon PostgreSQL sebagai Sumber Tunggal (*Single Source of Truth*)**. Data keuangan **tidak lagi disimpan di `localStorage` browser** (`secureStorage` hanya menyimpan metadata sesi login `fin_current_user`, status onboarding, dan preferensi ringan non-finansial).

```text
  [Login Pengguna]
         │
         ▼
  GET /api/db/sync (Cookie: nw_session HttpOnly) ──► Hidrasi Penuh State + Migrasi Idempoten Master Kategori v1 + syncRevision + workspaceRole
         │                                           (isPgHydrated = true; 401 -> auto logout ke LoginScreen)
         ▼
  [Mutasi State React di App.tsx / Custom Hooks]
         └──► usePostgresDebouncedSync (debounce 450ms + dirtyDomains selektif + expectedRevision)
                └── syncToPostgres() (retry 3x jaringan; fail-fast untuk 401/403/409/422) -> POST /api/db/sync
                      └── RBAC -> Period Lock (422) -> db.transaction() -> SELECT ... FOR UPDATE (sync_revision) -> penulisan selektif -> PostgreSQL
```

### Checklist Pemeliharaan Saat Menambah Entitas Baru
1. Tambahkan tabel/kolom pada `src/db/schema.ts`, DDL migrasi aman di `ensureTablesExist()` (`src/server/schemaMigration.ts`), dan daftarkan nama tabel di `ALLOWED_SCHEMA_TABLES`.
2. Perbarui pemetaan domain di `src/server/syncDomainPlanner.ts` serta handler baca/tulis pada `src/server/syncRoutes.ts`.
3. Perbarui payload di `src/hooks/usePostgresDebouncedSync.ts`, `src/App.tsx`, dan tipe domain pada `src/types.ts`.
4. Pertahankan *signature guard* (`lastPgSyncSignatureRef`) agar tidak terjadi loop sinkronisasi pasca-hidrasi.
