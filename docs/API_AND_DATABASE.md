# Spesifikasi Backend API, Gemini AI, & Database PostgreSQL

Dokumen ini merinci seluruh lapisan server (`server.ts`, `src/server/api.ts`, `src/server/security.ts`), skema Drizzle ORM **23 tabel** (`src/db/schema.ts`, `src/db/index.ts`, `src/db/drizzle.config.ts`), mekanisme isolasi data multi-pengguna berbasis sesi cookie `HttpOnly`, seluruh endpoint REST `/api/db/*`, dan seluruh **21 endpoint analitik Gemini AI** terautentikasi & berbatas laju di `/api/*`.

> Untuk detail celah keamanan yang ditemukan pada audit Desember 2026 serta rencana remediasi, lihat **[SECURITY.md](./SECURITY.md)** dan **[AUDIT_AND_ROADMAP.md](./AUDIT_AND_ROADMAP.md)**.

---

## 1. Konfigurasi Database & Migrasi (`src/db/`)

### 1.1 Resolusi Koneksi & SSL (`src/db/index.ts`)
- Fungsi `resolveNeonConnectionUrl()` mencari string koneksi berurutan dari `NEON_DATABASE_URL`, `DATABASE_URL`, `POSTGRES_URL`, dan `POSTGRES_PRISMA_URL`.
- Fungsi `buildNeonPoolConfig()` mendeteksi `DATABASE_SSL_MODE` (`disable`, `allow`, `prefer`, `require`, `verify-ca`, `verify-full`), opsi `DATABASE_SSL_STRICT`, serta sertifikat CA opsional (`DATABASE_SSL_CA` / `PGSSLROOTCERT`). Metadata publik (`publicDbConnectionMetadata`) menyembunyikan hostname, port, nama database, dan kredensial.
- Pool `pg.Pool` (`max: 10`, `idleTimeoutMillis: 20000`, `connectionTimeoutMillis: 15000`, `keepAlive: true`) diekspor bersama instance Drizzle ORM (`db`).
- Fungsi **`ensureTablesExist()`** (`src/server/api.ts`) dijalankan saat startup `server.ts` untuk membuat **23 tabel** dengan `CREATE TABLE IF NOT EXISTS`, menambahkan kolom migrasi terbaru dengan `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` (termasuk `sync_revision`), membuat indeks jurnal, tutup buku, day book, kas kecil, rekonsiliasi pihak & TDS, dan menjalankan **`fixFkConstraints()`**.

### 1.2 Skema 23 Tabel PostgreSQL (`src/db/schema.ts`)

