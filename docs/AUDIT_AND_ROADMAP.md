# Audit Nusantara Wealth v2.8: Master Kategori Tunggal (Zero COA), Konsistensi Lintas Laporan, & Riwayat Evolusi v2.0 sampai v2.8

> **Tanggal pembaruan audit terbaru:** 23 Desember 2026 (v2.8 + Sprint 1 sampai 3 + Penuntasan Tahap 1 sampai Tahap 5 Penuh)
> **Verifikasi Akhir:** `npm run lint` (`tsc --noEmit` `"strict": true` & `"noUnusedLocals": true` + **ESLint 9** `@typescript-eslint/no-explicit-any`, `react-hooks`, `jsx-a11y`: 0 error, 0 warning, **0 `eslint-disable`**) · `npm test` (56 berkas test, 240/240 lulus) · `playwright test` (8/8 lulus di Desktop Chrome & Mobile Pixel 5 terhadap server Express nyata) · `npm audit --omit=dev --audit-level=high` (0 kerentanan tinggi/kritis) · `npm run build` (exit 0, entry `index-*.js 11,9 kB`, `LoginScreen` lazy `21,6 kB` tanpa `vendor-motion`, `vendor-react` & `icon-catalog` terpisah, 0 berkas yatim, 0 aset bocor ke `dist/`).
> **Jaminan Data Eksisting:** Migrasi SQL berversi `004` (`category_single_reference_columns`) & `005` (`cloud_snapshots_and_quick_add_presets`) + migrasi aplikasi idempoten `categoryMigrationEngine` (v1) menjaga 100% data PostgreSQL dan berkas backup lama tetap utuh tanpa `DROP TABLE`/`DROP COLUMN` destruktif.

### Pembaruan Penuntasan Tahap 5: Optimasi Bundel Login, Dekomposisi Mesin & Server, `WorkspaceContext`, Uji Ekspor/Handler, & E2E Server Express Nyata (23 Desember 2026)
1. **Pemangkasan Bundel Entry Login & Nol `eslint-disable` Repo-Wide**:
   - Memuat `LoginScreen` secara malas (`lazyWithRetry`) di `AppShell.tsx`, menghapus `motion/react` (`138 kB` `vendor-motion` terlepas dari layar login) dan impor barrel `apiClient` dari `LoginScreen.tsx`, serta memisahkan `vendor-react` dan `icon-catalog` (`src/utils/iconRegistry.ts`) di `vite.config.ts` sehingga entry `index-*.js` turun menjadi `11,91 kB` (`4,68 kB` gzip).
   - Menghapus satu-satunya komentar `eslint-disable` tersisa di `AiCategoryCleanupModal.tsx` sehingga seluruh repositori (`src/` dan `server.ts`) bersih dengan **`0` `eslint-disable`**.
2. **Dekomposisi `src/utils/accountingEngine.ts` (`3.039` -> `1.171` baris)**:
   - Memecah mesin inti menjadi 4 submodule asiklik di `src/utils/accounting/` (`ledgerDateUtils.ts`, `accountBalanceEngine.ts`, `fixedAssetEngine.ts`, `ledgerIntegrityEngine.ts`) dengan re-ekspor penuh dari `accountingEngine.ts` agar 100% kompatibel mundur.
3. **Dekomposisi `src/server/syncRoutes.ts` (`2.294` -> `369` baris)**:
   - Memecah rute sinkronisasi menjadi 5 modul backend terfokus (`syncPayloadUtils.ts`, `syncReadHydration.ts`, `syncCoreLedgerWriters.ts`, `syncMasterAndAuditWriters.ts`, dan `syncLegacyJournalWriter.ts` yang mengisolasi penuh jalur pasif kompatibilitas jurnal lama).
4. **Penambahan `WorkspaceContext` & Pemecahan 4 Tab UI Berat**:
   - Membuat `src/context/WorkspaceContext.tsx` (`WorkspaceDataContext`, `WorkspaceActionsContext`, `WorkspaceProvider`, `useWorkspaceData`, `useWorkspaceActions`) dan memasangnya pada akar workspace terautentikasi di `src/App.tsx`.
   - Memecah sub-komponen mandiri dari 4 tab besar: `InvestmentInstrumentActionModals.tsx` (`InvestmentTab.tsx`: `2.700 -> 2.112` baris), `DashboardCashFlowCalendarSection.tsx` (`DashboardTab.tsx`: `2.636 -> 2.200` baris), `ReportsBalanceSheetSection.tsx` (`ReportsTab.tsx`: `2.625 -> 2.120` baris), dan `AiComparisonAndTrendResults.tsx` (`AiAnalysisTab.tsx`: `2.892 -> 2.358` baris).
5. **Penguatan Cakupan Unit Test Ekspor & Handler (`56` berkas, `240/240` lulus)**:
   - Menambahkan `src/utils/exportFinancialReports.test.ts` (verifikasi keselarasan 1-to-1 ringkasan bulanan & CSV Laba-Rugi/Neraca/Arus Kas/Anggaran + memperbaiki `stripLegacyCoaBracket` di `categoryHierarchy.ts` untuk awalan bracket `[5100] `) dan `src/hooks/workspaceHandlers.test.ts` (verifikasi impor mutasi, kunci periode, edit/hapus/transfer saldo, RBAC hanya-baca, talangan, `WorkspaceProvider`, serta render tombol pencabutan sesi di `AccountSecurityModal`).
6. **Upgrade Playwright E2E terhadap Server Express Nyata (Bebas Mock API)**:
   - Menambahkan server E2E Express lokal `scripts/e2e-express-server.ts` (melayani `dist/` dengan middleware asli `requestContext`, `httpCompression`, header keamanan & CSP ketat, `sessionGuard`, `rbacMiddleware`, dan skema Zod `requestSchemas`), menghubungkannya ke `playwright.config.ts`, serta menambahkan `e2e/real-express-flows.spec.ts` yang menguji login nyata, simpan Catat Cepat persisten lintas *reload*, Neraca Saldo, dan `POST /api/db/auth/revoke-all-sessions` tanpa mock `page.route`.

### Pembaruan Penuntasan Tahap 4: Ketahanan Data, Pemulihan Tutup Tab > 60 KB, Backup Struk, Keamanan Sesi, & Observabilitas (23 Desember 2026)
1. **Pembersihan Aset Bocor & Penyatuan Sumber Skema SQL**:
   - Menghapus folder `public/assets/aistudio/` (333 KB tangkapan layar yang sebelumnya ikut tersalin ke `dist/assets/aistudio/`), menghapus dua skema SQL usang yang tidak sinkron (`schema.sql` root dan `db/schema.sql`, menyatukan sumber kebenaran ke `src/db/schema.ts` + `schemaMigration.ts` + `versionedMigrations.ts`), menghapus folder `anti-slop/` sementara di root, serta menghapus sisa `coaCode` dari fixture `e2e/core-flows.spec.ts`.
2. **Pemulihan Sinkronisasi Tutup Tab > 60 KB (`src/utils/pendingSyncRecovery.ts`)**:
   - Menutup celah kehilangan data saat `syncToPostgresKeepalive` melebihi batas browser 60 KB (`fetch` non-keepalive dibatalkan saat `pagehide`/`beforeunload`): payload dirty otomatis distaging per `userId` ke penyimpanan lokal + IndexedDB, lalu dievaluasi dan dipulihkan (atau memicu deteksi konflik revisi secara aman) saat sesi berikutnya terhidrasi di `usePostgresDebouncedSync.ts`, serta dibersihkan otomatis saat sinkronisasi berhasil atau logout.
3. **Backup & Restore Foto Struk Server Portabel (`src/utils/backupReceiptBundler.ts`, `BackupDataModal.tsx`)**:
   - Ekspor backup terenkripsi AES-256-GCM kini otomatis mengunduh foto struk yang tersimpan di `/api/db/receipts`, membundelnya terenkripsi di dalam file backup, lalu mengunggah ulang struk dan memperbarui `receiptStorageKey` (dengan fallback inline aman bila offline) saat Restore agar lampiran struk tidak pernah putus lintas akun/server.
4. **Isolasi Antrean Offline per `userId` & Pre-Check `syncRevision`**:
   - Meningkatkan `offlineQueueEngine.ts` ke kunci terisolasi per `userId` (`fin_offline_tx_queue_v2:${userScope}` + IndexedDB per pengguna), migrasi transparan dari `v1`, pembersihan penuh saat logout lewat `clearUserBrowserCaches`, serta pengecekan `fetchSyncRevisionPostgres()` sebelum me-flush antrean offline di `useWorkspaceAccountAndRuleHandlers.ts`.
5. **Kontrol Sesi Multi-Perangkat, Kejujuran `secureStorage`, & Korelasi `X-Request-Id`**:
   - Menambahkan middleware korelasi `X-Request-Id` (`src/server/requestContext.ts`) di `server.ts`, mendaftarkan `requestId` di `dbLogger.ts`, dan menangkapnya di `src/api/httpCore.ts` (`getLastApiRequestId` + `logClientInteraction`).
   - Menambahkan endpoint `POST /api/db/auth/revoke-all-sessions` di `src/server/authRoutes.ts`, klien `revokeAllSessionsPostgres()` di `src/api/authApi.ts`, dan tombol **"Keluar dari Semua Perangkat Lain"** di `AccountSecurityModal.tsx`.
   - Memperbarui dokumentasi dan komentar `src/utils/secureStorage.ts` agar jujur menyatakan perannya sebagai obfuskasi ringan metadata UI non-sensitif (bukan enkripsi kriptografi).

