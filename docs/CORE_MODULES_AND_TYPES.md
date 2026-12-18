# Referensi Lengkap Modul Inti & Tipe Data

Dokumen ini menjadi kamus rujukan super detail bagi pengembang untuk seluruh tipe domain (`src/types.ts`), seluruh fungsi di mesin akuntansi (`src/utils/accountingEngine.ts`), master COA & kategori (`src/coaUtils.ts`, `src/categoryHierarchy.ts`), utilitas KPR, klien API, utilitas ekspor, enkripsi, formatter, logger, dan dataset awal.

---

## 1. Tipe Data Domain (`src/types.ts`)

| Tipe / Interface | Field Penting & Keterangan |
| :--- | :--- |
| `TransactionType` | `'income' \| 'expense' \| 'transfer' \| 'saving' \| 'investment'` |
| `AccountType` | `'cash' \| 'bank' \| 'e-wallet' \| 'credit-card' \| 'paylater'` |
| `Account` | `id`, `name`, `type`, `startingBalance`, `currentBalance`, opsional `creditLimit`, `usedLimit`, `initialDebt`, `openingDate`, `openingBalanceEntryId`, `dueDay`, `coaCode` |
| `Transaction` | `id`, `date` (`YYYY-MM-DD`), `accountId`, `linkedAccountId?`, `type`, `receiptType?`, `category`, `description`, `amount`, `linkedDebtId?`, `linkedInvestmentId?`, `investmentCostBasis?`, `investmentFeeOrTax?`, `investmentTaxTreatment?`, `linkedFixedAssetId?`, `isAdjustment?`, `adjustmentType?`, `reversalOfTxId?`, `coaDebitCode?`, `coaCreditCode?` |
| `RecurringTransaction` | `id`, `title`, `type`, `category`, `amount`, `accountId`, `toAccountId?`, `frequency` (`'daily'\|'weekly'\|'monthly'\|'yearly'`), `dayOfMonth`, `isActive`, `description`, `lastProcessedDate` |
| `RiskProfile` | `'Konservatif' \| 'Moderat' \| 'Agresif'` |
| `InvestmentPriceHistory` | `id`, `assetId`, `assetName`, `date`, `unitPrice` (Harga Pasar / Buyback), `buyUnitPrice?` (Harga Beli Emas), `previousUnitPrice?`, `changePercentage?`, `note?` |
| `InvestmentAsset` | `id`, `name`, `category`, `balance`, `dateAdded`, `initialCapital`, `quantity?`, `units?`, `unitName?`, `purchaseUnitPrice?`, `currentUnitPrice?`, `marketBuyPrice?` (Dual-Pricing Emas), `unitPrice?`, `dividendsOrInterest?`, `priceHistory?` |
| `FixedAssetCategory` | Kategori aset tetap (`'Properti & Bangunan'`, `'Kendaraan'`, `'Elektronik & Peralatan'`, `'Mesin & Aset Produktif'`, `'Lainnya'`) |
| `FixedAssetAdjustment` | `id`, `date`, `type` (`'revaluation' \| 'depreciation' \| 'impairment' \| 'addition'`), `amount`, `note`, `previousValue`, `newValue` |
| `FixedAsset` | `id`, `name`, `category`, `acquisitionDate`, `acquisitionCost`, `currentValue`, `usefulLifeYears`, `salvageValue`, `isDepreciable`, `linkedDebtId?`, `kprFullAcquisitionValue?`, `kprIsPaidOff?`, `kprPaidPrincipalLock?`, `rateEffectiveDate?`, `adjustments?` |
| `CategoryBudget` | `category`, `type` (`'expense' \| 'saving' \| 'investment'`), `limit` |
| `KprCoaMappingConfig` | Pemetaan kode COA KPR: `propertyAssetCoa`, `kprLiabilityCoa`, `interestExpenseCoa`, `closingCostExpenseCoa`, `dpCashCoa` |
| `KprPreset` | Template skema & biaya penutupan KPR (DP %, BPHTB %, NPOPTKP, Provisi %, Notaris, Asuransi, Admin) |
| `Debt` | `id`, `name`, `balance`, `interestRate`, `minPayment`, `purpose` (`'productive'\|'consumptive'`), `category`, `dueDay`, serta atribut KPR opsional (`isKpr`, `kprScheme`, `kprTenorMonths`, `kprFixedMonths`, `kprFloatingRate`, `kprPropertyValue`, `kprDownPayment`, `kprStartDate`, `kprLinkedFixedAssetId`, `kprIsPaidOff`) |
| `DebtPayment` | `id`, `debtId`, `date`, `amount`, `principalAmount`, `interestAmount`, `accountId`, `note?` |
| `EmergencyFundConfig` | `jobStability` (`'high'\|'medium'\|'low'`), `dependents`, `monthlyExpense` |
| `EmergencyFundTransaction` | `id`, `date`, `type` (`'addition'\|'withdrawal'`), `amount`, `location`, `description` |
| `SavingsGoal` | `id`, `title`, `targetAmount`, `currentAmount`, `targetDate`, `category`, `notes?`, `linkedAccountId?` |
| `InvestmentGoal` | `id`, `title`, `targetAmount`, `currentAmount`, `targetDate`, `category`, `notes?`, `monthlyContribution?`, `annualReturnRate?` |
| `User` | `id`, `username`, `email`, `fullName`, `isGuest?`, `authProvider?` |
| `UserFinancialData` | Paket lengkap seluruh array state keuangan pengguna untuk ekspor/sync |
| `AIAnalysisResult`, `AIMonthlyComparisonResult`, `AIDiversificationResult`, `AICategoryConsolidationResult`, `CategoryConsolidationSource`, `CategoryConsolidationGroup` | Kontrak tipe payload hasil analitik Gemini AI |