| # | Nama Tabel SQL | Kolom Kunci & Relasi Utama |
| :--- | :--- | :--- |
| 1 | `users` | `id` (PK), `username` (unique), `password` (`'***'` untuk akun ter-hash), `password_hash` (`scrypt$salt$hash`), `email` (unique), `full_name`, `is_premium`, `created_at` |
| 2 | `accounts` | `id` (PK), `user_id` (FK → `users.id`), `name`, `type`, `starting_balance`, `current_balance`, `account_number`, `credit_limit`, `used_limit`, `initial_debt`, `opening_date`, `opening_balance_entry_id`, `due_day`, `interest_rate`, `min_payment`, `coa_code` |
| 3 | `transactions` | `id` (PK), `user_id` (FK), `date`, `account_id` (FK → `accounts.id`), `type`, `receipt_type` (AC6: `operating_income` \| `receivable_collection` \| `customer_advance` \| `loan_proceeds` \| `capital_injection`), `category`, `description`, `amount`, relasi `linked_debt_*`, `linked_investment_*` + `investment_cost_basis*`, `linked_fixed_asset_*`, `linked_emergency_tx_id`, `linked_account_id`, `is_adjustment`, `adjustment_type`, `reversal_of_tx_id` (AC3 immutable reversal), `reconciliation_evidence_*`, `coa_debit_code`, `coa_credit_code`, `linked_kpr_breakdown` (jsonb), `debt_disbursement_mode`, `debt_disbursement_coa_code` |
| 4 | `journal_entries` | `id` (PK), `user_id` (FK → `users.id`), `transaction_id`, `date`, `description`, `source_type`, `evidence_reference`, `evidence_confirmed_at`, `reconciliation_actual_balance` |
| 5 | `journal_lines` | `id` (PK), `user_id` (FK → `users.id`), `journal_entry_id` (FK → `journal_entries.id` cascade), `line_number`, `coa_code`, `debit`, `credit` |
| 6 | `recurring_transactions` | `id` (PK), `user_id`, `title`, `type`, `category`, `amount`, `account_id` (FK → `accounts.id`), `frequency`, `day_of_month`, `is_active`, `description`, `last_processed_date` |
| 7 | `investments` | `id` (PK), `user_id`, `name`, `category`, `balance`, `date_added`, `initial_capital`, `quantity`, `unit_price`, `units`, `unit_name`, `purchase_unit_price`, `current_unit_price`, `dividends_or_interest` |
| 8 | `investment_price_history` | `id` (PK), `asset_id` (FK → `investments.id` cascade), `asset_name`, `date`, `unit_price`, `previous_unit_price`, `change_percentage`, `note` |
| 9 | `budgets` | `id` (PK), `user_id`, `category`, `type` (`expense` \| `saving` \| `investment`), `limit_amount` |
| 10 | `debts` | `id` (PK), `user_id`, `name`, `balance`, `interest_rate`, `min_payment`, `purpose`, `category`, `due_day`, `due_date`, `start_date`, kolom KPR (`kpr_scheme`, `kpr_preset_id`, `property_price`, `down_payment`, `tenor_months`, `fixed_rate`, `fixed_years`, `floating_rate`, `kpr_fees_summary`, `kpr_coa_snapshot`) |
| 11 | `fixed_assets` | `id` (PK), `user_id`, `name`, `category`, `purchase_price`, `acquisition_date`, `annual_rate_pct`, `rate_effective_date`, `funding_mode`, `linked_account_id`, `linked_transaction_id`, `linked_debt_id`, `is_kpr_linked`, `kpr_paid_principal_lock`, `kpr_is_paid_off`, `manual_adjustments` (jsonb), `notes` |
| 12 | `debt_payments` | `id` (PK), `debt_id` (FK → `debts.id` cascade), `date`, `amount_paid` |
| 13 | `emergency_fund_configs` | `user_id` (PK & FK → `users.id`), `job_stability`, `dependents`, `monthly_expense` |
| 14 | `emergency_fund_transactions` | `id` (PK), `user_id`, `date`, `type`, `amount`, `location`, `description` |
| 15 | `savings_goals` | `id` (PK), `user_id`, `title`, `target_amount`, `current_amount`, `target_date`, `category`, `notes` |
| 16 | `user_master_configs` | `user_id` (PK & FK → `users.id`), `sync_revision` (integer, kontrol konkurensi optimistik HTTP `409`), `coa_list`, `master_categories`, `kpr_presets`, `kpr_coa_mapping`, `master_change_logs`, `investment_goals`, `reference_catalog` (kategori utang/investasi/satuan/aset tetap/target tabungan, preset penyedia pinjaman, parameter pajak PPh/PTKP, jenis dokumen, seksi audit, objek pajak TDS/PPh, mode Day Book, jenis pihak rekonsiliasi, dokumen pendukung kas kecil — semua `jsonb`), `updated_at` |
| 17 | `monthly_closing_statements` | `id` (PK), `user_id` (FK → `users.id`), `closing_number` (`CL-YYYY-MM`), `period_key`, `period_start`, `period_end`, 12 gerbang rekonsiliasi (`cash_reconciled`, `bank_reconciled`, `party_ledgers_reconciled`, `inventory_reconciled`, `tds_reconciled`, `other_statutory_liabilities_reconciled`, `receivables_reviewed`, `payables_reviewed`, `accruals_prepayments_reviewed`, `vat_tax_account_reviewed`, `trial_balance_prepared`, `financial_statements_prepared`), snapshot angka (`revenue`, `gross_profit`, `net_profit_loss`, `depreciation_recorded`, `payables_outstanding`, `working_capital`, `cash_flow_position`), `financial_position`, `open_adjustments`, `status`, `is_period_locked`, `reopened_reason` |
| 18 | `source_document_filings` | `id` (PK), `user_id` (FK → `users.id`), `document_reference` (`DOC-YYYY-XXXX`), `document_type`, `document_number`, `document_date`, `party_name`, `party_tax_id`, `amount`, `currency`, `tax_amount`, `tds_amount`, `source_department`, `index_key` (`YYYY/MM/PARTY`), `storage_location`, `retention_period`, `linked_voucher`, `linked_transaction_id`, `document_availability`, `verification_status`, `verified_by`, `verified_date` |
| 19 | `audit_preparation_items` | `id` (PK), `user_id` (FK → `users.id`), `audit_item`, `section` (10 seksi audit), `document_required`, `reference_location`, `period_covered`, `requested_date`, `received_date`, `days_pending`, `prepared_by`, `reviewed_by`, `query_raised`, `query_detail`, `auditor_note`, `adjustment_required`, `adjustment_reference`, `adjusted`, `status`, `notes` |
| 20 | `day_book_entries` | `id` (PK), `user_id` (FK → `users.id`), `entry_number` (`DB-YYYYMMDD-SUM`), `entry_date`, `row_type` (`Movement` \| `Day Summary`), `book_section` (`Cash Book` \| `Bank Book` \| `Digital Payments Book` \| `All Books`), `cash_in/out`, `opening/closing_cash_balance`, `bank_in/out`, `opening/closing_bank_balance`, `digital_in/out`, `opening/closing_digital_balance`, `counted_cash/bank/digital_balance`, `debit_credit_presentation`, `duplicate_check`, `balance_difference`, `reconciliation_status`, `entry_verified`, `notes` |
| 21 | `tds_booking_payments` | `id` (PK), `user_id` (FK → `users.id`), `tds_record_number` (`TDS-YYYY-XXXX`), `tax_period`, `nature_of_payment`, `payee_name`, `payee_pan`, `transaction_reference`, `linked_transaction_id`, `payment_date`, `gross_payment_base`, `tds_rate_pct`, `tds_deducted`, `deducted_on`, `tds_payable_ledger`, `deposit_date`, `challan_bank_reference`, `amount_deposited`, `return_filed_date`, `return_reference`, `ledger_reconciliation`, `variance_amount`, `reconciliation_frequency`, `status`, `notes` |
| 22 | `party_ledger_reconciliations` | `id` (PK), `user_id` (FK → `users.id`), `reconciliation_number` (`PLR-YYYY-MM-XXX`), `period_start`, `period_end`, `party_type`, `party_name`, `party_pan_vat`, `ledger_balance`, `statement_balance`, `difference`, `missing_invoices`, `missing_receipts_payments`, `duplicate_entries`, `credit_debit_notes`, `unadjusted_advances`, `confirmation_sent/date/status`, `difference_reason`, `adjustment_required/entry/date/adjusted_by`, `reconciliation_frequency`, `reviewed_by`, `status`, `notes` (27 kolom standar) |
| 23 | `petty_cash_entries` | `id` (PK), `user_id` (FK → `users.id`), `entry_number` (`PC-YYYY-MM-XXX`), `entry_date`, `entry_type` (`Payment` \| `Replenishment` \| `Receipt` \| `Count`), `payee`, `purpose`, `cash_out`, `cash_in`, `running_cash_balance`, `cash_limit`, `within_limit`, `custodian`, `supporting_document`, `document_reference`, `voucher_number`, `approved_by`, `physical_count_date`, `physical_count` (nullable — `NULL` berarti `Not counted`, tidak pernah diisi `0`), `count_variance` (nullable), `variance_status`, `investigation_notes`, `ledger_account`, `entry_verified`, `notes` (24 kolom standar) |

