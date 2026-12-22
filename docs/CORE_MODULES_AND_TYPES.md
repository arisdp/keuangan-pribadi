# Referensi Lengkap Modul Inti & Tipe Data

Dokumen ini berisi referensi lengkap bagi pengembang untuk seluruh tipe domain (`src/types.ts`), fungsi di mesin perhitungan (`src/utils/accountingEngine.ts`), Master Kategori tunggal (`src/categoryHierarchy.ts`, `src/utils/categoryMigrationEngine.ts`, `src/utils/categoryLedgerBalances.ts`), utilitas KPR, klien API, utilitas ekspor 8-sheet, enkripsi, formatter, logger, dan dataset awal.

---

## 1. Tipe Data Domain (`src/types.ts`)

| Tipe / Interface | Field Penting & Keterangan |
| :--- | :--- |
| `TransactionType` | `'income' \| 'expense' \| 'transfer' \| 'saving' \| 'investment'` |
| `TransactionFinancialImpact` | `'income' \| 'expense' \| 'neutral'`: penentu dampak Laba-Rugi bagi `subledger_posting`, `reversal`, `year_end_closing`, dan penyesuaian non-kas tanpa ketergantungan COA |
| `AccountType` | `'cash' \| 'bank' \| 'e-wallet' \| 'credit-card' \| 'paylater'` |
| `Account` | `id`, `name`, `type`, `startingBalance`, `currentBalance`, opsional `creditLimit`, `usedLimit`, `initialDebt`, `openingDate`, `openingBalanceEntryId`, `dueDay`, `coaCode?` *(pasif warisan)* |
| `Transaction` | `id`, `date` (`YYYY-MM-DD`), `accountId`, `linkedAccountId?`, `type`, `receiptType?`, **`categoryId?`**, `category`, **`financialImpact?`**, `description`, `amount`, `linkedDebtId?`, `linkedInvestmentId?`, `investmentCostBasis?`, `investmentFeeOrTax?`, `investmentTaxTreatment?`, `linkedFixedAssetId?`, `linkedReimbursementSourceTxId?`, `linkedKprBreakdown?` (`principalPart`, `interestPart`, `principalCategoryId?`, `interestCategoryId?`), `isAdjustment?`, `adjustmentType?`, `reversalOfTxId?`, `coaDebitCode?` / `coaCreditCode?` *(pasif warisan)* |
| `RecurringTransaction` | `id`, `title`, `type`, **`categoryId?`**, `category`, `amount`, `accountId`, `toAccountId?`, `frequency` (`'daily'\|'weekly'\|'monthly'\|'yearly'`), `dayOfMonth`, `isActive`, `description`, `lastProcessedDate` |
| `RiskProfile` | `'Konservatif' \| 'Moderat' \| 'Agresif'` |
| `InvestmentPriceHistory` | `id`, `assetId`, `assetName`, `date`, `unitPrice` (Harga Pasar / Buyback), `buyUnitPrice?` (Harga Beli Emas), `previousUnitPrice?`, `changePercentage?`, `note?` |
| `InvestmentAsset` | `id`, `name`, `category`, `balance`, `dateAdded`, `initialCapital`, `quantity?`, `units?`, `unitName?`, `purchaseUnitPrice?`, `currentUnitPrice?`, `marketBuyPrice?` (Dual-Pricing Emas), `unitPrice?`, `dividendsOrInterest?`, `priceHistory?` |
| `FixedAssetCategory` | Kategori aset tetap (`'Properti & Bangunan'`, `'Kendaraan'`, `'Elektronik & Peralatan'`, `'Mesin & Aset Produktif'`, `'Lainnya'`) |
| `FixedAssetAdjustment` | `id`, `date`, `type` (`'revaluation' \| 'depreciation' \| 'impairment' \| 'addition'`), `amount`, `note`, `previousValue`, `newValue` |
| `FixedAsset` | `id`, `name`, `category`, `acquisitionDate`, `acquisitionCost`, `currentValue`, `usefulLifeYears`, `salvageValue`, `isDepreciable`, `linkedDebtId?`, `kprFullAcquisitionValue?`, `kprIsPaidOff?`, `kprPaidPrincipalLock?`, `rateEffectiveDate?`, `adjustments?` |
| `CategoryBudget` | **`categoryId?`**, `category`, `type` (`'expense' \| 'saving' \| 'investment'`), `limit` |
| `KprCoaMappingConfig` | *(Pasif warisan)* Pemetaan COA KPR lama untuk kompatibilitas mundur |
| `KprPreset` | Template skema & biaya penutupan KPR (DP %, BPHTB %, NPOPTKP, Provisi %, Notaris, Asuransi, Admin) |
| `Debt` | `id`, `name`, `balance`, `interestRate`, `minPayment`, `purpose` (`'productive'\|'consumptive'`), `category`, `dueDay`, serta atribut KPR opsional (`isKpr`, `kprScheme`, `kprTenorMonths`, `kprFixedMonths`, `kprFloatingRate`, `kprPropertyValue`, `kprDownPayment`, `kprStartDate`, `kprLinkedFixedAssetId`, `kprIsPaidOff`) |
| `DebtPayment` | `id`, `debtId`, `date`, `amount`, `principalAmount`, `interestAmount`, `accountId`, `note?` |
| `EmergencyFundConfig` | `jobStability` (`'high'\|'medium'\|'low'`), `dependents`, `monthlyExpense` |
| `EmergencyFundTransaction` | `id`, `date`, `type` (`'addition'\|'withdrawal'`), `amount`, `location`, `description` |
| `SavingsGoal` | `id`, `title`, `targetAmount`, `currentAmount`, `targetDate`, **`categoryId?`**, `category`, `notes?`, `linkedAccountId?` |
| `InvestmentGoal` | `id`, `title`, `targetAmount`, `currentAmount`, `targetDate`, `category`, `notes?`, `monthlyContribution?`, `annualReturnRate?` |
| `User` | `id`, `username`, `email`, `fullName`, `isGuest?`, `authProvider?` |
| `UserFinancialData` | Paket lengkap seluruh array state keuangan pengguna (termasuk `categoryMigrationVersion?`) untuk ekspor/sync |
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
- `TransactionAccountingNature` (union **14 sifat transaksi**, termasuk `reimbursable_advance`, `receivable_collection`, & `customer_advance`).
- `isCreditAccount(account)`: Mengembalikan `true` untuk `'credit_card'` dan `'paylater'`.
- `getLiquidAccounts(accounts)`: Memfilter akun non-kredit (`cash`, `bank`, `e-wallet`).
- `getAccountCreditBill(account)`: Menghitung tagihan terpakai kartu kredit/paylater (`usedLimit` atau `creditLimit - currentBalance`).
- `calculateTotalLiquidCash(accounts)`: Total saldo akun likuid.
- `calculateTotalCreditCardDebt(accounts)`: Total kewajiban berjalan seluruh akun kredit/paylater.
- `calculateTotalEmergencyFund(transactions)`: Total neto `addition - withdrawal` pada transaksi dana darurat.
- `calculatePendingReceivables(transactions)`: Menghitung saldo piutang talangan belum lunas (`reimbursable_advance` dikurangi `receivable_collection` tertaut `linkedReimbursementSourceTxId`).
- `calculateCustomerAdvancesLiability(transactions)`: Menghitung kewajiban uang muka / dana titipan aktif (`customer_advance`).
- `classifyTransaction(tx, masterCategories?)`: Mengklasifikasikan transaksi ke salah satu dari 14 `TransactionAccountingNature` dengan prioritas `systemRole` dari `masterCategories`.
- `getTransactionAccountDelta(tx, accountId, accounts)`: Mengembalikan perubahan saldo (`+`/`-`) pada `accountId` tertentu akibat transaksi `tx`.
- `applyAccountBalanceChange(...)`, `applyCreditBillPayment(...)`, `applyTransactionsToAccounts(...)`, `createAccountRecord(...)`, `updateAccountMetadataAndStartingBalance(...)`, `calculateAccountGLBalance(...)`: Mutasi saldo dan rekonstruksi saldo buku besar per dompet.