---

## 2. Mesin Akuntansi (`src/utils/accountingEngine.ts`)

Berisi 3.729 baris logika akuntansi inti. Berikut seluruh kelompok simbol & fungsi ekspor utamanya:

### 2.1 Utilitas Tanggal & Nominal
- `toLocalYYYYMMDD(dateInput?)`: Format `YYYY-MM-DD` sesuai waktu lokal.
- `parseLocalDate(dateStr)`: Parse aman ke `Date` lokal pukul `00:00:00`.
- `normalizeLedgerDateYYYYMMDD(dateStr?)`: Normalisasi string tanggal transaksi ke `YYYY-MM-DD` dengan bounded `Map` cache (`4.096` entri) dan fast-path `^\d{4}-\d{2}-\d{2}$`.
- `normalizeAbsAmount(amount)`: Memastikan nilai nominal non-negatif berpresisi aman.

### 2.2 Klasifikasi & Rekening
- `TransactionAccountingNature` (union 11 sifat akuntansi transaksi).
- `isCreditAccount(account)`: Mengembalikan `true` untuk `'credit_card'` dan `'paylater'`.
- `getLiquidAccounts(accounts)`: Memfilter akun non-kredit (`cash`, `bank`, `e-wallet`).
- `getAccountCreditBill(account)`: Menghitung tagihan terpakai kartu kredit/paylater (`usedLimit` atau `creditLimit - currentBalance`).
- `calculateTotalLiquidCash(accounts)`: Total saldo akun likuid.
- `calculateTotalCreditCardDebt(accounts)`: Total kewajiban berjalan seluruh akun kredit/paylater.
- `calculateTotalEmergencyFund(transactions)`: Total neto `addition - withdrawal` pada transaksi dana darurat.
- `classifyTransaction(tx, accounts)`: Mengklasifikasikan transaksi ke salah satu dari 11 `TransactionAccountingNature`.
- `getTransactionAccountDelta(tx, accountId, accounts)`: Mengembalikan perubahan saldo (`+`/`-`) pada `accountId` tertentu akibat transaksi `tx`.
- `applyAccountBalanceChange(...)`, `applyCreditBillPayment(...)`, `applyTransactionsToAccounts(...)`, `createAccountRecord(...)`, `updateAccountMetadataAndStartingBalance(...)`, `calculateAccountGLBalance(...)`: Mutasi saldo dan rekonstruksi saldo buku besar per akun.