> **Drizzle Kit (`src/db/drizzle.config.ts`)**: Mengarahkan `schema` ke `./src/db/schema.ts` dengan dialect `postgresql`.

---

## 2. Router Database & Kontrol Akses (`src/server/api.ts`)

Router Express `apiRouter` dipasang pada prefix **`/api/db`** di `server.ts`.

### 2.1 Utilitas Keamanan & Ketahanan (`src/server/security.ts` & `src/server/api.ts`)
- **Password Hashing Asinkron (S7)**: `hashPasswordAsync` / `verifyPasswordAsync` memakai `crypto.scrypt` non-blocking (`util.promisify`) dengan salt acak 16-byte (`format: scrypt$<salt>$<hash>`) dan `crypto.timingSafeEqual`, termasuk migrasi otomatis ke format `scrypt$` saat akun legacy berhasil login.
- **Sesi Cookie `HttpOnly` Tertandatangani (S1)**: Login/registrasi/OAuth Google menerbitkan cookie **`nw_session`** bertanda tangan **HMAC-SHA256** (`HttpOnly; SameSite=Lax; Path=/; Secure` di produksi) menggunakan `SESSION_SECRET`. Seluruh endpoint `/api/db/*` privat dan 21 endpoint AI `/api/*` menurunkan `userId` eksklusif dari `extractSessionFromRequest(req)` — header `X-User-Id` buatan klien tidak lagi dipercaya.
- **Isolasi Multi-Tenant Ketat (S2)**: Seluruh klausa wildcard `LIKE` / `NOT EXISTS` lintas-tenant telah dihapus dari `POST /api/db/sync`. Penghapusan dibatasi ketat `WHERE user_id = ${userId}` (dan subquery `WHERE debt_id IN (SELECT id FROM debts WHERE user_id = ${userId})` / `asset_id IN (...)`). `ensureStrictUserScopedId` mewajibkan prefix persis `${userId}_` untuk mencegah *prefix aliasing* (`user-1` vs `user-10`).
- **Validasi Jurnal Double-Entry Server-Side (A2)**: `validateBalancedJournalPayload` dijalankan di `POST /api/db/sync` sebelum transaksi DB; menolak jurnal tidak seimbang (Debet ≠ Kredit), bernilai negatif, atau baris jurnal yatim dengan **HTTP `422` (`JOURNAL_VALIDATION_FAILED`)**.
- **Kontrol Konkurensi Optimistik (S6)**: Kolom `user_master_configs.sync_revision` mengembalikan nomor revisi di `GET/POST /api/db/sync`. Bila klien mengirim `expectedRevision` yang basi, server membalas **HTTP `409 Conflict` (`SYNC_REVISION_CONFLICT`)** dan klien otomatis memuat ulang versi terbaru.
- **Rate Limiter Sliding-Window (S4/S7)**: Pembatasan laju terpasang pada `/api/db/auth/*` (12 req / 15 menit per IP) dan seluruh 21 endpoint AI `/api/*` (60 req / 15 menit per sesi/IP).
- **Redaksi Error & Log (`src/utils/dbLogger.ts`)**: `formatSafeServerError` dan `sanitizeSensitiveText` menyamarkan token, API key, URL database, dan pesan error SQL mentah sebelum dicatat atau dikembalikan ke klien.
- **Retry Koneksi (`withDbRetry`)**: Menjalankan operasi query/transaksi hingga 3 percobaan ulang dengan jeda backoff apabila Neon PostgreSQL mengalami *timeout* atau *cold start*.