### 2.3 Angsuran KPR, Aset Tetap, & Penyusutan
- `calculateKprInstallmentBreakdown(debt, paymentAmount)`: Memecah cicilan KPR menjadi `{ principalPart, interestPart }`.
- `resolveDebtInstallmentAccounting(tx, debts)`: Menghubungkan transaksi pembayaran utang dengan catatan utang (termasuk KPR) untuk menentukan porsi pokok vs beban bunga.
- `syncKprDebtsToFixedAssets(debts, fixedAssets)`: Menjaga konsistensi nilai ekuitas properti KPR vs sisa pokok utang agar tidak terjadi double counting di Neraca, dan mengunci `kprIsPaidOff` saat utang lunas.
- `calculateFixedAssetValuation(asset)`: Menghitung nilai perolehan, akumulasi penyusutan, nilai buku bersih, serta basis KPR.
- `calculateAssetDepreciation(...)` (overloaded tunggal & batch): Menghitung jadwal dan beban penyusutan garis lurus.
- `computePendingYearEndFixedAssetDepreciations(fixedAssets, transactions, asOfDate?)`: Mendeteksi aset yang belum dicatat penyusutannya di akhir tahun.
- `buildSyncedFixedAssetDepreciationAdjustment(...)` & `buildBatchSyncedFixedAssetDepreciationAdjustments(...)`: Membentuk entri penyesuaian non-kas berbasis `categoryId` + `financialImpact: 'expense'` (tanpa kode COA) sekaligus memperbarui `rateEffectiveDate`.