### Pembaruan Penuntasan Tahap 3: Dekomposisi Monolit, Pemangkasan Bundel, Perapian Struktur Proyek, & Uji Kontrak HTTP Nyata (23 Desember 2026)
1. **Perapian Struktur File Proyek & Pembersihan Root**:
   - Menghapus berkas usang di root (`firebase-applet-config.json`, `bun.lock`, duplikat `favicon.ico` root yang identik dengan `public/favicon.ico`, serta `test-results/` tak terlacak) dan menambahkan `test-results/` serta `playwright-report/` ke `.gitignore`.
   - Mengganti nama `MasterCategoryCoaModals.tsx` menjadi `MasterCategoryModals.tsx` dan memverifikasi **`0` berkas yatim** di seluruh `src/`.
2. **Pecah `src/apiClient.ts` (`1.863` baris) Menjadi 7 Modul Domain (`src/api/*`)**:
   - Memecah klien HTTP menjadi `httpCore.ts` (termasuk `setApiOriginOverride` untuk uji kontrak HTTP lokal), `diagnosticsApi.ts`, `authApi.ts`, `syncApi.ts`, `transactionsApi.ts`, `receiptsApi.ts`, dan `aiDebtApi.ts`, sementara `src/apiClient.ts` diringkas menjadi barrel ekspor ulang 8 baris demi kompatibilitas penuh.
3. **Dekomposisi `src/App.tsx` & Pemangkasan Bundel Utama (`408,98 kB` -> `< 250 kB`)**:
   - Memisahkan `src/utils/periodLockGuard.ts` (agar `App.tsx` tidak mengimpor engine tutup buku), `src/utils/starterWorkspaceDefaults.ts` vs `src/utils/starterWorkspaceSeed.ts` (impor dinamis `initialData.ts` tanpa peringatan static+dynamic Vite), `src/components/layout/AppGlobalModals.tsx` (seluruh 8 modal global), serta dua hook handler domain (`useWorkspaceTransactionWorkflowHandlers.ts` dan `useWorkspaceAccountAndRuleHandlers.ts`), memangkas `src/App.tsx` dari `4.158` menjadi `2.771` baris (`-1.387` baris).
   - Menambahkan chunk bersama `core-finance-engine` di `vite.config.ts` sehingga chunk utama `App-*.js` turun **~40%** dari `408,98 kB` menjadi `< 250 kB` (`~72 kB` gzip).
4. **Dekomposisi 3 Komponen Tab Besar untuk Isolasi Re-Render Formulir**:
   - `MonthlyClosingAuditPanel.tsx` (`2.693` baris, 48 state) dipecah menjadi 3 tab mandiri di `src/components/reports/closing/` (`ClosingChecklistTab.tsx`, `SourceDocumentsTab.tsx`, `AuditPreparationTab.tsx`), menyusut menjadi `688` baris (3 state).
   - `DebtTab.tsx` (`3.460` baris) dipecah menjadi `DebtCreationFormCard.tsx` (mengisolasi 19 state formulir tambah utang agar tidak me-render ulang grafik/kalender), `DebtWhatIfSimulatorCard.tsx`, dan `DebtConfirmationModals.tsx`, menyusut menjadi `2.024` baris (`-1.436` baris).
   - `TransactionsTab.tsx` (`3.143` baris) dipecah menjadi `TransactionNaturalInputBar.tsx` (mengisolasi state input kalimat AI) dan `TransactionDebtLinkSection.tsx` (cicilan KPR/utang & pencairan utang baru), menyusut menjadi `2.578` baris (`-565` baris).
5. **Uji Kontrak HTTP Full-Stack Express + `src/api/*` Nyata & Uji Render Komponen Baru**:
   - Menambahkan `src/server/expressFullStackContract.test.ts` yang menyalakan server Express nyata di `127.0.0.1` dengan middleware produksi asli (`httpCompression`, header keamanan & CSP ketat, `sessionGuard`, `rbacMiddleware`, dan skema Zod `requestSchemas.ts`), lalu menjalankan panggilan HTTP nyata lewat `src/api/*` (login, `sync-revision`, CRUD transaksi, Zod `400`, konflik `409`, RBAC auditor `403`, pencabutan sesi `401`, dan logout tanpa mock `fetch`).
   - Memperluas `src/components/coreUiComponents.test.tsx` untuk memverifikasi render bersih seluruh 6 sub-komponen baru hasil dekomposisi Tahap 3.

### Pembaruan Penuntasan Tahap 2: Validasi Skema Zod, Sinkronisasi Proaktif, Isolasi Storage, & ESLint Ketat (23 Desember 2026)
1. **Validasi Skema Payload API dengan Zod (`src/server/requestSchemas.ts`)**:
   - Memasang validasi Zod terstruktur pada seluruh endpoint autentikasi (`authRoutes.ts`), query & CRUD transaksi (`transactionRoutes.ts`), serta seluruh koleksi & JSONB `POST /api/db/sync` (`syncRoutes.ts`: batas kedalaman pohon `masterCategories <= 8` dan `<= 1.000` node, validasi angka & format tanggal `netWorthSnapshots`, kurs positif `fxRates`, `quickAddPresets`, `categorizationRules`), dengan respons seragam `HTTP 400 VALIDATION_ERROR` sebelum menyentuh database.
   - Menambahkan unit test & integrasi HTTP di `src/server/requestSchemas.test.ts`.
2. **Pengecekan `syncRevision` Proaktif Saat Fokus / Kembali ke Tab**:
   - Menambahkan endpoint ringan `GET /api/db/sync-revision` di `src/server/syncRoutes.ts`, fungsi `fetchSyncRevisionPostgres()` di `src/apiClient.ts`, serta guard murni `src/utils/syncRevisionGuard.ts` (`shouldPollSyncRevision`, `evaluateRemoteRevisionCheck`) + unit test `syncRevisionGuard.test.ts`.
   - Menghubungkan listener `window.focus` & `document.visibilitychange` bertrottle (`15 detik`) di `usePostgresDebouncedSync.ts` dan `App.tsx` untuk memuat ulang data secara otomatis saat tidak ada perubahan lokal tertunda, atau memunculkan peringatan konflik lebih awal bila ada perubahan lokal yang belum tersimpan.
3. **Isolasi Penuh `localStorage` per `userId` & Pembersihan Logout**:
   - Memperbaiki kebocoran cache AI lintas akun di `src/utils/aiClientCache.ts` (kunci ber-scope `nw_ai_cache_v2:${userId}:${namespace}` + penghapusan otomatis kunci global lama `nw_ai_cache_v1:*`).
   - Menambahkan `src/utils/userStorageScope.ts` (`resolveUserStorageScope`, migrasi kunci `username` ke `userId`, dan `clearUserBrowserCaches` saat logout bersama pembersihan log interaksi klien serta salinan lokal `netWorthSnapshots`/`quickAddPresets` setelah tersimpan di PostgreSQL), diverifikasi penuh di `src/utils/aiClientCache.test.ts`.
4. **ESLint 9 Ketat, Nol Tipe `any`, Perbaikan Bug Hook, & Aksesibilitas Formulir/Modal**:
   - Memasang ESLint 9 (`eslint.config.js`: `@typescript-eslint/no-explicit-any: "error"`, `@typescript-eslint/no-unused-vars`, `react-hooks/rules-of-hooks`, `react-hooks/exhaustive-deps`, `jsx-a11y`) dan mengintegrasikannya ke `npm run lint` (`tsc --noEmit && eslint src server.ts`).
   - Menghapus **100% seluruh 85 pemakaian `any` eksplisit** di seluruh `src/` dan `server.ts`, memperbaiki bug nyata `react-hooks/rules-of-hooks` (`useMemo` setelah early return di `DebtPayoffTrendsChart.tsx`), menuntaskan seluruh 30 temuan `react-hooks/exhaustive-deps`, memperbaiki seluruh 36 interaksi keyboard/modal, dan mengasosiasikan `htmlFor`/`id` serta semantik `<span>` pada seluruh label formulir yang terdeteksi.
   - Menjalankan `npm audit fix --omit=dev` sehingga `npm audit --omit=dev --audit-level=high` bersih dengan **`0` kerentanan tinggi/kritis**.

### Pembaruan Penuntasan Tahap 1: Nol Sisa COA, Hardening Server, & Presisi Valas Roll-Forward (22 Desember 2026)
1. **Penghapusan Tuntas Seluruh Kode & UI COA**:
   - Memensiunkan dan menghapus 5 berkas COA warisan (`src/coaUtils.ts`, `src/utils/accountingLedger.ts`, `src/utils/accountingLedger.test.ts`, `src/utils/setupSheetReference.ts`, `src/utils/setupSheetReference.test.ts`; total pemangkasan >2.500 baris kode mati).
   - Memindahkan penyimpanan riwayat master ke `src/utils/masterChangeLog.ts` serta `scanLedgerAnomalies` dan `computeAdjustmentAccrualWindow` ke `src/utils/accountingEngine.ts`.
   - Menulis ulang `AccountingIntegrityModal.tsx` (-579 baris), `MasterCategoryCoaModals.tsx` (-500+ baris), `MasterCategoryManager.tsx`, `MasterDataAuditOptimizerPanel.tsx`, `MasterKprPresetsPanel.tsx`, `GlobalSearchModal.tsx`, `TransactionsTab.tsx`, `AccountsTab.tsx`, `DebtTab.tsx`, `FinanceIcons.tsx`, dan 10 komponen UI tersisa sehingga pemindaian label `COA`, `Chart of Accounts`, `Kode Perkiraan`, `Master COA`, dan `PSAK` di seluruh `src/**/*.tsx` menghasilkan **`0` temuan**.
   - Dampak ukuran bundel produksi: `App` turun `446 kB -> 401.00 kB`, `AccountingIntegrityModal` turun `84 kB -> 48.39 kB`, dan `MasterCategoryManager` turun `106 kB -> 66.34 kB`.