### 2.2 Daftar Endpoint `/api/db/*`

**A. Kesehatan & Autentikasi:**

| Method & Path | Fungsi |
| :--- | :--- |
| `GET /api/db/health` | Memeriksa koneksi pool Neon PostgreSQL, kesiapan tabel `users`, dan latensi (metadata host/kredensial teredaksi). |
| `POST /api/db/auth/register` | Mendaftarkan pengguna baru dengan ID `user-${crypto.randomUUID()}` (password minimal 6 karakter, hash asinkron `scrypt$`, rate-limited) dan menerbitkan cookie `nw_session`. |
| `POST /api/db/auth/login` | Autentikasi `username`/`email` + `password` via `verifyPasswordAsync` (`timingSafeEqual`, rate-limited) + upgrade hash otomatis + penerbitan cookie `nw_session`. |
| `POST /api/db/auth/google-session` | Memverifikasi Google OAuth `accessToken` secara server-side (`googleapis.com/oauth2/v3/userinfo`), memetakan/membuat akun terverifikasi, dan menerbitkan cookie `nw_session`. |
| `GET /api/db/auth/me` | Mengembalikan identitas sesi aktif dari cookie `nw_session` terverifikasi (`401` bila sesi tidak valid/kedaluwarsa). |
| `POST /api/db/auth/logout` | Menghapus cookie sesi `nw_session` (`Max-Age=0`). |
| `POST /api/db/auth/change-password` | Mengganti kata sandi pengguna terautentikasi (memverifikasi `currentPassword` dan menyimpan hash `scrypt$` baru). |
| `POST /api/db/auth/forgot-password` | Memproses permintaan pemulihan kata sandi secara seragam tanpa membocorkan token/resetLink pada respons JSON maupun log (rate-limited). |

