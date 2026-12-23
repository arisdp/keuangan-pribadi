# Arsitektur Sistem Nusantara Wealth

Dokumen ini menjelaskan arsitektur teknis **Nusantara Wealth**, yaitu bagaimana frontend React, state terpusat di `src/App.tsx`, persistensi Neon PostgreSQL, cadangan terenkripsi AES-GCM-256, Gemini AI, dan PWA Service Worker saling terhubung.

---

## 1. Gambaran Umum Arsitektur Full-Stack

Nusantara Wealth menggunakan arsitektur **Single-Origin Full-Stack** yang dilayani pada **port 3000** melalui `server.ts`:

```text
+-------------------------------------------------------------------------+
| Browser / PWA Client (React 19 + Vite SPA + D3 + Recharts + Tailwind)   |
|  ├── src/main.tsx        -> initGlobalLogger + register('/sw.js')       |
|  ├── src/AppShell.tsx    -> Entry Auth Shell ringan (lazy-load LoginScreen tanpa motion & App.tsx) |
|  ├── src/ThemeContext.tsx -> Light mode enforcement                     |
|  ├── src/context/        -> WorkspaceContext (`WorkspaceDataContext` + `WorkspaceActionsContext`) |
|  ├── src/App.tsx         -> Orchestrator State Global + Migrasi Kategori v1 + RBAC |
|  ├── src/api/            -> 7 modul klien HTTP per domain (`httpCore`, `authApi`, `syncApi`, `transactionsApi`, `receiptsApi`, `aiDebtApi`, `diagnosticsApi`) + barrel tipis `src/apiClient.ts` |
|  ├── src/hooks/          -> 15 custom hooks (routing/modals, master config, sync, transaksi, akun/aturan) |
|  ├── src/utils/          -> 78 modul termasuk 4 submodule `src/utils/accounting/` (`ledgerDateUtils`, `accountBalanceEngine`, `fixedAssetEngine`, `ledgerIntegrityEngine`) + `backupReceiptBundler`, `pendingSyncRecovery`, `offlineQueueEngine`, `periodLockGuard`, `syncRevisionGuard`, `userStorageScope` |
|  └── src/components/     -> 140 komponen UI modular (`layout/AppGlobalModals`, `reports/closing/*`, `reports/ReportsBalanceSheetSection`, `debt/*`, `transactions/*`, `investments/InvestmentInstrumentActionModals`, `dashboard/DashboardCashFlowCalendarSection`, `ai/AiComparisonAndTrendResults`) |
+------------------------------------+------------------------------------+
                                     | HTTP JSON + Cookie HttpOnly (nw_session)
                                     v
+-------------------------------------------------------------------------+
| Express Server (`server.ts`, Port 3000)                                 |
|  ├── Hardening: Brotli/Gzip (`httpCompression.ts`), CSP `script-src 'self'`, |
|  │     `X-Frame-Options: DENY`, & `Cache-Control: immutable` `/assets/*`|
|  ├── Development: vite.middlewares (SPA fallback)                       |
|  ├── Production : express.static('dist/') + SPA index.html fallback     |
|  ├── /api/health, /api/ready, & /api/fx/*                               |
|  ├── /api/* AI (`src/server/aiRoutes.ts` -> `src/server/ai/*`)          |
|  │     └── @google/genai (23 endpoints modular)                         |
|  └── /api/db/* (`src/server/api.ts` -> auth, sync, transactions,        |
|        receipts + requestSchemas (Zod) + rbacMiddleware + migrations)   |
|        └── Drizzle ORM + pg Pool (`src/db/index.ts`, `src/db/schema.ts`)|
+------------------------------------+------------------------------------+
                                     | SSL (sslmode=require)
                                     v
+-------------------------------------------------------------------------+
| Neon PostgreSQL (21 Skema Tabel + schema_migrations `001` sampai `005`) |
+-------------------------------------------------------------------------+
```

---

## 2. Alur Inisialisasi Aplikasi (`src/main.tsx` & `src/App.tsx`)

1. **`src/main.tsx`**:
   - Memanggil `initGlobalLogger()` (`src/utils/logger.ts`) untuk menekan output `console.log`/`debug`/`info` pada environment non-dev.
   - Mendaftarkan `/sw.js` saat event `window.load` bila browser mendukung `navigator.serviceWorker`.
   - Membungkus `<App />` dengan `<ThemeProvider>` (`src/ThemeContext.tsx`) yang mengunci kelas dokumen ke mode terang (`light`).
2. **State Autentikasi & Sesi (`src/App.tsx`)**:
   - Memeriksa pengguna aktif di `secureStorage` (`currentUser`). Jika belum login, merender `<LoginScreen />`.
   - Ketika pengguna login melalui Neon PostgreSQL (`/api/db/auth/*`), `App.tsx` menentukan identitas pengguna terverifikasi dari sesi `nw_session` `HttpOnly`.
3. **Pemuatan Data & Migrasi Idempoten Master Kategori Single Reference**:
   - Memuat seluruh data finansial dan konfigurasi master langsung dari PostgreSQL (`syncFromPostgres` → `GET /api/db/sync`) sebagai *Single Source of Truth* (akun, transaksi, transaksi rutin, anggaran, utang, dana darurat, investasi, aset tetap, target tabungan, master kategori, `categoryMigrationVersion`, serta preset KPR).
   - Menjalankan **`migrateWorkspaceToCategorySingleReference()`** (`src/utils/categoryMigrationEngine.ts`, versi `CURRENT_CATEGORY_MIGRATION_VERSION = 1`) secara **idempoten** baik saat hidrasi PostgreSQL maupun saat pemulihan cadangan terenkripsi (`BackupDataModal`):
     - Menormalisasi setiap node `masterCategories` dengan `systemRole` dan `aliases` (menghapus tag bracket `[xxxx]` lama tanpa menghapus riwayat).
     - Mengikat seluruh transaksi historis, anggaran, transaksi rutin, dan target tabungan ke `categoryId` stabil serta mengisi `financialImpact` untuk entri `subledger_posting` dan `reversal`.
     - Jika ada data lama yang baru ditingkatkan (`report.changed`), state otomatis dijadwalkan untuk tersimpan satu kali kembali ke PostgreSQL dengan `categoryMigrationVersion = 1`.
   - Menjalankan `syncKprDebtsToFixedAssets()` (`src/utils/accountingEngine.ts`) untuk menyinkronkan nilai ekuitas properti KPR terhadap sisa pokok utang KPR.
   - Menghitung lencana indikator **Audit Data & Saldo** pada header langsung dari `scanLedgerAnomalies()` dan selisih saldo dompet; seluruh modul COA warisan (`src/coaUtils.ts`, `src/utils/accountingLedger.ts`, `src/utils/setupSheetReference.ts`, `D3CoaInteractiveTree.tsx`, dan `MasterSetupSheetReferencePanel.tsx`) telah dihapus penuh dari kode sumber frontend.
   - Menyinkronkan tab aktif dan sub-laporan dengan URL hash browser (`#/dashboard`, `#/reports/balance-sheet`, dst.) melalui `src/utils/appRouting.ts` dan `src/hooks/useAppNavigationAndModals.ts` sehingga tombol Back/Forward dan muat ulang halaman mempertahankan posisi pengguna, sementara state konfigurasi master & snapshot/preset diekstrak ke `src/hooks/useMasterConfigState.ts`, seluruh modal global ke `src/components/layout/AppGlobalModals.tsx`, dan seluruh handler mutasi transaksi/akun/aturan/AI ke `src/hooks/useWorkspaceTransactionWorkflowHandlers.ts` serta `src/hooks/useWorkspaceAccountAndRuleHandlers.ts`.
   - Memisahkan nilai default awal bebas data contoh (`src/utils/starterWorkspaceDefaults.ts`) dari pemuat paket contoh malas (`src/utils/starterWorkspaceSeed.ts` yang mengimpor `initialData.ts` secara dinamis), memisahkan guard kunci periode ringan (`src/utils/periodLockGuard.ts`), memuat `LoginScreen` secara malas tanpa `motion/react` (menghemat `138 kB` `vendor-motion` pada layar login), serta memecah `vendor-react`, `icon-catalog`, dan `core-finance-engine` di `vite.config.ts` sehingga bundel entry `index-*.js` turun menjadi `~11,9 kB` (`4,7 kB` gzip).

---

## 3. Struktur Navigasi & State Terpusat (`src/App.tsx`)

Seluruh menu sidebar dan drawer mobile diatur oleh konstanta `NAV_GROUPS` di `src/App.tsx`:

| Grup Navigasi (`groupName`) | ID Tab (`activeTab`) | Label Menu | Komponen Utama |
| :--- | :--- | :--- | :--- |
| **Ringkasan & Analisis** | `dashboard` | Dashboard Utama | `DashboardTab` |
| | `ai-analysis` | Analisis Pengeluaran | `AiAnalysisTab` |
| | `reports` | Laporan Keuangan | `ReportsTab` |
| **Operasional Harian** | `transactions` | Transaksi & Mutasi | `TransactionsTab` |
| **Perencanaan & Anggaran** | `budget` | Anggaran Bulanan | `BudgetTab` |
| | `emergency-fund` | Dana Darurat | `EmergencyFundTab` |
| **Portofolio & Utang** | `investments` | Investasi & Portofolio | `InvestmentTab` |
| | `debts` | Utang & Cicilan KPR | `DebtTab` |
| **Master Data & Pengaturan** | `accounts` | Dompet & Rekening | `AccountsTab` |
| | `master-categories` | Master Kategori | `MasterCategoryManager` |

Selain tab di atas, `App.tsx` mengelola modal global di tingkat root:
- `AccountingIntegrityModal`: dibuka dari tombol **Audit Data & Saldo** (Mode Lengkap) atau dari laporan pemeriksaan data.
- `BackupDataModal`: ekspor/impor file `.json` terenkripsi PBKDF2 + AES-GCM-256.
- `AccountSecurityModal`: ganti kata sandi, kebijakan privasi UU PDP, dan penghapusan akun permanen.
- `OnboardingModal`: panduan pengguna baru setelah registrasi/login pertama.
- Modal konfirmasi **Logout** dan **Reset Data** (`showLogoutModal`, `showResetDataModal`).
- `GlobalToastContainer`: merender notifikasi pub-sub dari `src/utils/toast.ts`.

---

## 4. Persistensi Cloud Single Source of Truth & Cadangan Portabel

### 4.1 Neon PostgreSQL Single Source of Truth & Preferensi Ringan (`src/utils/secureStorage.ts`)
- **Seluruh data finansial pribadi dan konfigurasi master** (rekening, transaksi dengan `categoryId` & `financialImpact`, lampiran struk `receipt_attachments`, anggaran dengan `categoryId`, utang & KPR, aset tetap, investasi & harga beli/jual emas, dana darurat, target tabungan dengan `categoryId`, `masterCategories` + `categoryMigrationVersion`, `netWorthSnapshots`, `quickAddPresets`, preset KPR, katalog referensi, serta tabel Tutup Buku & Arsip Audit Pribadi) **dimuat langsung saat login dari `GET /api/db/sync` dan disimpan secara atomik ke Neon PostgreSQL** (`POST /api/db/sync` dengan `dirtyDomains`, jalur CRUD transaksi tunggal inkremental `POST/PATCH/DELETE /api/db/transactions` via `incrementalSyncPlanner.ts`, `SELECT ... FOR UPDATE` pada `syncRevision` HTTP `409`, & validasi Period Lock HTTP `422`).
- **Migrasi Otomatis Data Browser Lama**: Jika akun lama masih menyimpan `netWorthSnapshots` atau `quickAddPresets` di `localStorage` saat kolom PostgreSQL kosong, aplikasi memindahkannya satu kali secara otomatis ke PostgreSQL tanpa kehilangan riwayat.
- **Jalur Sinkronisasi Bebas COA**: `App.tsx` tidak lagi membangkitkan atau mengirim `journalEntries`/`journalLines` COA pada payload `POST /api/db/sync`; di sisi server, `syncRoutes.ts` hanya menyentuh tabel jurnal warisan apabila payload eksplisit dikirim (`hasJournalPayload`), sehingga baris historis lama di database tetap aman tanpa ditimpa maupun dihapus.
- **Isolasi Penyimpanan Browser per `userId` (`src/utils/aiClientCache.ts`, `src/utils/offlineQueueEngine.ts`, `src/utils/pendingSyncRecovery.ts`, `src/utils/userStorageScope.ts`)**: Cache ringkasan AI (`nw_ai_cache_v2:${userId}:*`), antrean offline (`fin_offline_tx_queue_v2:${userId}` + IndexedDB per pengguna), staging pemulihan tutup tab > 60 KB (`nw_pending_sync_recovery_v1:${userId}`), preferensi tampilan, aturan kategorisasi, kurs, catatan kartu status, dan struk offload semuanya diisolasi ketat per `userId` serta dibersihkan otomatis saat logout agar tidak bocor antar akun pada browser yang sama. `secureStorage.ts` secara eksplisit dibatasi hanya untuk metadata UI ringan non-sensitif.
- Untuk detail penuh protokol sinkronisasi, lihat **[DATA_SYNCHRONIZATION_PROTOCOL.md](./DATA_SYNCHRONIZATION_PROTOCOL.md)**.

### 4.2 Cadangan Terenkripsi Portabel (`src/utils/cryptoBackup.ts`)
Untuk kebutuhan ekspor cadangan yang aman dibawa lintas perangkat:
- Pengguna memasukkan kata sandi (passphrase) pada `BackupDataModal`.
- `encryptBackupData(data, password)` menggunakan Web Crypto API (`window.crypto.subtle`):
  - **Salt acak**: 16 byte (`crypto.getRandomValues`).
  - **Derivasi kunci**: PBKDF2 (`100.000` iterasi, SHA-256) menghasilkan kunci `AES-GCM` 256-bit.
  - **Enkripsi**: `AES-GCM` dengan IV acak 12 byte.
  - **Format keluaran** (`EncryptedBackupPayload`): `{ app: 'NusantaraWealth', version: '1.0', algorithm: 'AES-GCM-256', kdf: 'PBKDF2-SHA256-100k', timestamp, salt, iv, ciphertext }`.
- `decryptBackupData(payload, password)` memverifikasi struktur payload, menurunkan ulang kunci dengan salt tersimpan, dan mendekripsi JSON. Kegagalan kata sandi melempar pesan kesalahan terstandar.

---

## 5. Mekanisme Sinkronisasi PostgreSQL & Optimasi Pipeline

1. **Auto-Sync Selektif Debounced + Pengecekan Revisi Proaktif Lintas Perangkat (`src/hooks/usePostgresDebouncedSync.ts`, `src/utils/syncRevisionGuard.ts`)**:
   - **Neon PostgreSQL (`450ms` debounce)**: Mutasi state di `App.tsx` dan custom hooks (`useBudgetAndEmergencyHandlers`, `useSavingsAndSnapshotHandlers`) dilacak per domain (`dirtyDomains`) dan dijadwalkan untuk dikirim ke `syncToPostgres()`, dengan pemeriksaan tanda tangan payload (`lastPgSyncSignatureRef`) sehingga payload identik tidak memicu panggilan ulang `POST /api/db/sync`. Jika panggilan gagal, signature di-reset agar percobaan berikutnya tetap berjalan.
   - **Deteksi Perubahan Lintas Perangkat Saat Fokus/Kembali ke Tab**: Ketika pengguna kembali ke jendela aplikasi (`window.focus` atau `document.visibilitychange` menjadi `visible`), hook memanggil endpoint ringan **`GET /api/db/sync-revision`** (dibatasi maksimal 1 kali per 15 detik). Jika revisi server lebih baru dan tidak ada perubahan lokal tertunda, data dimuat ulang otomatis; jika masih ada perubahan lokal yang belum tersimpan, banner konflik versi dimunculkan lebih awal sebelum terjadi bentrok simpan.
2. **Transaksi Atomik, Penguncian Revisi `FOR UPDATE` & Retry Eksponensial (`src/api/*`, `src/server/syncRoutes.ts`, `src/server/transactionRoutes.ts`)**:
   - Di sisi server (`POST /api/db/sync` & `POST/PATCH/DELETE /api/db/transactions`), penyimpanan berjalan dalam transaksi tunggal `db.transaction` yang dibungkus `withDbRetry(..., 3)` dan mengunci baris `user_master_configs` dengan **`SELECT ... FOR UPDATE`** sebelum memeriksa `expectedRevision` (`HTTP 409 Conflict`).
   - Seluruh ID entitas di-scope ketat dengan prefix `${userId}_` (`ensureStrictUserScopedId`) dan dideduplikasi sebelum penulisan massal, dilengkapi validasi Period Lock (`HTTP 422`), validasi jurnal opsional bila klien warisan mengirim payload jurnal (`HTTP 422`), dan penegakan RBAC (`HTTP 403`).
   - Lampiran gambar struk disimpan terpisah (*out-of-band*) melalui **`POST/GET/DELETE /api/db/receipts`** (`src/server/receiptRoutes.ts`) ke tabel `receipt_attachments` agar tidak membengkakkan payload sinkronisasi.
3. **Pipeline Laporan & Visualisasi Berdataset Besar (`ReportsTab` + `SankeyFlowChart` + `TransactionDrillDownTable`)**:
   - `ReportsTab` membangun `SankeyPeriodIndex` (`Map` pre-indexed per bulan, kuartal, dan tahun) satu kali per perubahan `transactions`, lalu mengoper indeks + agregasi `PeriodCashFlowAggregation` secara langsung ke `SankeyCashFlowSummary` dan `SankeyFlowChart` (bebas *double-pass* & bebas `JSON.parse/stringify`).
   - Transisi filter periode (`Semua`, `Bulanan`, `Kuartal`, `Tahunan`) dibungkus `React.startTransition`, pencarian tabel drill-down memakai `useDeferredValue`, dan perenderan baris dipaginasi bertahap (`PAGE_SIZE = 100`).
   - `budgetVsRealization` memakai akumulasi tunggal `O(M + B)` alih-alih nested `.filter()`, dan `exportPreviewSummary` dievaluasi secara *lazy* hanya ketika modal ekspor PDF terbuka.
   - Pengecekan penyusutan akhir tahun otomatis di `App.tsx` membaca `transactionsRef.current` sehingga pencatatan transaksi harian tidak memicu pemindaian ulang aset tetap.

---

## 6. Arsitektur PWA & Notifikasi (`public/manifest.json` & `public/sw.js`)

- **`public/manifest.json`**: Mendefinisikan metadata aplikasi installable (`Nusantara Wealth`, `display: "standalone"`, `start_url: "/"`).
- **`public/sw.js`** (284 baris):
  - **Pre-cache & Cache Versioning**: Menyimpan aset statis inti pada fase `install` dan membersihkan cache versi lama pada fase `activate`.
  - **Strategi Fetch**:
    - Permintaan API (`/api/*`) tidak di-cache secara agresif agar data akuntansi dan respons AI selalu segar (network-only/passthrough).
    - Navigasi dokumen (`navigate`) menggunakan *Network-First* dengan fallback ke cache `/` bila offline.
    - Aset statis (skrip, gaya, ikon, font) menggunakan *Stale-While-Revalidate* atau *Cache-First*.
  - **Pengingat Tagihan Rutin (`<= 3 hari`)**: Service worker dan logika notifikasi di `App.tsx` mendukung pengingat lokal untuk jadwal tagihan/transaksi rutin maupun jatuh tempo utang yang berada dalam rentang `<= 3 hari` ke depan.