### 2.3 Angsuran KPR, Aset Tetap, & Penyusutan
- `calculateKprInstallmentBreakdown(debt, paymentAmount)`: Memecah cicilan KPR menjadi `{ principalPart, interestPart }`.
- `resolveDebtInstallmentAccounting(tx, debts)`: Menghubungkan transaksi pembayaran utang dengan catatan utang (termasuk KPR) untuk menentukan porsi pokok vs beban bunga.
- `syncKprDebtsToFixedAssets(debts, fixedAssets)`: Menjaga konsistensi nilai ekuitas properti KPR vs sisa pokok utang agar tidak terjadi double counting di Neraca, dan mengunci `kprIsPaidOff` saat utang lunas.
- `calculateFixedAssetValuation(asset)`: Menghitung nilai perolehan, akumulasi penyusutan, nilai buku bersih, serta basis KPR.
- `calculateAssetDepreciation(...)` (overloaded tunggal & batch): Menghitung jadwal dan beban penyusutan garis lurus.
- `computePendingYearEndFixedAssetDepreciations(fixedAssets, transactions, asOfDate?)`: Mendeteksi aset yang belum dijurnal penyusutannya di akhir tahun.
- `buildSyncedFixedAssetDepreciationAdjustment(...)` & `buildBatchSyncedFixedAssetDepreciationAdjustments(...)`: Membentuk entri jurnal penyesuaian `Dr 5960 / Cr 1690` sekaligus memperbarui `rateEffectiveDate`.

### 2.4 Laporan Keuangan, Rasio CFP, Prioritas Mingguan, & Audit GL
- `calculateIncomeStatementSummary(...)`: Menghasilkan ringkasan Laba-Rugi Operasional (Pendapatan, Beban Operasional + Bunga, Surplus Bersih, rincian per kategori & COA).
- `calculateCashFlowSummary(...)`: Menghasilkan Arus Kas 3 pilar (Operasi, Investasi, Pendanaan) bebas non-tunai kartu kredit.
- `calculateBalanceSheet(...)`: Menghasilkan struktur Neraca lengkap (Aset Lancar, Investasi, Aset Tetap Bersih, Liabilitas Jangka Pendek & Panjang, Ekuitas/Net Worth).
- `calculateNetWorthHistory6Months(...)`: *Rollback* historis kekayaan bersih 6 bulan ke belakang.
- `computeLinearRegressionSlope(values)`: Menghitung kemiringan regresi linear sederhana.
- `calculateNetWorthTrendWithProjection(...)`: Menggabungkan histori 6 bulan + proyeksi 3 bulan ke depan (`50% slope + 50% rata-rata surplus operasional`).
- `calculateCFPFinancialHealthRatios(...)`: Menghitung DTI, Savings Ratio, Emergency Months, Liquidity Ratio, dan skor total (0–100).
- `generateWeeklyFinancialPriorities(...)`: Menyusun daftar prioritas tindakan mingguan (tagihan jatuh tempo, rasio kritis, anggaran mendekati limit, atau surplus siap dialokasikan).
- `auditLedgerIntegrity(...)`, `previewSafeAnomalyCleanupImpact(...)`, `buildTransactionDeletionPlan(...)`: Pemeriksaan selisih saldo GL, deteksi transaksi yatim, simulasi dampak pembersihan anomali, dan rencana penghapusan aman (termasuk pemulihan unit investasi).

---

## 3. Master COA, Kategori, & Preset KPR

### 3.1 `src/coaUtils.ts`
- `AccountCOA` (interface), `DEFAULT_COA_LIST` (**46 akun COA kanonis `1100–5970`**, 100% sinkron dengan `user_master_configs.coa_list` PostgreSQL), `CoaReportScopeInfo`, `getCoaReportScope()`.
- Persistensi COA & auto-upgrade: `mergeMissingDefaultCoas()` (termasuk auto-upgrade label legacy `1500`/`1590`), `hydrateMasterCoaAndLogs()`, `getStoredCoaList()`, `saveStoredCoaList()`, `getAccountCoaMapping()`, `MasterChangeLog`, `getMasterChangeLogs()`, `addMasterChangeLog()`, `clearMasterChangeLogs()`.
- Integritas & Pembersihan: `MasterIntegrityReport`, `validateMasterIntegrityOnLoad()`, `CoaSyncReportItem`, `CoaSyncReport`, `synchronizeAccountsAndCOA()`, `ScannedLedgerAnomalyRow`, `CoaScanResult`, `scanCoaDuplicatesAndUnused()`, `autoMergeAndCleanupCoas()`, `factoryResetMasterData()`.