2. **Hardening `server.ts` (`src/server/httpCompression.ts`)**:
   - Menambahkan middleware kompresi HTTP Brotli/Gzip tanpa dependensi eksternal (`zlib`) untuk respons JSON/JS/CSS/HTML/SVG `>= 1024 byte`.
   - Mengetatkan CSP produksi ke `script-src 'self'` (menghapus `'unsafe-inline'` dari skrip) + `frame-ancestors 'none'`, menambahkan header `X-Frame-Options: DENY`, serta memasang `Cache-Control: public, max-age=31536000, immutable` untuk aset `/assets/*` (dengan `no-cache` untuk `index.html` dan `sw.js`).
3. **Presisi `fxRevaluationDelta` pada Net Worth Roll-Forward**:
   - Menambahkan field opsional `foreignCurrencyExposureIdr` & `fxSnapshotRates` pada `NetWorthSnapshot` (`portfolioValuationEngine.ts` + `useSavingsAndSnapshotHandlers.ts`), menghitung `fxRevaluationDelta` eksplisit di `auditNetWorthRollForward()`, dan menampilkannya di `IntegrityReport.tsx` agar perubahan kurs rekening valas tidak menimbulkan selisih palsu.

### Pembaruan Penguatan Arsitektur Sebelumnya (Sprint 1 sampai 3, 22 Desember 2026)
1. **Pembersihan Kode COA Mati (Sprint 1A)**: Menghapus pemanggilan `validateMasterIntegrityOnLoad` dan `scanCoaDuplicatesAndUnused` di `src/App.tsx`, menghentikan penulisan `coaDebitCode`/`coaCreditCode` di `src/hooks/useTransactionCreationHandler.ts`, membersihkan tab COA mati di `src/components/master/MasterCategoryManager.tsx`, serta menghapus berkas usang `D3CoaInteractiveTree.tsx` dan `MasterSetupSheetReferencePanel.tsx`.
2. **Audit Perubahan Kekayaan Bersih & Konsistensi Valas (Sprint 1B)**: Menambahkan `auditNetWorthRollForward()` dan `auditMultiCurrencyExposure()` di `src/utils/netWorthRollForwardAudit.ts` (diekspor ulang di `accountingEngine.ts`, disematkan di `calculateBalanceSheet` dan `IntegrityReport.tsx`) untuk mendeteksi perubahan saldo utang/dana darurat/dompet tanpa transaksi serta selisih kurs rekening valas dengan perbaikan 1 klik.
3. **Migrasi Snapshot & Preset Catat Cepat ke PostgreSQL (Sprint 1C)**: Menambahkan migrasi SQL `005` (`net_worth_snapshots`, `quick_add_presets` pada `user_master_configs`), menyinkronkannya lewat `GET/POST /api/db/sync` dan `syncDomainPlanner.ts`, memigrasikan data `localStorage` lama satu kali secara otomatis saat login, serta menampilkan preset kustom tersinkron di `QuickTransactionModal.tsx`.
4. **Penguatan CRUD Transaksi Inkremental (Sprint 2A)**: Mengekstrak perencana sinkronisasi transaksi tunggal ke `src/utils/incrementalSyncPlanner.ts`, melengkapi field lampiran struk (`receiptStorageKey`, `receiptStorageProvider`, `receiptType`) pada `POST/PATCH /api/db/transactions` & `apiClient.ts`, dan menambahkan unit test jalur inkremental vs fallback selektif.
5. **TypeScript Ketat & Pembersihan Kode Tak Terpakai (Sprint 2B)**: Mengaktifkan `"strict": true` dan `"noUnusedLocals": true` secara permanen di `tsconfig.json` dan memperbaiki seluruh temuan null-safety, formatter Recharts, serta impor/variabel mati di 26 berkas (termasuk penghapusan >215 baris kode mati di `DashboardTab.tsx`).
6. **URL Hash Routing & Dekomposisi State `App.tsx` (Sprint 3A)**: Menambahkan router hash bi-direksional `src/utils/appRouting.ts` (`#/tab`, `#/reports/<subtab>`) yang menjaga posisi halaman saat Refresh maupun tombol Back/Forward, serta mengekstrak state navigasi/modal ke `src/hooks/useAppNavigationAndModals.ts` dan state konfigurasi master ke `src/hooks/useMasterConfigState.ts`.
7. **Pengujian Komponen UI Inti & Pembaruan E2E (Sprint 3B)**: Memperluas `scripts/run-tests.mjs` agar mendukung `*.test.tsx`, menambahkan `src/components/coreUiComponents.test.tsx` (menguji render nyata `AccountsTab`, `ReportsTab` Neraca Saldo, `IntegrityReport`, `MasterCategoryManager`, dan `QuickTransactionModal`), serta menambah cek deep-link `#/reports/balance-sheet` pada `e2e/core-flows.spec.ts`.

> [!NOTE]
> **Batasan Profesional:** Laporan ini menilai arsitektur pembukuan, kebenaran rumus perhitungan, pengendalian internal aplikasi, dan kebersihan basis data pribadi/internal. Aplikasi maupun laporan ini **bukan** opini audit independen (KAP), bukan nasihat pajak/hukum resmi, dan tidak menggantikan verifikasi akuntan/konsultan pajak bersertifikat sebelum pelaporan SPT atau otoritas.

---

## 0. Ringkasan Eksekutif Refaktor v2.8 (22 Desember 2026): Penghapusan Ketergantungan COA & Penyatuan Seluruh Laporan

### Akar Masalah Arsitektur Sebelumnya (*Split-Brain* Kategori vs COA)
Sebelum v2.8, aplikasi memiliki dua sumber kebenaran sekaligus (**Kategori** vs **COA**):
- `calculateBalanceSheet()` memiliki dua cabang berbeda (cabang COA/jurnal vs cabang domain-native) sehingga angka Neraca, CFP, Dashboard, PDF, dan SPT berisiko berbeda.
- Kategori diikat oleh teks nama mentah (`tx.category`) alih-alih ID permanen (`categoryId`), sehingga *rename* kategori memecah histori laporan & anggaran.
- Laporan bulanan masih mencampur tag `[5810]`/`[4320]`/`[5970]`/`[5910]`/`[5950/5960]`, dan `fixFkConstraints()` di migrasi DB memiliki jalur destruktif lama.

### 6 Tahap Refaktor yang Diselesaikan & Diverifikasi
1. **Tahap 1: Persistensi Skema & API (`categoryId` + `financialImpact`)**:
   - Menambahkan migrasi SQL berversi `004` (`category_single_reference_columns`) di `src/server/versionedMigrations.ts` dan `src/server/schemaMigration.ts` (`transactions.category_id`, `transactions.financial_impact`, `budgets.category_id`, `recurring_transactions.category_id`, `savings_goals.category_id`, `user_master_configs.category_migration_version`, plus indeks `idx_tx_user_category_id` & `idx_budgets_user_category_id`).
   - Mengganti `fixFkConstraints()` agar **100% non-destruktif** (tidak pernah lagi menjalankan `DELETE FROM transactions`).
   - Menambahkan filter `?categoryId=` dan persistensi `categoryId`/`financialImpact` pada `transactionRoutes.ts` & `syncRoutes.ts`, memperbaiki delta akun kredit pada CRUD transaksi, dan menghapus penulisan jurnal COA inkremental (sambil menjaga baris historis DB lama tetap utuh lewat guard `hasJournalPayload`).
2. **Tahap 2: Mesin Migrasi Data Lama Idempoten (`src/utils/categoryMigrationEngine.ts`)**:
   - Membangun `CategorySystemRole`, `aliases`, `isArchived`, `stripLegacyCoaBracket()`, `WeakMap`-cached `buildCategoryLookupIndex()`, `resolveCategoryReference()`, `renameCategoryNode()` (menyimpan alias lama), dan `archiveCategoryNode()` di `src/categoryHierarchy.ts`.
   - Menjalankan `migrateWorkspaceToCategorySingleReference()` (`v1`, idempoten) secara otomatis di `src/App.tsx` pada setiap hidrasi PostgreSQL maupun pemulihan backup terenkripsi.
3. **Tahap 3: Pengikatan `categoryId` di Seluruh Alur Input & Master Manager**:
   - Seluruh hook input (`useTransactionCreationHandler`, `useBudgetAndEmergencyHandlers`, `useDebtAndKprHandlers`, `useInvestmentAndAssetHandlers`, `useAdjustingEntryHandlers`), `TransactionEditModal`, `transactionEditAndUndo`, `smartWorkflowEngine`, dan `MasterCategoryManager` (rename langsung + arsip non-destruktif tanpa pemilih COA) kini bekerja dengan `categoryId` sebagai kunci utama.
4. **Tahap 4: Penyatuan Mesin Perhitungan Tanpa COA**:
   - `calculateBalanceSheet()` (`accountingEngine.ts`): Menghapus cabang COA *split-brain*, menambahkan `calculatePendingReceivables()` & `calculateCustomerAdvancesLiability()`, dan mengevaluasi `isBalanced` lewat rekonsiliasi saldo dompet (`calculateAccountGLBalance`).
   - `calculateCategoryLedgerBalances()` (`categoryLedgerBalances.ts`): Menyediakan tabel **Neraca Saldo** klasik (Debit/Kredit dari Master Kategori dan posisi domain dengan `totalTrialDebit === totalTrialCredit`), rekap kategori, dan cek kesesuaian saldo rekening.
   - `monthlyIncomeSeriesEngine.ts`, `spendingBreakdown.ts`, `cashFlowSankey.ts`, `budgetBurnRateEngine.ts`: Dikelompokkan berdasarkan `categoryId` dengan tampilan nama *live* hasil rename, bebas tag `[xxxx]` COA, dan menyertakan penyesuaian bertanda (`financialImpact`).