**B. Diagnostik & Sinkronisasi (memerlukan cookie sesi `nw_session` terverifikasi):**

| Method & Path | Fungsi & Proteksi |
| :--- | :--- |
| `GET /api/db/logs` | Mengembalikan log operasional DB teredaksi khusus milik `session.userId` (`?limit=`, maks 20 — S9). Memerlukan sesi valid. |
| `DELETE /api/db/me` | Menghapus permanen akun terautentikasi beserta seluruh 23 tabel terkait (cascade) setelah verifikasi password & konfirmasi `HAPUS AKUN`, lalu menghapus cookie `nw_session` (hak hapus UU PDP — S10). |
| `GET /api/db/schema` | Inspeksi kolom tabel pada `information_schema.columns` terbatas pada whitelist **23 tabel** (`ALLOWED_SCHEMA_TABLES`). Memerlukan sesi valid. |
| `GET /api/db/inspect-users` | Menginspeksi ringkasan **1 baris milik pengguna terautentikasi** (`WHERE id = $1`) dengan kolom password teredaksi. Memerlukan sesi valid. |
| `POST /api/db/fix-users-schema` | Menambahkan kolom yang kurang pada tabel `users` secara aman (`ADD COLUMN IF NOT EXISTS`). Memerlukan sesi valid. |
| `POST /api/db/rebuild-schema` | **Dinonaktifkan secara default (`403 Forbidden`)** kecuali environment `ALLOW_DESTRUCTIVE_DB_REBUILD=true` diaktifkan dan sesi valid. |
| `GET /api/db/sync` | Mengambil seluruh entitas milik `session.userId` (termasuk `syncRevision`, `journalEntries`, `journalLines`, `monthlyClosings`, `sourceDocuments`, `auditPreparationItems`, `dayBookEntries`, `tdsBookingPayments`, `partyReconciliations`, `pettyCashEntries`, serta `user_master_configs`) dalam satu respons JSON. Tanpa auto-provisioning user. |
| `POST /api/db/sync` | Memvalidasi `expectedRevision` (`409` jika basi), keseimbangan jurnal (`422` jika tak seimbang/yatim), dan immutabilitas periode tutup buku terkunci (`422 PERIOD_LOCK_VIOLATION`), lalu menyimpan state finansial penuh milik `session.userId` dalam `db.transaction` dengan `withDbRetry` pada **23 tabel** PostgreSQL secara atomik dan ketat per tenant. |

---

## 3. Endpoint Utama Server & 21 Endpoint Gemini AI (`server.ts`)

### 3.1 Utilitas & Hardening HTTP (`server.ts`)
- Middleware global memasang `app.disable("x-powered-by")`, header `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Strict-Transport-Security` (di produksi), port dinamis `process.env.PORT || 3000`, dan batas payload `express.json({ limit: "5mb" })`.
- Middleware `/api` mewajibkan cookie sesi `nw_session` terverifikasi dan menerapkan *sliding-window rate limiter* (60 permintaan / 15 menit per sesi/IP) untuk seluruh **21 endpoint AI** (mengecualikan `/api/health`, `/api/firebase-config`, dan `/api/db/*`).
- Pada `/api/parse-natural-transaction`, fallback rules-based jujur (`isFallback: true`, `needsManualAmount: true` bila nominal tidak terdeteksi — tidak lagi mengisi `50000` fiktif).

| Method & Path | Fungsi |
| :--- | :--- |
| `GET /api/health` | Status kesehatan server Express (`{ status: "ok" }`). |
| `GET /api/firebase-config` | Mengembalikan konfigurasi Firebase Web SDK dari environment server (`FIREBASE_*`) agar tidak tertanam statis di repositori. |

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

### 3.3 11 Endpoint AI Berbasis `gemini-4-hydrogen` (`ThinkingLevel.LOW` + `responseSchema` Ketat)
Endpoint analitik terstruktur menggunakan `gemini-4-hydrogen` dengan validasi skema respons ketat (mengembalikan HTTP `503` jika `GEMINI_API_KEY` tidak tersedia atau `502` jika respons AI kosong, kecuali endpoint yang memiliki fallback):