### 2.4 Laporan Keuangan Terpadu, Rasio CFP, Prioritas Mingguan, & Audit Buku Besar
- `calculateIncomeStatementSummary(transactions, masterCategories?)`: Menghasilkan ringkasan Laba-Rugi Operasional berbasis kategori & `financialImpact` (Pendapatan, Beban Operasional + Bunga + Biaya Jual Investasi + Penyesuaian Non-Kas, Surplus Bersih, & Laba/Rugi Pelepasan Investasi terpisah).
- `calculateCashFlowSummary(...)`: Menghasilkan Arus Kas 3 pilar (Operasi, Investasi, Pendanaan) bebas non-tunai kartu kredit.
- `calculateBalanceSheet(accounts, emergencyTransactions, investments, debts, fixedAssets?, transactions?, fxRates?)`: mesin Neraca domain-native tunggal (Aset Lancar + Piutang Aktif + Investasi Buyback NRV + Aset Tetap Bersih; Liabilitas Kredit + Uang Muka Titipan + Utang/KPR; Ekuitas/Net Worth; `isBalanced` berbasis rekonsiliasi saldo dompet; serta `fxExposure` saat terdapat rekening valas, tanpa cabang COA/jurnal).
- `auditNetWorthRollForward(...)` & `auditMultiCurrencyExposure(...)` (`src/utils/netWorthRollForwardAudit.ts`): audit konsistensi perubahan kekayaan bersih antar snapshot (`observedNetWorthChange` vs `expectedNetWorthChange`) dan deteksi selisih kurs rekening valas non-IDR.
- `parseAppHashRoute()` / `buildAppHashRoute()` (`src/utils/appRouting.ts`) & `detectSinglePlainTransactionDelta()` (`src/utils/incrementalSyncPlanner.ts`): router URL hash deterministik (`#/tab`, `#/reports/<id>`) serta perencana pemisahan CRUD transaksi tunggal inkremental vs sinkronisasi selektif multi-domain.
- `calculateNetWorthHistory6Months(...)`: *Rollback* historis kekayaan bersih 6 bulan ke belakang.
- `computeLinearRegressionSlope(values)`: Menghitung kemiringan regresi linear sederhana.
- `calculateNetWorthTrendWithProjection(...)`: Menggabungkan histori 6 bulan + proyeksi 3 bulan ke depan (`50% slope + 50% rata-rata surplus operasional`).
- `calculateCFPFinancialHealthRatios(...)`: Menghitung DTI, Savings Ratio, Emergency Months, Liquidity Ratio, dan skor total (0–100) langsung dari `calculateBalanceSheet` terpadu.
- `generateWeeklyFinancialPriorities(...)`: Menyusun daftar prioritas tindakan mingguan (tagihan jatuh tempo, rasio kritis, anggaran mendekati limit, atau surplus siap dialokasikan).
- `auditLedgerIntegrity(...)`, `previewSafeAnomalyCleanupImpact(...)`, `buildTransactionDeletionPlan(...)`: Pemeriksaan selisih saldo dompet, deteksi transaksi yatim & duplikat, simulasi dampak pembersihan anomali, dan rencana penghapusan aman (termasuk pemulihan unit investasi).