5. **Tahap 5: Pembaruan 13 Laporan, Tutup Buku, Audit, Ekspor 8-Sheet, UI & AI**:
   - `AdjustingEntriesPanel` dan `MonthlyClosingAuditPanel` dipertahankan penuh dan diadaptasi 100% ke Kategori + Rekonsiliasi Dompet (tanpa COA `3200`/`4xxx`/`5xxx`).
   - `ReportsTab`: Menampilkan Neraca dua sisi, tabel Neraca Saldo (Debit/Kredit berbasis Master Kategori), tabel Cek Kesesuaian Saldo Rekening, dan banner peringatan saat `pgSyncMeta?.truncated` (`> 2.500` tx) dengan tombol Muat Semua Riwayat.
   - `HierarchicalPivotReport`: Menambahkan baris cadangan *Kategori Tambahan / Penyesuaian Lainnya* agar total footer selalu sama persis `Rp 0` dengan rincian baris.
   - `excelAndSptExporter.ts`: Ditingkatkan menjadi **Excel 8-Sheet** berbasis kategori (`Ringkasan Eksekutif`, `Transaksi` dengan `ID_Kategori` tanpa kolom COA, `Rekap Kategori`, `Rekonsiliasi Dompet`, `Neraca Keuangan`, `Portofolio & Aset`, `Utang & KPR`, `SPT {tahun} Harta Utang`), dan menyertakan Piutang `021` + Uang Muka `109` sehingga `spt.netHartaSpt === bs.equity`.
   - Perbaikan pasca-audit (22 Des 2026): Memperbaiki regresi rekonsiliasi saldo kartu kredit di `AccountsTab.tsx`, menghapus hitungan duplikat COA di lencana sidebar `App.tsx`, menghapus berkas yatim `DatabaseDiagnostics.tsx`, membersihkan >110 import mati, dan membersihkan jargon internal/sisa COA pada tampilan serta 15 berkas dokumentasi.
6. **Tahap 6: Uji Konsistensi Lintas Laporan & Dokumentasi**:
   - Menambahkan `src/utils/crossReportConsistency.test.ts` yang membuktikan secara otomatis: migrasi idempoten, kesamaan `Rp 0` antara Neraca, CFP, SPT, Category Ledger, PDF, Excel 8-Sheet, Tutup Buku, dan Laba-Rugi, propagasi *live rename* kategori dengan selisih total `Rp 0`, dan nol tag `[xxxx]` warisan.
   - Seluruh **15 berkas dokumentasi** (`README.md`, `DESIGN.md`, & `docs/*.md`) diselaraskan dengan arsitektur v2.8 dan dirapikan mengikuti aturan antislop-copywriting.

---

## 1. Ringkasan Eksekutif (Evolusi Audit v1 → v2.0 → v2.1 → v2.2)

Audit **v2.2 (5 Desember 2026)** menyelesaikan seluruh perbaikan perhitungan mendalam yang ditemukan di lintas modul, memverifikasi kesesuaian **46/46 kode COA** antara `src/coaUtils.ts` dan database **Neon PostgreSQL**, membersihkan seluruh data uji/lama di database agar siap dipakai dari kondisi bersih (*clean production slate*), serta menata ulang seluruh dokumentasi proyek.

| Area | v2.0 (3 Des) | v2.1 (4 Des) | v2.2 (5 Des 2026) | Status Terverifikasi |
| :--- | :---: | :---: | :---: | :--- |
| **Akuntansi Double-Entry & 46 COA** | Baik (66 test) | Teruji (105 test) | **Terkonsolidasi (124/124 test)** | **46/46 COA** sinkron 100% di PostgreSQL (`exactMatch: true`); auto-upgrade label legacy `1500`/`1590`; COA Kas Kecil disatukan ke **`1110`**; COA unmapped otomatis terdaftar di Neraca; `receiptType`, KPR overpayment guard, paired transfer atomic delete, & reversal sync selesai. |
| **Investasi & Emas Dual-Pricing** | Dasar | Belum MTM | **Paket A + Dual-Pricing Emas** | **MTM (`1580`/`3300 OCI`)** + biaya broker (`5910`) + **Emas Dual-Pricing** (Harga Beli untuk Avg Price vs Buyback untuk valuasi/gain NRV, Spread & BEP) + perbaikan re-buy dari 0 unit, `NaN` ekspor, backdated price history, & D3 ROI bebas fluktuasi sintetis. |
| **Utang, KPR, Anggaran, Pajak & Zakat** | Parsial | Parsial | **Akurat & Aktuaria** | Preset pinjaman (SPinjam/Kredivo) Day-0 GL **selaras `Rp 0` delta** (pokok + companion fee `5910`); IRR aktuaria KPR flat (`solveFlatToEffectiveApr`); perbaikan floor 0,5% refinancing KPR 15 thn; guard amortisasi negatif; Zakat Mal neto utang jatuh tempo & Zakat Profesi BAZNAS `85g/12` + Qiyas `522kg`; PPh progressive/4320. |
| **UX Personal & Tutup Buku 7-Pilar** | 6 Celah | AC1-AC6 Selesai | **Paket B + C + Gate Ketat** | **Mode Personal (Ringkas)** vs **Usaha / Audit Lengkap**; tutup buku historis *as-of* mencakup rollback investasi & utang sebelum menyusun Neraca Saldo; perbaikan gate Day Book (anti-cancelling variance), TDS (anti-double-count lintas bulan), & Party Recon (`allDone`). |
| **Kebersihan Database Neon PostgreSQL** | Data Uji Campur | 4 User / 2 COA Usang | **100% Bersih & Siap Pakai** | 3 user uji/stub dihapus; 20 tabel operasional bersih (`0` baris lama); `user-ariesd` (`ariesD`) dipertahankan utuh (password hash aman) dengan 3 rekening awal `Rp 0` (`1100`/`1200`/`1300`) + 46/46 COA terbaru. |
| **Keamanan & Kepatuhan UU PDP** | Membaik | Kuat (0 Critical) | **Kuat (0 Critical)** | Cookie `nw_session` HMAC-SHA256 `HttpOnly`, `scrypt` asinkron, isolasi tenant ketat, Period Lock `422`, `syncRevision` `409`, `DELETE /api/db/me`, Strict CSP + HSTS. |
| **Performa & Analitik Pra-Komersial** | Tertunda | Tertunda | **Backlog Terukur** | Code-splitting `React.lazy` (**W1**), CI GitHub Actions (**W4**), dan tracking plan ([ANALYTICS_TRACKING_PLAN.md](./ANALYTICS_TRACKING_PLAN.md)) tetap di backlog pra-komersial. |

---

## 2. Daftar Lengkap Temuan & Perbaikan Perhitungan Audit v2.2 (5 Desember 2026)