| # | Endpoint (`POST`) | Fungsi Utama |
| :-: | :--- | :--- |
| 11 | `/api/income-statement-summary` | Ringkasan eksekutif naratif Laba-Rugi & efisiensi beban bulanan. |
| 12 | `/api/savings-projection` | Proyeksi pencapaian target tabungan (`on_track` / `needs_boost` / `stagnant`) & *nearest goal spotlight*. |
| 13 | `/api/estimate-asset-yield` | Estimasi yield dividen/pertumbuhan aset + ekstraksi ticker menggunakan `googleSearch` grounding. |
| 14 | `/api/smart-cleanup-suggest-categories` | Saran pengelompokan ulang transaksi pemicu anomali untuk *Smart Cleanup*. |
| 15 | `/api/anomaly-auto-insights` | Wawasan otomatis mendalam terhadap pola lonjakan pengeluaran per kategori. |
| 16 | `/api/anomaly-history-chat` | Tanya-jawab kontekstual riwayat anomali pengeluaran berbasis data transaksi. |
| 17 | `/api/ai-budget-projection` | Proyeksi kebutuhan anggaran dan potensi penghematan berbasis histori transaksi. |
| 18 | `/api/ai-financial-insights` | Wawasan finansial lintas metrik untuk dasbor (`AiFinancialInsightsCard`). |
| 19 | `/api/ai-goal-tracker` | Evaluasi dan rekomendasi percepatan pencapaian target tabungan (`AiFinancialGoalTrackerCard`). |
| 20 | `/api/ai-debt-strategy` | Rekomendasi strategi pelunasan utang (Avalanche vs. Snowball) & simulasi beban bunga. |
| 21 | `/api/ai-cashflow-debt-allocation` | Alokasi optimal arus kas bulanan untuk dana darurat vs. percepatan pelunasan utang berbunga tertinggi. |

---

## 4. Alur Kerja Sinkronisasi Data: Neon PostgreSQL & Google Sheets

Nusantara Wealth menerapkan **Neon PostgreSQL sebagai Sumber Tunggal (*Single Source of Truth*)** dengan dukungan sinkronisasi **Google Sheets** opsional. Data keuangan **tidak lagi disimpan di `localStorage` browser** (`secureStorage` hanya menyimpan metadata sesi login `fin_current_user`, status onboarding, dan log diagnostik ringan).

```text
  [Login Pengguna]
         │
         ▼
  GET /api/db/sync (Cookie: nw_session HttpOnly) ──► Hidrasi Penuh State + syncRevision + Master Configs + Journal Ledger
         │                                           (isPgHydrated = true; 401 -> auto logout ke LoginScreen)
         ▼
  [Mutasi State React di App.tsx]
         ├──► [1] Neon PostgreSQL Sync (debounce 450ms + payload signature dedup + expectedRevision)
         │          └── syncToPostgres() (retry 3x untuk error jaringan; tanpa retry untuk 401/409/422) -> POST /api/db/sync
         │                └── validateBalancedJournalPayload() -> expectedRevision check -> withDbRetry(3x) -> db.transaction() -> 23 tabel PostgreSQL
         │
         └──► [2] Google Sheets Cloud Sync (opsional, debounce 650ms + signature dedup)
                    └── Hanya aktif pasca-hidrasi PostgreSQL jika cloudSync === true
                          ├── Konflik? -> detectDataConflict() -> SyncConflictModal / mergeSyncData()
                          └── Clear Sheet1!A:A -> chunk 40.000 karakter/baris -> PUT values
```

### Checklist Pemeliharaan Saat Menambah Entitas Baru
1. Tambahkan tabel/kolom pada `src/db/schema.ts`, DDL migrasi aman di `ensureTablesExist()` (`src/server/api.ts`), dan daftarkan nama tabel di `ALLOWED_SCHEMA_TABLES`.
2. Perbarui `GET /api/db/sync` (termasuk `NUMERIC_KEYS` bila ada kolom desimal) dan `POST /api/db/sync` di `src/server/api.ts`.
3. Perbarui payload di `src/App.tsx`, `UserFinancialData` (`src/types.ts` / `src/googleSheets.ts`), serta `SyncDataPackage` (`src/utils/syncConflictDetector.ts`).
4. Pertahankan *signature guard* (`lastPgSyncSignatureRef` / `lastSheetsSyncSignatureRef`) agar tidak terjadi loop sinkronisasi pasca-hidrasi.