---

## 3. Master Kategori Single Source of Truth, Migrasi Idempoten, & Preset KPR

### 3.1 `src/categoryHierarchy.ts` (Sumber Referensi Tunggal)
- `CategorySystemRole`, `CategoryNode` (dengan `id`, `name`, `systemRole`, `aliases`, `isArchived`), `DEFAULT_CATEGORY_HIERARCHY`.
- Indeks & Resolusi O(1): `buildCategoryLookupIndex()` (WeakMap-cached), `resolveCategoryReference({ categoryId, category, type }, hierarchy)`, `stripLegacyCoaBracket()`, `inferSystemRoleForCategory()`, `getUnifiedCategoryOptionsForType()`, `groupUnifiedCategoryOptions()`.
- Utilitas CRUD & Manajemen Siklus Hidup: `mergeMissingDefaultCategories()`, `getStoredCategories()`, `saveStoredCategories()`, `flattenCategoryHierarchy()`, `findCategoryNode()`, `addCategoryNode()`, `deleteCategoryNode()`, **`renameCategoryNode()`** (menyimpan nama lama ke `aliases`), **`archiveCategoryNode()`** (arsip non-destruktif).

### 3.2 `src/utils/categoryMigrationEngine.ts` (Migrasi Data Lama Idempoten)
- `CURRENT_CATEGORY_MIGRATION_VERSION = 1`.
- **`migrateWorkspaceToCategorySingleReference(workspace)`**: Menormalisasi `masterCategories` (mengisi `systemRole`, membersihkan bracket COA `[xxxx]`, memelihara `aliases`), menautkan `categoryId` pada `transactions`, `budgets`, `recurringTransactions`, `savingsGoals`, dan `linkedKprBreakdown`, serta mengisi `financialImpact` pada entri `subledger_posting` dan `reversal` lama secara idempoten (aman dijalankan berulang saat hidrasi PG maupun restore backup lama).

### 3.3 `src/utils/categoryLedgerBalances.ts` (Neraca Saldo Berbasis Kategori & Cek Saldo Dompet)
- `calculateCategoryLedgerBalances(...)`: menghasilkan `trialBalanceRows` (`Aset`, `Kewajiban`, `Ekuitas`, `Pemasukan`, `Pengeluaran` dengan `totalTrialDebit === totalTrialCredit`), `categoryRows` (aktivitas per `categoryId` selaras `Rp 0` dengan Laba-Rugi), `walletReconciliations` (perbandingan saldo tercatat vs `calculateAccountGLBalance` per dompet), `positionRows`, `isReconciled`, `unreconciledWalletCount`, dan `totalWalletVariance`.

### 3.4 `src/utils/kprPresets.ts`
- Konstanta default: `DEFAULT_KPR_PRESETS` (serta `DEFAULT_KPR_COA_MAPPING` pasif warisan).
- Perhitungan biaya KPR: `KprClosingCostBreakdown`, `calculateKprClosingCosts()`, `getStoredKprPresets()`, `saveStoredKprPresets()`, `resetStoredKprPresets()`.