### 2.1 Buku Besar Double-Entry, COA & Integritas Mutasi (`App.tsx`, `accountingEngine.ts`, `accountingLedger.ts`, `coaUtils.ts`)
1. **`receiptType` terbuang di `handleAddTransaction` (`App.tsx`)**: Kini dipertahankan penuh sehingga penerimaan piutang (`1150`), uang muka (`2190`), pencairan pinjaman (`2300`), dan injeksi modal (`3100`) tidak lagi salah diakui sebagai pendapatan Laba-Rugi `4xxx` (SOP Trap #1).
2. **Celah Overpayment KPR / Pinjaman (`App.tsx`)**: Validasi overpayment kini memeriksa `normalizedAmount - interestExpenseAmount > matchedDebt.balance + 0.01`, mencegah liabilitas GL `2310` menjadi negatif saat pembayaran melebihi sisa pokok.
3. **Penghapusan Satu Sisi Transfer Berpasangan (`App.tsx`)**: Menghapus `Mutasi Keluar` atau `Mutasi Masuk` yang berpasangan (`linkedAccountId`) kini otomatis menghapus & membalikkan sisi pasangannya secara atomik, menjaga saldo rekening dan GL tetap identik.
4. **Sinkronisasi Jurnal Pembalik (`handleReverseAdjustingEntry`, `App.tsx`)**: Membalikkan `fixed_asset_depreciation` kini turut menghapus `manualAdjustments` & memulihkan `rateEffectiveDate` aset tetap; membalikkan `reconciliation` terkonfirmasi turut membalikkan saldo rekening terkait.
5. **Sinkronisasi `subledger_posting` & Reversal Lintas Periode (`accountingEngine.ts`, `App.tsx`, `monthlyClosingAudit.ts`)**: Entri `subledger_posting` (4xxx/5xxx) dan pembalikannya kini terhitung di Laba-Rugi; penghapusan `Math.max(0, ...)` pada `nonCashDepreciation`/`nonCashAccruedInterest` mencegah akumulasi beban berlebih pada reversal lintas bulan.
6. **Neraca GL & Arus Kas (`accountingEngine.ts`, `exportFinancialReports.ts`, `ReportsTab.tsx`)**:
   - `calculateBalanceSheet` otomatis mendaftarkan kode COA pada `journalLines` yang belum ada di `coaList` kustom agar `isBalanced` tidak pernah gagal secara keliru, serta memisahkan `receivablesAssets` (`1150`), `otherAssets`, dan `otherCurrentLiabilities` (`2150`/`2190`) dari `activeDebtsBalance`.
   - `calculateCashFlowStatement` kini memasukkan `receivable_collection` dan `customer_advance` ke `operatingInflows` (PSAK 2 / IAS 7) serta mengekspor `equityInflows` pada UI & CSV.
   - `exportFinancialReports.ts` kini menyertakan `investmentSellFees` (`5910`), `nonCashDepreciation`, dan `nonCashAccruedInterest` agar ekspor PDF/CSV Laba-Rugi 100% cocok dengan `LaporanLabaRugi`.
7. **Unifikasi Kode COA (`coaUtils.ts`, `cashFlowSankey.ts`, `categoryHierarchy.ts`, `PettyCashRegisterPanel.tsx`, `schema.ts`, `api.ts`)**:
   - Default Kas Kecil disatukan dari `'1001 - Kas Kecil'` → **`'1110 - Kas Kecil'`** (selaras COA `1110` & DB `ALTER TABLE`).
   - `cashFlowSankey.ts` diperbaiki dari kode tidak valid `'1120'` → `'1200'`.
   - Fallback `coaUtils.ts` diperbaiki dari `'1000'` → `'1100'`, dan kategori `'Penjualan Investasi'` di `categoryHierarchy.ts` diselaraskan dari `'4300'` → `'4320'`.
   - `mergeMissingDefaultCoas` & `synchronizeAccountsAndCOA` kini melengkapi seluruh **46 COA** dan otomatis memperbarui label sistem legacy `1500` & `1590` tanpa menimpa nama kustom pengguna.

### 2.2 Investasi & Emas Dual-Pricing (`goldPricing.ts`, `InvestmentTab.tsx`, `InvestmentRoiD3Chart.tsx`, `InvestmentGoalSection.tsx`, `PriceHistoryModal.tsx`, `exportInvestment.ts`, `TransactionsTab.tsx`)
1. **Single Source of Truth Valuasi Buyback (`getInvestmentEffectiveMarketValue`)**: Dipakai konsisten di `accountingEngine.ts`, `accountingLedger.ts` (MTM `1580`/`3300`), `InvestmentTab`, `InvestmentRoiD3Chart`, `InvestmentGoalSection`, `ZakatCalculatorCard`, dan `exportFinancialReports`.
2. **Re-buy Emas Setelah Terjual Habis (`goldPricing.ts`)**: Pembelian ulang dari `quantity === 0` tidak lagi memakai harga buyback usang dari kepemilikan lama.
3. **Oversell Guard, Full-Liquidation Cost Basis & Fee Sync (`App.tsx`, `TransactionsTab.tsx`)**: Mencegah penjualan melebihi unit dimiliki, menghabiskan tepat 100% `initialCapital` saat likuidasi penuh (nol residu Rp 2 di COA `1500`), menjaga `buyUnitPrice` pada riwayat harga di hari sama, menyertakan fee jual saat sinkronisasi unit/harga di form, dan menghapus log `ph-buy-*`/`ph-sell-*` saat transaksi dihapus.
4. **Aset Habis (`0 Unit`), `NaN` Ekspor & Riwayat Harga Mundur (`InvestmentTab.tsx`, `exportInvestment.ts`, `PriceHistoryModal.tsx`)**: Menghilangkan tampilan palsu `1 Gram` untuk aset terjual habis, mencegah `0/0 = NaN` pada CSV/PDF, dan menjaga agar input riwayat harga mundur (*backdated*) tidak menimpa valuasi berjalan hari ini.
5. **Grafik ROI D3 & Target Investasi (`InvestmentRoiD3Chart.tsx`, `InvestmentGoalSection.tsx`)**: Mengecualikan hasil jual investasi (`linkedInvestmentAction === 'sell'` maupun kategori `'Penjualan Investasi'`) agar tidak terhitung sebagai dividen, menyertakan dividen sebelum jendela 6/12 bulan, memperbaiki prefix `+-8.5%`, menangani imbal hasil negatif secara eksak pada kalkulasi durasi, serta mengganti tombol manual `+ Top Up` yang tidak berefek pada target tertaut aset menjadi indikator *Sinkron Aset*.

### 2.3 Utang, KPR, Anggaran, Likuiditas, Pajak & Zakat
1. **Preset Pinjaman Day-0 GL Reconciliation (`DebtTab.tsx`, `App.tsx`)**: Menyimpan pokok pinjaman asli (`loanPrincipal`) sebagai `debt.balance` (bukan `principal + futureInterest`) dan otomatis memposting transaksi pendamping `direct_expense` (`Dr 5910 / Cr 2300`) untuk biaya admin potong plafon sehingga selisih GL Hari ke-0 sama dengan `Rp 0` dan bunga tidak lagi dihitung ganda di simulator.
2. **Konversi Bunga Flat → Efektif IRR Aktuaria (`debtStrategyAnalytics.ts`, `KprAmortizationChart.tsx`)**: Menyatukan kedua modul melalui `solveFlatToEffectiveApr()` berbasis biseksi IRR bulanan eksak (mis. 6,5% flat 10 thn = `10,96%` efektif, bukan `12,03%` / `12,89%`), plus pembersihan sisa pembulatan bulan terakhir pada skema flat dan dukungan `fixedYears === 0`.
3. **Refinancing KPR & Simulator Pelunasan (`debtRefinancing.ts`, `debtAlternativeAndDti.ts`, `debtAcceleration.ts`, `debtPayoffTrends.ts`, `debtProgressAndMilestones.ts`)**:
   - Menghapus lantai pokok paksa `0,5%/bln` di `debtRefinancing.ts` yang sebelumnya memangkas KPR 15 tahun menjadi 157 bulan dan mengurangi estimasi penghematan hingga Rp 84,5 jt; mencegah fallback benchmark lintas-bucket.
   - Guard amortisasi negatif pada simulator utang (mencegah ledakan bunga miliaran ketika `minPayment <= bunga bulanan`), memperbaiki DTI Bulan ke-1 menjadi `0,0%` saat windfall lunas 100%, tidak menghitung pelunasan lump-sum sekali bayar sebagai cicilan bulanan rutin, memperbaiki jangkar awal `debtPayoffTrends` saat transaksi pertama adalah pembuatan pinjaman, dan memperbaiki filter kredit `tx.type === 'income'` serta milestone `safeMonths >= 0`.
4. **Anggaran, Likuiditas, Dashboard & Laba-Rugi (`BudgetTab.tsx`, `BudgetRebalancingCard.tsx`, `LiquidityProjectionCard.tsx`, `DashboardTab.tsx`, `LaporanLabaRugi.tsx`, `CashBankTrend6MonthsCard.tsx`, `FinancialHealthRatios.tsx`, `DashboardFinancialHealthPanel.tsx`)**:
   - Memperbaiki label terbalik target tabungan/investasi di `BudgetTab` & mengecualikan goal dari peringatan overbudget di `BudgetRebalancingCard` & `DashboardTab`.
   - Memperbaiki kontradiksi `currentLiabilities === 0` (`5.00x` vs `0.00x`) dan penghapusan pengurangan ganda transfer Dana Darurat di `LiquidityProjectionCard`, serta menghilangkan *magic sentinel* `99` dengan flag eksplisit `isLiquidityInfinite`.
   - Menormalisasi seluruh tanggal di `DashboardTab`, `cashBankTrend.ts`, `accountingEngine.ts` (bebas pergeseran UTC), menyelaraskan sel harian kalender dengan header bulanan, memperbaiki jatuh tempo lintas bulan (`dueDay` akhir/awal bulan), memisahkan `income` vs `expense` pada grafik kategori `LaporanLabaRugi`, dan menghitung porsi komposisi kas/bank/e-wallet berbasis saldo positif.
5. **Pajak PPh & Zakat (`TaxCalculatorCard.tsx`, `ZakatCalculatorCard.tsx`)**:
   - `TaxCalculatorCard`: Menghormati `investmentTaxTreatment === 'progressive'` agar tidak terbuang dari PPh 21/OP, dan mencatat keuntungan pelepasan investasi (`4320`) ke ringkasan PPh Final/Dikecualikan.
   - `ZakatCalculatorCard`: Memperbaiki bug nisab Zakat Profesi 12× terlalu rendah (`653/12 = 54,4 kg` → opsi resmi **BAZNAS RI `85g Emas / 12`** dan **Qiyas `522 Kg Beras / bulan`**), mengurangi utang jangka pendek jatuh tempo (`CC/PayLater`) pada Zakat Mal, dan menyinkronkan harga emas portofolio pasca hidrasi asinkron.
6. **Tutup Buku 7-Pilar (`monthlyClosingAudit.ts`, `dayBookAndTds.ts`, `partyAndPettyCash.ts`)**:
   - `cashFlowPosition` tutup buku kini langsung memakai `calculateCashFlowStatement().netCashChange` (bebas penghitungan ganda CC & pencairan non-kas).
   - Snapshot historis *as-of `periodEnd`* kini merekonstruksi akun, utang, dan investasi **sebelum** menyusun Neraca Saldo (mencegah entri *opening* fiktif dari transaksi pasca-periode).
   - Gate Day Book mendeteksi selisih per-buku (anti-saling-hapus `-100rb/+100rb`), gate TDS menyaring ketat per `taxPeriod` & memblokir status `Pending`, gate Party Recon memblokir jika `!allDone` meskipun selisih default `0`, dan Kas Kecil menjaga saldo carry-forward pada bulan kosong serta memakai tanggal lokal.

---

## 3. Verifikasi Sinkronisasi COA (`src/coaUtils.ts` ↔ Neon PostgreSQL) & Pembersihan Database

### 3.1 Hasil Audit COA Sebelum & Sesudah Sinkronisasi
- **Kode sumber ([src/coaUtils.ts](file:///c:/Users/BPBJAP/Documents/data/keuangan-pribadi/src/coaUtils.ts))**: **46 kode COA** (`1100` s.d. `5970`).
- **Temuan awal di Neon PostgreSQL**:
  - Hanya `user-ariesd` yang memiliki baris `user_master_configs` (3 akun uji lain memiliki `0` baris).
  - Pada `user-ariesd`, seluruh 46 kode hadir namun **2 nama COA sistem usang** (pra-Paket A): `1500` (*"Portofolio Investasi (Saham/Emas/Reksadana)"*) dan `1590` (*"Akumulasi Penyesuaian Nilai Investasi"*).
  - Default kolom SQL `petty_cash_entries.ledger_account` masih `'1001 - Kas Kecil'`.
- **Hasil Pasca-Sinkronisasi (Terverifikasi Langsung di Neon PostgreSQL)**:
  - `codeCoaCount: 46` · `dbCoaCount: 46` · `missingInDb: []` · `mismatchedFields: []` · **`exactMatch: true`** · `syncRevision: 1`.
  - Default kolom `petty_cash_entries.ledger_account` dimigrasi ke **`'1110 - Kas Kecil'`**.

### 3.2 Log Pembersihan Database Produksi (5 Desember 2026)
Pembersihan dilakukan secara transaksional (`BEGIN ... COMMIT`) untuk menghapus seluruh data uji/lama tanpa menyentuh kredensial login aktif pengguna utama (`user-ariesd` / `ariesD`):

| Tabel PostgreSQL (23 Tabel) | Sebelum Pembersihan | Sesudah Pembersihan | Keterangan |
| :--- | :---: | :---: | :--- |
| `users` | `4` | **`1`** | Dipertahankan: `user-ariesd` (`ariesD`, `password_hash` scrypt aman). Dihapus: `user-verify-neon-test`, `user-local-aries`, `user-1792066103908`. |
| `accounts` | `6` *(saldo uji negatif)* | **`3`** *(bersih `Rp 0`)* | `Dompet Tunai [1100]`, `Rekening Bank Utama [1200]`, `Dompet Digital (E-Wallet) [1300]` (`opening_date: 2026-12-05`). |
| `user_master_configs` | `1` *(2 COA usang)* | **`1`** *(46/46 COA identik)* | Sinkron penuh: 46 COA, Kategori Hierarkis, Preset & Mapping KPR, Katalog Referensi, `sync_revision = 1`. |
| `emergency_fund_configs` | `4` | **`1`** | Konfigurasi bersih `user-ariesd` (`monthly_expense = 0`). |
| `transactions` | `5` | **`0`** | Seluruh transaksi uji/demo dibersihkan. |
| `journal_entries` / `journal_lines` | `3` / `18` | **`0` / `0`** | Buku besar bersih siap pembukuan baru. |
| `investments` / `investment_price_history` | `2` / `2` | **`0` / `0`** | Portofolio uji dibersihkan. |
| `budgets` | `18` | **`0`** | Anggaran uji dibersihkan. |
| `debts` / `debt_payments` | `1` / `1` | **`0` / `0`** | Utang uji dibersihkan. |
| `recurring_transactions` | `3` | **`0`** | Jadwal rutin demo dibersihkan. |
| `savings_goals` / `emergency_fund_transactions` | `5` / `1` | **`0` / `0`** | Target & mutasi uji dibersihkan. |
| `fixed_assets` + 7 tabel Tutup Buku & Audit Hub | `0` | **`0`** | Siap operasional bersih. |

---

## 4. Roadmap Tahap Berikutnya (Pra-Peluncuran Publik / Skalabilitas)

1. **Ruang Lingkup Inti (Pembukuan Personal PSAK)**: Nusantara Wealth difokuskan 100% pada **manajemen keuangan pribadi & pembukuan personal** (bukan ERP UMKM/multi-entitas bisnis). Modul perusahaan seperti multi-entitas bisnis (`personal` vs `business`), payroll massal karyawan, faktur e-Faktur PPN B2B, dan inventori SKU sengaja **tidak** dimasukkan agar integritas saldo & pengalaman pengguna pribadi tetap bersih.
2. **Kesiapan Komersial**: Implementasi [ANALYTICS_TRACKING_PLAN.md](./ANALYTICS_TRACKING_PLAN.md) (server-side events + persetujuan UU PDP), pengiriman email reset password nyata (Resend/SES), serta manajemen *entitlement* & kuota AI per paket.
3. **Pengujian E2E Nyata (Tahap Lanjutan)**: Pengujian browser E2E hanya akan ditambahkan kembali setelah lingkungan database & server uji penuh siap (tanpa mock palsu).

---

## 5. Log Verifikasi Penuh & Pembaruan Audit v2.3 (10 Desember 2026)

### 5.1 Unifikasi Kategori + Master COA (Menghilangkan Pilihan Ganda saat Input)
- **Masalah yang ditemukan pada kode sebelumnya:**
  1. `getCategoriesByType` & `masterCoaCategoryAutosuggestions` di [src/components/transactions/TransactionsTab.tsx](file:///c:/Users/BPBJAP/Documents/data/keuangan-pribadi/src/components/transactions/TransactionsTab.tsx) mencampur **3 sumber berbeda** ke satu dropdown: nama akun buku besar mentah `storedCoaList` (mis. `[COA 5100] Beban Makanan & Minuman`, `5960 Beban Penyusutan Aset Tetap`, `1580 Penyesuaian Nilai Wajar`), *container* `group`/`subgroup` (mis. `Kebutuhan Pribadi`), dan daun kategori (`Makanan`). Akibatnya pengguna bingung memilih antara COA vs Kategori, dan pemilihan nama yang berbeda memecah realisasi anggaran di `BudgetTab`.
- **Perbaikan v2.3:**
  1. Menambahkan `getUnifiedCategoryOptionsForType` dan `groupUnifiedCategoryOptions` pada [src/categoryHierarchy.ts](file:///c:/Users/BPBJAP/Documents/data/keuangan-pribadi/src/categoryHierarchy.ts) sebagai sumber tunggal terstruktur (*single unified catalog*) yang hanya menampilkan daun kategori sesuai tipe transaksi (`type === 'item'`, plus kategori riwayat/anggaran kustom pengguna agar kompatibel ke belakang), serta fallback alias `'Cryptocurrency'`, `'Bisnis Riil'`, dan `'Lainnya'` di `inferFallbackCoaCode`.
  2. Memperbarui dropdown transaksi, banner rekomendasi AI/kata kunci, chip terpopuler, dan modal transaksi rutin pada [src/components/transactions/TransactionsTab.tsx](file:///c:/Users/BPBJAP/Documents/data/keuangan-pribadi/src/components/transactions/TransactionsTab.tsx) untuk memakai **1 pilihan kategori terkelompok (`<optgroup>`)** dengan indikator otomatis *read-only* **Pemetaan Akuntansi Otomatis (`[COA xxxx] Nama Akun COA · Laba-Rugi/Neraca`)**.
  3. Memperbarui label navigasi di [src/components/master/MasterCategoryManager.tsx](file:///c:/Users/BPBJAP/Documents/data/keuangan-pribadi/src/components/master/MasterCategoryManager.tsx) menjadi **`Master Kategori & COA`** dan **`Akun Rekening & Kode COA (Lanjutan)`**, serta memperbaiki penghitungan `linkedCount` agar *case-insensitive*.

### 5.2 Audit Ulang Perhitungan: Aturan Akuntansi vs Personal Finance
- **Perbaikan tambahan yang ditemukan pada audit v2.3:**
  1. **[src/components/reports/HierarchicalPivotReport.tsx](file:///c:/Users/BPBJAP/Documents/data/keuangan-pribadi/src/components/reports/HierarchicalPivotReport.tsx)**: Memperbaiki *early return* pada `debt_principal_pay` dengan `linkedKprBreakdown` yang sebelumnya hanya membukukan `interestPart` ke `Beban Bunga KPR` namun menghilangkan porsi pokok (`principalPart`) dari baris kategori liabilitas (`Pembayaran Pokok KPR` / `Pelunasan Pokok Pinjaman / KTA`); menormalisasi nominal dengan `normalizeAbsAmount`; menormalisasi tanggal melalui `normalizeLedgerDateYYYYMMDD`; dan mengecualikan entri `year_end_closing`.
  2. **[src/components/budget/BudgetTab.tsx](file:///c:/Users/BPBJAP/Documents/data/keuangan-pribadi/src/components/budget/BudgetTab.tsx)**: Menambahkan `.trim()` sebelum pembandingan kategori *case-insensitive*.
- **Keselarasan Aturan Akuntansi vs Personal Finance (Terverifikasi):**
  - **Aturan Akuntansi (Double-Entry / Akrual / PSAK 1 & 2):** Jurnal berimbang (`debit == credit`), persamaan Neraca `Aset = Liabilitas + Ekuitas`, penyesuaian MTM `1580`/`3300 (OCI)` terpisah dari realisasi `4320`/`5970`, pemisahan pokok utang `2310` vs beban bunga `5810`, pengecualian transfer internal & pencairan utang dari Laba-Rugi operasional, serta gerbang Tutup Buku 7-Pilar + Period Lock `422`.
  - **Aturan Personal Finance Indonesia:** Rasio CFP (DTI `<= 30%`, Rasio Tabungan & Investasi `>= 20%`, Dana Darurat `3–6+ bln`, Rasio Likuiditas `>= 1,5x`), Investasi Emas Dual-Pricing (Harga Beli untuk Avg Cost Basis vs Harga Buyback untuk nilai likuidasi NRV/Zakat), Pajak PPh 21 Karyawan & Pekerja Bebas NPPN 50% Pasal 17 (pembulatan PKP ribuan penuh, mengecualikan hasil investasi final `4300`/`4320` kecuali ditandai `progressive`), dan Zakat Mal `85g emas` neto utang jatuh tempo / Zakat Profesi BAZNAS `85g/12` & Qiyas `522kg` beras.

### 5.3 Evaluasi Jujur Ruang Lingkup Pembukuan Personal
*(Memisahkan fakta teknis yang terverifikasi di kode vs batas ruang lingkup personal)*
- **Didukung Penuh (Fakta Kode):** Pembukuan *double-entry* 46 COA, Mode Ringkas (Personal) dengan modal Catat Cepat global (`QuickTransactionModal`) vs Mode Akuntansi Lengkap, Laba-Rugi, Neraca, Arus Kas (PSAK-aligned), Pivot Hierarki, *Bank/Credit/Debt/KPR Reconciliation*, Investasi Emas Dual-Pricing + MTM OCI, Kalkulator PPh Pribadi & Zakat Indonesia, Tutup Buku Periodik (`monthly_closing_statements`) + Period Lock `422` + Arsip Dokumen (`source_document_filings`) + Daftar Audit (`audit_preparation_items`), Isolasi Multi-User PostgreSQL (**20 tabel aktif** dengan **batch diff-based UPSERT** di seluruh 15 domain sinkronisasi) + HMAC-SHA256 `HttpOnly` + CSRF + RBAC server-side + enkripsi field opsional + *audit log*, code-splitting `React.lazy`, dan suite pengujian unit + integrasi HTTP end-to-end.
- **Di Luar Ruang Lingkup Pribadi (Sengaja Dinonaktifkan):** Fitur perusahaan/UMKM (PPh Final UMKM, Day Book komersial, TDS korporat, Party Ledger vendor B2B, Kas Kecil perusahaan, multi-entitas/konsolidasi, inventori SKU FIFO/WAC, slip gaji massal karyawan, dan e-Faktur PPN B2B).
- **Roadmap Tahap Lanjutan:** Pengiriman email reset password transaksional (Resend/SES), pipeline CI otomatis GitHub Actions, serta uji penetrasi eksternal pihak ketiga sebelum peluncuran komersial publik.

### 5.4 Log Eksekusi Verifikasi v2.3 (10 Desember 2026)
- `npm run lint` (`tsc --noEmit`): Lulus (0 error).
- `npm test` (18 berkas test, 13 suites, termasuk test baru unifikasi Kategori+COA di `masterDataAudit.test.ts`): Lulus (125 lulus, 0 gagal, 0 dilewati).
- `npm run build`: Lulus (`exit 0`, `vite v6.4.6` 3100 modul `12.08s` + `dist/server.cjs` `350.3 kB`).

---

## 6. Audit UX, Anti-Duplikasi UI & Penyelarasan Keputusan Finansial v2.4 (11 Desember 2026)

### 6.1 Pembersihan Tampilan Membingungkan, Kebocoran Istilah Akuntansi & Desinkronisasi UI
1. **Perbaikan Istilah & Pemisahan Mode Personal vs Usaha/Audit (`App.tsx`, `ReportsTab.tsx`, `DashboardTab.tsx`, `IntegrityReport.tsx`)**:
   - Memperbaiki typo **`PSAR / GAAP`** -> **`Standar PSAK`** pada header utama `App.tsx` dan `ReportsTab.tsx`.
   - Meneruskan `uiMode={appUiMode}` secara penuh ke `<DashboardTab />` & `<AiAnalysisTab />` serta menyesuaikan label sidebar (`Transaksi & Mutasi`, `Master Kategori`) di mode Personal; menyembunyikan kode akuntansi teknis (`Dr 5960 / Cr 1690`, `Posting Jurnal Non-Kas`, `Jurnal Penyesuaian (Non-Kas)`) dari mode Personal; merapikan label filter `Master COA/Kategori` -> `Kategori Transaksi` di `IntegrityReport.tsx`.
   - Menghapus bug teks ganda **`Rp Rp `** pada `AiAnalysisTab.tsx` dan `WhatIfSavingsSimulator.tsx`.
2. **Penyelarasan Label, Status & Sinkronisasi Antar Kartu**:
   - **`DashboardFinancialHealthPanel` vs `FinancialHealthRatios`**: Menyamakan seluruh badge status (`Ideal`, `Waspada`, `Kritis` / `Kurang`).
   - **`Indikator Target Dana Darurat` (`DashboardTab`)**: Tidak lagi bentrok `"Belum Diatur"` vs `"2.5 Bulan Terpenuhi"`, karena otomatis menampilkan status `Target Belum Diatur` atau badge `Estimasi · X.X Bln` bila belum dikunci di menu Dana Darurat.
   - **`DebtTab` Simulator & `LoanBalanceTrendChart`**: Menyinkronkan `LoanBalanceTrendChart` langsung dengan `accelerationExtraPayment` agar grafik proyeksi saldo pinjaman konsisten dengan `DebtAccelerationDashboard` & `DebtPayoffCalendar`.
   - **`AccountsTab` ("Sinkron Manual COA")**: Kini benar-benar menyimpan kode COA yang diperbaiki ke state `accounts` (`onUpdateAccounts`) memakai `coaList` aktif.
   - **`BudgetRebalancingCard`**: Kini menyinkronkan `targetYm` saat `selectedMonth` berubah di `BudgetTab`, serta ikut menampilkan `saving` & `investment` saat filter `'all'` dipilih.

### 6.2 Penyelarasan Aturan Akuntansi & Kalkulasi Pengambilan Keputusan
1. **Single Operating Expense Helper (`getOperatingExpenseDetail` di `accountingEngine.ts`)**:
   - Memastikan beban operasional di **Dashboard Donut, Cash Flow Forecast, Weekly Priorities, AI Insights, Goal Tracker, Budget Projection, AI Debt Deep Panel, & Server AI Fallbacks** secara seragam menyertakan: `operating_expense`, bunga KPR/pinjaman (`linkedKprBreakdown.interestPart`, **tanpa** pokok), `debt_proceeds` `direct_expense`, biaya/pajak jual investasi (`investmentFeeOrTax`), serta rekonsiliasi terkonfirmasi.
2. **Akurasi Pengambilan Keputusan (`calculateWeeklyFinancialPriorities`, `calculateCFPFinancialHealthRatios`, `aiInsightsAndGoals.ts`, `budgetProjection.ts`)**:
   - **`calculateWeeklyFinancialPriorities`**: Mengukur DTI dengan standar **CFP `> 30%`** (bukan `35%`) dan fallback 3 bulan aktif bila awal bulan belum gajian, memakai `emergencyConfig` bila diatur, mengurangkan kewajiban cicilan dari surplus bulanan, serta memblokir saran investasikan kas menganggur bila dana darurat belum cukup atau DTI `> 30%`.
   - **`calculateCFPFinancialHealthRatios`**: Menambahkan fallback `effectiveMonthlyIncome` pada pembagi `savingsRatio` saat awal bulan sebelum gajian (`monthlyIncome === 0 && monthlySavingsAndInvest > 0`).
   - **`buildGoalTrackerEvaluation` & `buildBudgetProjectionBaseline`**: Mengganti pembagi konstan `/ 3` menjadi pembagi berbasis **bulan aktif** dalam jendela 3 bulan agar pengguna baru tidak terpotong menjadi 33%; berhenti menganggap `CategoryBudget.limit` atau target bulanan sebagai kecepatan menabung *aktual*; dan mengurangkan kewajiban cicilan dari `avgMonthlyFreeSurplus`.
   - **`CashFlowProjectionCard`, `DashboardTab.cashFlowForecast`, `WhatIfSavingsSimulator`, `LiquidityProjectionCard`**: Menghapus pencampuran kartu kredit non-tunai pada arus kas tunai, menghilangkan penghitungan ganda utang/cicilan rutin, memperbaiki batas belanja harian aman (`safeDailySpendingNextMonth`), menampilkan defisit proyeksi apa adanya tanpa pemotongan `Math.max(0, ...)`, menghentikan fabrikasi pendapatan `1.3x` di What-If simulator, serta menyelaraskan baris Base `m = 0` di `LiquidityProjectionCard`.
3. **Konsistensi Emas Dual-Pricing, Neraca & Audit Integritas (`DashboardTab`, `ReportsTab`, `BalanceSheetLiabilitiesModule`, `exportFinancialReports.ts`, `InvestmentTab`, `InvestmentGoalSection`, `AIDiversificationModal`, `AccountingIntegrityModal`, `IntegrityReport`, `AiLedgerReconciliation`, `BudgetTab`)**:
   - Seluruh modul portofolio, modal Neraca Dashboard, tabel & CSV Neraca, dan target investasi kini memakai `getInvestmentEffectiveMarketValue` (**Harga Buyback** untuk emas).
   - Tabel & CSV Neraca kini menampilkan `receivablesAssets` (`1150`), `otherAssets`, dan `otherCurrentLiabilities` (`2150`/`2190`) sehingga sub-total selalu menjumlah ke Grand Total; CSV/PDF Laba-Rugi mendukung nilai reversal bertanda & `subledger_posting` (`4xxx`/`5xxx`).
   - Kalender Harian `DashboardTab` kini menjumlahkan persis sama antara Header & Sel Harian; `AccountingIntegrityModal` tidak lagi membagi akun likuid dengan total rekening termasuk kredit; bulk fix COA `IntegrityReport` memetakan Kartu Kredit/PayLater ke `Liability` (`2100`/`2200`); `BudgetTab` & `ReportsTab` mengeluarkan pelunasan pokok utang dari beban konsumtif serta mengecualikan penjualan investasi dari realisasi target investasi.

### 6.3 Verifikasi Eksekusi Akhir v2.4 (11 Desember 2026)
- `npm run lint` (`tsc --noEmit`): Lulus (0 error).
- `npm test` (18 berkas test, 13 suites, termasuk skenario uji baru `v2.4 Decision & Accounting alignment` di [spendingAndCsv.test.ts](file:///c:/Users/BPBJAP/Documents/data/keuangan-pribadi/src/utils/spendingAndCsv.test.ts)): Lulus (126 lulus, 0 gagal, 0 dilewati).
- `npm run build`: Lulus (`exit 0`, `vite v6.4.6` `3100 modules` `11.12s` + `dist/server.cjs` `362.7 kB`).

---

## 7. Peningkatan v2.5: Desain Sistem, Akurasi KPR/SPinjam, Impor PDF, Perbaikan COA & Paginasi Server-Side (18 Desember 2026)

### 7.1 Desain Sistem & Aksesibilitas (`DESIGN.md`, `index.html`, `src/index.css`, `LoginScreen.tsx`)
1. **Penyelarasan Penuh `DESIGN.md` & Zero-Slop (105 File `.tsx`)**:
   - Memuat 3 font resmi (**Plus Jakarta Sans** untuk judul, **Commissioner** untuk body/label, **IBM Plex Mono `tnum`** untuk nominal/COA/tanggal), token warna `:root`, fokus keyboard `:focus-visible`, `Escape` + focus restore pada 12 modal & drawer mobile, serta penghapusan seluruh micro-text `< 12px`, kelas `dark:` mati, warna di luar palet, dan buzzword AI.
   - **Layar Login Terpusat Responsif (`LoginScreen.tsx`)**: Disesuaikan untuk mobile (`max-w-[390px]`), tablet, dan desktop (`max-w-[440px]`) dengan mempertahankan seluruh alur `Masuk`, `Daftar akun baru`, `Lupa kata sandi?`, dan pemeriksaan koneksi layanan.
   - **Scrollbar Sidebar Gelap (`.sidebar-scroll`) & Area Kerja (`.workspace-scroll`)**: Menghilangkan batang scroll putih bawaan browser di sidebar `#0F172A` serta mencegah pergeseran layout (`scrollbar-gutter: stable`).

### 7.2 Akurasi Perhitungan KPR, Pinjaman & Status Tagihan Hutang
1. **KPR Subsidi FLPP (`KPRSJTAPAKKEPMEN689` · Anuitas Tahunan BTN)**: Implementasi `calcAnnualRestAnnuityPayment` di `KprAmortizationChart.tsx` menghasilkan **`Rp 1.284.600/bln`** (selisih **Rp 0** vs debet riil BTN untuk Rp 166 jt, DP 6 jt, bunga fix 5%, 15 tahun).
2. **SPinjam Anuitas Efektif 2 Desimal & Override Cicilan Aktual (`loanProviderPresets.ts`, `DebtTab.tsx`)**:
   - Menambahkan mode `effective_annuity_2dec` (default SPinjam) sehingga `Rp 1.200.000 · 6x · 3,95%/bln` menghasilkan **`Rp 247.419/bln`** (selisih **Rp 0** vs tagihan riil SPinjam), plus kolom opsional **Cicilan Aktual / Bln (Rp)** untuk penyesuaian penyedia lain.
   - Memperjelas pemisahan label **Pokok Dicatat di Neraca** vs **Total Cicilan s.d. Lunas**.
3. **Status Tagihan Hutang Sudah Dibayar (Termasuk Bayar Sebelum Jatuh Tempo)**:
   - Menambahkan `computeDebtCyclePaymentStatus` di `debtProgressAndMilestones.ts` yang terintegrasi ke `DebtTab.tsx` dan `DashboardTab.tsx`: menampilkan badge **`Sudah Dibayar Lebih Awal`** / **`Sudah Dibayar Bulan Ini`** beserta tanggal bayar & tanggal jatuh tempo berikutnya, serta menyembunyikan tagihan yang sudah lunas dari banner pengingat mendesak.
4. **Unifikasi Master Pendapatan (`Gaji Utama`) & Fix Race Condition Tambah COA**:
   - Menghapus duplikasi kategori bawaan `Gaji` vs `Gaji Utama` di `categoryHierarchy.ts`.
   - Memperbaiki *race condition* di `MasterCategoryManager.tsx` (menyimpan `saveStoredCoaList(nextCoaList)` sebelum `addMasterChangeLog(...)` pada tambah/ubah/hapus COA).

### 7.3 Infrastruktur, Impor PDF & Performa (P0–P2)
1. **CSP & Service Worker v5 (`server.ts`, `public/sw.js`)**: Mengizinkan Google Fonts pada `connect-src`, menambahkan `worker-src 'self' blob:`, melewati request lintas-asal di `sw.js`, dan memastikan fallback tidak pernah mengembalikan `undefined`.
2. **Impor Mutasi Bank PDF Lokal & Ber-Password (`pdfStatementExtractor.ts`, `BankStatementImportModal.tsx`)**: Mendukung unggah `.pdf` dengan ekstraksi teks lokal berbasis `pdfjs-dist` (*lazy-loaded* saat file PDF diunggah) termasuk prompt kata sandi inline untuk e-statement terenkripsi.
3. **Code-Splitting & Paginasi Server-Side (`vite.config.ts`, `App.tsx`, `src/server/api.ts`)**:
   - Seluruh 10 tab utama + modal berat menggunakan `React.lazy`, `manualChunks` memisahkan `vendor-recharts`, `vendor-d3`, `vendor-jspdf`, `vendor-html2canvas`, `vendor-pdfjs`, `vendor-icons`, dan `vendor-motion`.
   - Menambahkan endpoint **`GET /api/db/transactions`** dengan paginasi & filter sisi server (`page`, `limit`, `type`, `category`, `accountId`, `dateFrom`, `dateTo`, `search`) + dekripsi aman per tenant.

### 7.4 Peningkatan v2.6: Keamanan Dependensi, Modularisasi Awal & CI (18 Desember 2026)
- **Keamanan Dependensi & Entry Shell Ringan**:
  - Mengganti `xlsx` (0.18.5 dengan kerentanan CVE) → **`write-excel-file`** (*lazy-loaded* saat ekspor Excel) di `excelAndSptExporter.ts`.
  - Memisahkan `src/AppShell.tsx` sebagai *entry shell* ringan sehingga halaman `LoginScreen` tidak lagi mengunduh chunk `App.tsx` sebelum autentikasi.
- **Skalabilitas Data Per-Resource & Selective Sync**:
  - Menambahkan endpoint CRUD per-resource **`POST /api/db/transactions`**, **`PATCH /api/db/transactions/:id`**, dan **`DELETE /api/db/transactions/:id`** (dengan validasi Period Lock `422` & enkripsi baris) serta `planSelectiveSyncDomains` agar `POST /api/db/sync` hanya menulis domain yang berubah.
- **Pipeline CI**:
  - Menambahkan **GitHub Actions CI** (`.github/workflows/ci.yml`: `lint` + `test` + `build`). *(Catatan: spesifikasi Playwright E2E berbasis mock yang sebelumnya sempat ditambahkan telah **dihapus** pada v2.7 karena hanya memberi rasa aman semu; pengujian saat ini mengandalkan 38 berkas unit test & integrasi HTTP server nyata via `npm test`.)*

### 7.5 Peningkatan v2.7: Pemfokusan Murni Personal Finance, Atomic Locking, Struk Lintas Perangkat & Modularisasi (18 Desember 2026)
1. **Penghapusan Fitur Bisnis / Multi-Entitas (`Personal` vs `Usaha`)**:
   - Menghapus `useWorkspaceEntity.ts`, switcher entitas `Semua | Pribadi | Usaha`, kolom `Entitas (PSAK)` pada modal edit transaksi, dan pemfilteran parsial `scopedAccounts`/`scopedTransactions`. Langkah ini menutup celah kehilangan data akibat sinkronisasi subset akun dan mengembalikan fokus penuh aplikasi ke **pembukuan personal**.
2. **Penguatan RBAC Personal/Peninjau (`owner` / `finance` / `auditor`)**:
   - Menegakkan RBAC di sisi server (`src/server/rbacMiddleware.ts`) sekaligus menambahkan banner persisten **Mode Hanya-Baca (Auditor / Peninjau)** dan guard `requireWritePermission` pada seluruh handler mutasi di `App.tsx` & custom hooks.
3. **Penguncian Baris Atomik `SELECT ... FOR UPDATE` (`syncRoutes.ts` & `transactionRoutes.ts`)**:
   - Mengamankan `user_master_configs.sync_revision` di dalam transaksi PostgreSQL dengan `.for('update')` baik pada `POST /api/db/sync` maupun `POST/PATCH/DELETE /api/db/transactions`, serta mendukung transfer saldo lintas rekening pada `PATCH /api/db/transactions/:id`.
4. **Penyimpanan Struk Lintas Perangkat (`receipt_attachments` · Tabel #24 & `/api/db/receipts`)**:
   - Membangun tabel PostgreSQL `receipt_attachments` dan router `src/server/receiptRoutes.ts` (`POST /receipts`, `GET /receipts/:key`, `DELETE /receipts/:key`) dengan validasi *magic bytes* biner (`JPEG`/`PNG`/`WebP`, maks 2 MB) dan kepemilikan ketat `user_id`. `ReceiptAttachmentModal.tsx` kini mengunggah struk secara *out-of-band* (`server_blob`) dan memuatnya on-demand lintas perangkat.
5. **Modularisasi Backend AI & Ekstraksi Hooks Frontend**:
   - Memecah `src/server/aiRoutes.ts` (sebelumnya 3.302 baris) menjadi aggregator 14 baris + 4 modul domain (`src/server/ai/shared.ts`, `coreAnalyticsRoutes.ts`, `reportingAndAnomalyRoutes.ts`, `planningAndDebtRoutes.ts`) untuk 23 endpoint AI.
   - Mengekstrak `useBudgetAndEmergencyHandlers.ts` dan `useSavingsAndSnapshotHandlers.ts` dari `src/App.tsx` (kini 7 custom hooks di `src/hooks/`).
   - Menyelaraskan seluruh dokumentasi (`README.md` & `/docs/*.md`) dengan ruang lingkup murni Personal Finance dan arsitektur modular 24 tabel.