### 3.2 `src/categoryHierarchy.ts` (1.343 baris)
- `CategoryNode`, `DEFAULT_CATEGORY_HIERARCHY` (struktur pohon kategori default dengan pemetaan `coaCode`).
- Utilitas CRUD & Migrasi: `mergeMissingDefaultCategories()`, `getStoredCategories()`, `saveStoredCategories()`, `CategoryFlatOption`, `flattenCategoryHierarchy()`, `findCategoryNode()`, `addCategoryNode()`, `updateCategoryNodeCoa()`, `deleteCategoryNode()`, `renameCategoryNode()`.
- Resolusi COA: `ResolvedCategoryCoaInfo`, `inferFallbackCoaCode()`, `resolveCategoryCoaInfo()`, `getCategoriesLinkedToCoa()`.

### 3.3 `src/utils/kprPresets.ts` (361 baris)
- Konstanta default: `DEFAULT_KPR_COA_MAPPING`, `DEFAULT_KPR_PRESETS`.
- Perhitungan biaya KPR: `KprClosingCostBreakdown`, `calculateKprClosingCosts()`.
- Persistensi & Resolusi: `getStoredKprPresets()`, `saveStoredKprPresets()`, `resetStoredKprPresets()`, `getStoredKprCoaMapping()`, `saveStoredKprCoaMapping()`, `resetStoredKprCoaMapping()`, `resolveEffectiveKprCoaMapping()`, `resolveTransactionCoaCodes()`.

---

## 4. Klien API, Custom Hooks (7), & Modul Utilitas Pendukung (57 Modul di `src/utils/`)