### 3.5 Riwayat Perubahan Master (`src/utils/masterChangeLog.ts`) & Pensiun Penuh Modul COA
- Seluruh modul COA lama (`src/coaUtils.ts`, `src/utils/accountingLedger.ts`, dan `src/utils/setupSheetReference.ts`) telah dihapus dari repositori (`0` impor COA tersisa di `src/`).
- Riwayat modifikasi master data (`MasterChangeLog`, `getMasterChangeLogs`, `addMasterChangeLog`, `clearMasterChangeLogs`, `hydrateMasterChangeLogs`, `subscribeMasterChangeLogs`) dikelola oleh modul ringan `src/utils/masterChangeLog.ts`, sementara `scanLedgerAnomalies` dan `computeAdjustmentAccrualWindow` berada langsung di `src/utils/accountingEngine.ts`. Kolom database warisan tetap dipertahankan secara pasif di `src/db/schema.ts` demi kompatibilitas data lama dan pemulihan backup historis.

---

## 4. Klien API, Custom Hooks (11), & Modul Utilitas Pendukung (65 Modul di `src/utils/`)

| Berkas | Simbol & Fungsi Ekspor Utama |
| :--- | :--- |
| **`src/apiClient.ts`** | Klien HTTP cookie `HttpOnly` (`nw_session`) + header CSRF: autentikasi (`loginUserPostgres`, `registerUserPostgres`, `fetchCurrentSessionPostgres`, `logoutUserPostgres`, `changePasswordPostgres`, `deleteAccountPostgres`), sinkronisasi selektif (`syncToPostgres`, `syncFromPostgres` + `{ loadAll }`), CRUD & paginasi transaksi dengan filter `categoryId` (`fetchPaginatedTransactionsPostgres`, `createTransactionPostgres`, `updateTransactionPostgres`, `deleteTransactionPostgres`), lampiran struk lintas perangkat (`uploadReceiptPostgres`, `fetchReceiptPostgres`, `deleteReceiptPostgres`), serta diagnostik (`checkPostgresHealth`, `fetchServerDbLogs`, `checkTableSchema`, `fetchUsersInspection`). |
| **`src/hooks/*` (13 Custom Hooks)** | `useAppNavigationAndModals`, `useMasterConfigState`, `usePostgresDebouncedSync`, `useServerTransactionPagination`, `useTransactionCreationHandler`, `useBudgetAndEmergencyHandlers`, `useDebtAndKprHandlers`, `useInvestmentAndAssetHandlers`, `useAdjustingEntryHandlers`, `useSavingsAndSnapshotHandlers`, `useEscapeClose`, `useOnlineStatus`, `usePWAInstall`. |
| **`src/utils/workspaceEntityEngine.ts` & `receiptStorageAdapter.ts`** | Matriks RBAC personal/peninjau (`canRolePerformAction` untuk `owner`/`finance`/`auditor`) serta pembuat kunci penyimpanan & audit ukuran struk (`buildReceiptStorageKey`, `auditReceiptStorageUsage`, `estimateBase64ByteSize`). |
| **`src/utils/monthlyIncomeSeriesEngine.ts`** | Seri Laba-Rugi bulanan berbasis `categoryId` & nama tampilan aktif (tanpa tag `[5810]`/`[4320]`/`[5970]`/`[5910]`/`[5950/5960]`), menyertakan penyesuaian bertanda agar jumlah baris sama persis dengan total pendapatan & beban. |
| **`src/utils/goldPricing.ts`** | Mesin **Dual-Pricing Emas / Logam Mulia**: `isGoldInvestmentAsset`, `getGoldPricingMetrics` (Avg Buy Price vs Buyback NRV, Spread, BEP), `computeGoldAwareBuyUpdate` (DCA & re-buy reset), `getInvestmentEffectiveMarketValue`. |
| **`src/utils/monthlyClosingAudit.ts`** | Tutup Buku Bulanan (bebas COA: `receivablesOutstanding` via `calculatePendingReceivables`, `trialBalanceBalanced` via `calculateCategoryLedgerBalances.isReconciled && auditLedgerIntegrity.isLedgerClean`, + Period Lock), rekonstruksi historis *as-of `periodEnd`*, Entri Penutup Akhir Tahun berbasis kategori (`buildYearEndClosingDraft` dengan `financialImpact: 'neutral'`), arsip dokumen `YYYY/MM/PARTY`, & checklist audit. |
| **`src/utils/navigationAndMode.ts`** | Konfigurasi `Mode Ringkas` vs `Mode Lengkap` (`showCoaBadges: false` di kedua mode; otomatis membersihkan akhiran `(COA ...)` pada label). |
| **`src/utils/masterReferenceCatalog.ts`**, **`masterDataAudit.ts`**, & **`masterChangeLog.ts`** | Katalog master dinamis PostgreSQL, auditor/optimizer Master Kategori (`categoryId`/aliases tanpa domain COA), dan penyimpanan log riwayat perubahan master data. |
| **`src/utils/debtStrategyAnalytics.ts`**, **`debtAcceleration.ts`**, **`debtAlternativeAndDti.ts`**, **`debtPayoffTrends.ts`**, **`debtProgressAndMilestones.ts`**, **`debtRefinancing.ts`**, **`loanProviderPresets.ts`**, **`balanceSheetLiabilities.ts`** | IRR aktuaria flat (`solveFlatToEffectiveApr`), Avalanche/Snowball rollover + guard amortisasi negatif, simulator DTI & windfall, tren penurunan utang, progres/milestone, kelayakan refinancing, preset pinjaman, dan pemisahan liabilitas Neraca. |
| **`src/utils/cashFlowSankey.ts`**, **`cashBankTrend.ts`**, **`spendingBreakdown.ts`**, **`spendingTrends.ts`**, **`budgetBurnRateEngine.ts`**, **`anomalyDetection.ts`**, **`budgetProjection.ts`**, **`aiInsightsAndGoals.ts`**, **`categorySimilarityMatcher.ts`**, **`accountingHistoryReview.ts`** | Indeks periode `O(1)` Sankey, tren saldo kas/bank 6 bulan, breakdown & burn-rate anggaran berbasis `categoryId` + nama live, deteksi anomali, proyeksi anggaran, insight AI, pencocok kategori, dan tinjauan histori. |
| **`src/utils/exportFinancialReports.ts`**, **`exportInvestment.ts`**, **`exportMonthlyTransactionsCsv.ts`**, **`excelAndSptExporter.ts`**, **`pdfStatementExtractor.ts`** | Ekspor CSV, PDF, & **Excel 8-Sheet** `.xlsx` (`write-excel-file`: `Ringkasan Eksekutif`, `Transaksi` [dengan `ID_Kategori`, tanpa `COA_Debit`/`COA_Kredit`], `Rekap Kategori`, `Rekonsiliasi Dompet`, `Neraca Keuangan`, `Portofolio & Aset`, `Utang & KPR`, `SPT {tahun} Harta Utang` yang menyertakan Piutang `021` & Uang Muka `109` sehingga `netHartaSpt === bs.equity`), Paket Tutup Buku A4, portofolio investasi, serta ekstraksi mutasi bank PDF lokal via `pdfjs-dist`. |
| **`src/utils/cryptoBackup.ts`**, **`secureStorage.ts`**, **`formatters.ts`**, **`auditLogger.ts`**, **`dbLogger.ts`**, **`logger.ts`**, **`toast.ts`** | Cadangan terenkripsi PBKDF2-100k + AES-GCM-256, penyimpanan preferensi ringan non-finansial, formatter IDR, audit log, redaksi log DB/produksi, dan toast global. |
| **`src/initialData.ts`** | Dataset demo opsional (hanya dipakai bila pengguna baru secara eksplisit memilih mode sampel saat registrasi pertama). |