| Berkas | Simbol & Fungsi Ekspor Utama |
| :--- | :--- |
| **`src/apiClient.ts`** | Klien HTTP cookie `HttpOnly` (`nw_session`) + header CSRF: autentikasi (`loginUserPostgres`, `registerUserPostgres`, `fetchCurrentSessionPostgres`, `logoutUserPostgres`, `changePasswordPostgres`, `deleteAccountPostgres`), sinkronisasi selektif (`syncToPostgres`, `syncFromPostgres`), CRUD & paginasi transaksi (`fetchPaginatedTransactionsPostgres`, `createTransactionPostgres`, `updateTransactionPostgres`, `deleteTransactionPostgres`), lampiran struk lintas perangkat (`uploadReceiptPostgres`, `fetchReceiptPostgres`, `deleteReceiptPostgres`), serta diagnostik (`checkPostgresHealth`, `fetchServerDbLogs`, `checkTableSchema`, `fetchUsersInspection`). |
| **`src/hooks/*` (7 Custom Hooks)** | `usePostgresDebouncedSync` (selective dirty-domain debounce sync + `409` conflict handler), `useServerTransactionPagination` (paginasi transaksi sisi server), `useBudgetAndEmergencyHandlers` (handler anggaran, transfer amplop, & dana darurat dengan guard RBAC), `useSavingsAndSnapshotHandlers` (handler target tabungan, snapshot net worth, & batch update harga investasi), `useEscapeClose`, `useOnlineStatus`, `usePWAInstall`. |
| **`src/utils/workspaceEntityEngine.ts` & `receiptStorageAdapter.ts`** | Matriks RBAC personal/peninjau (`canRolePerformAction` untuk `owner`/`finance`/`auditor`) serta pembuat kunci penyimpanan & audit ukuran struk (`buildReceiptStorageKey`, `auditReceiptStorageUsage`, `estimateBase64ByteSize`). |
| **`src/utils/accountingLedger.ts`** | Mesin double-entry (`buildTransactionJournal`, `buildJournalLedger`, `calculateCoaLedgerBalances`, `areJournalLinesBalanced`, `computeAdjustmentAccrualWindow`, `reconcileCreditAccountBalances`, MTM `1580`/`3300 OCI`, biaya broker `5910`, `TRANSFER_CLEARING_CODE = '1190'`). |
| **`src/utils/goldPricing.ts`** | Mesin **Dual-Pricing Emas / Logam Mulia**: `isGoldInvestmentAsset`, `getGoldPricingMetrics` (Avg Buy Price vs Buyback NRV, Spread, BEP), `computeGoldAwareBuyUpdate` (DCA & re-buy reset), `getInvestmentEffectiveMarketValue`. |
| **`src/utils/monthlyClosingAudit.ts`** | Tutup Buku Bulanan (6 gerbang Personal / 12 gerbang Audit + Period Lock), rekonstruksi historis *as-of `periodEnd`*, Jurnal Penutup Akhir Tahun COA `3200` (`buildYearEndClosingDraft`), arsip dokumen `YYYY/MM/PARTY`, & checklist audit 10 seksi. |
| **`src/utils/dayBookAndTds.ts`** | Day Book Kas/Bank/Digital 31 kolom (`buildDailyCashBankBook`, `buildMonthlyDayBookSummary`, `buildDayBookCSV`) & Register Bukti Potong Pajak PPh Pribadi 25 kolom (`evaluateTdsRecordCompliance`, `computeTdsPeriodSummary`, `buildTdsRegisterCSV`). |
| **`src/utils/partyAndPettyCash.ts`** | Rekonsiliasi Pihak/Hutang-Piutang 27 kolom (`suggestPartyLedgerItems`, `evaluatePartyReconCompliance`, `computePartyReconSummary`, `buildPartyReconCSV`) & Kas Kecil Imprest COA `1110` 24 kolom (`recomputePettyCashRunningBalances`, `evaluatePettyCashCount`, `evaluatePettyCashCompliance`, `computePettyCashSummary`, `buildPettyCashCSV`). |
| **`src/utils/masterReferenceCatalog.ts`** & **`masterDataAudit.ts`** & **`setupSheetReference.ts`** | Katalog master dinamis PostgreSQL (kategori, parameter PPh/PTKP, audit), auditor/optimizer Master Data, dan importer CSV/TSV referensi Setup Sheet. |
| **`src/utils/debtStrategyAnalytics.ts`**, **`debtAcceleration.ts`**, **`debtAlternativeAndDti.ts`**, **`debtPayoffTrends.ts`**, **`debtProgressAndMilestones.ts`**, **`debtRefinancing.ts`**, **`loanProviderPresets.ts`**, **`balanceSheetLiabilities.ts`** | IRR aktuaria flat (`solveFlatToEffectiveApr`), Avalanche/Snowball rollover + guard amortisasi negatif, simulator DTI & windfall, tren penurunan utang, progres/milestone, kelayakan refinancing, preset pinjaman, dan pemisahan liabilitas Neraca. |
| **`src/utils/cashFlowSankey.ts`**, **`cashBankTrend.ts`**, **`spendingBreakdown.ts`**, **`spendingTrends.ts`**, **`anomalyDetection.ts`**, **`budgetProjection.ts`**, **`aiInsightsAndGoals.ts`**, **`categorySimilarityMatcher.ts`**, **`accountingHistoryReview.ts`** | Indeks periode `O(1)` Sankey, tren saldo kas/bank 6 bulan, breakdown & tren belanja, deteksi anomali, proyeksi anggaran, insight AI, pencocok kategori, dan tinjauan histori akuntansi. |
| **`src/utils/exportFinancialReports.ts`**, **`exportInvestment.ts`**, **`exportMonthlyTransactionsCsv.ts`**, **`excelAndSptExporter.ts`**, **`pdfStatementExtractor.ts`** | Ekspor CSV, PDF, & Excel `.xlsx` (`write-excel-file`) Laba-Rugi, Neraca, Arus Kas, Paket Tutup Buku A4, portofolio investasi, lampiran SPT Orang Pribadi, serta ekstraksi mutasi bank PDF lokal via `pdfjs-dist`. |
| **`src/utils/cryptoBackup.ts`**, **`secureStorage.ts`**, **`formatters.ts`**, **`auditLogger.ts`**, **`dbLogger.ts`**, **`logger.ts`**, **`toast.ts`** | Cadangan terenkripsi PBKDF2-100k + AES-GCM-256, penyimpanan preferensi ringan non-finansial, formatter IDR, audit log, redaksi log DB/produksi, dan toast global. |
| **`src/initialData.ts`** | Dataset demo opsional (hanya dipakai bila pengguna baru secara eksplisit memilih mode sampel saat registrasi pertama). |
