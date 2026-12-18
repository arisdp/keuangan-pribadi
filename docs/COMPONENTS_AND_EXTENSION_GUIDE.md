# Katalog Komponen UI & Panduan Pengembangan Lanjutan

Dokumen ini mendata kelompok **114 komponen React** pada `src/components/` beserta peran domain keuangan pribadinya (termasuk `ReceiptAttachmentModal` lintas perangkat, `BankStatementImportModal` PDF/CSV, panel Audit Pribadi, dan Emas Dual-Pricing), serta panduan terstruktur untuk pengembangan lanjutan dan optimasi performa.

---

## 1. Shell, Autentikasi, Navigasi, & Utilitas UI (7 Komponen)

| Berkas & Ukuran | Exports & `Props` | Peran Utama |
| :--- | :--- | :--- |
| `LoginScreen.tsx` | `LoginScreen` (`onLoginSuccess: (user: User, dataChoice: 'empty' \| 'sample', isNewRegistration?: boolean) => void`) | Layar login, registrasi, & pemulihan password berbasis PostgreSQL dengan uji koneksi langsung. |
| `OnboardingModal.tsx` | `OnboardingModal` (`isOpen`, `onClose`, `username`) | Panduan langkah awal untuk pengguna baru. |
| `GlobalUserMenu.tsx` (44L) | `GlobalUserMenu` (`currentUser`, `onLogout`) | Dropdown profil pengguna & pemicu modal keluar. |
| `GlobalToastContainer.tsx` (65L) | `GlobalToastContainer` | Subscriber global yang merender tumpukan notifikasi toast dari `src/utils/toast.ts`. |
| `FormattedNumberInput.tsx` (59L) | `FormattedNumberInputProps`, `FormattedNumberInput` | Input angka terformat pemisah ribuan Indonesia (`1.000.000`) dengan konversi numerik bersih. |
| `ErrorBoundary.tsx` (86L) | `ErrorBoundary` (`children`, `fallbackTitle?`, `onReset?`) | Penangkap error render React per tab agar kegagalan satu modul tidak meruntuhkan seluruh aplikasi. |
| `ThemeContext.tsx` (`src/`) | `ThemeProvider`, `useTheme` | Pengelola tema terang (*light mode*) global. |

---

## 2. Tab Inti Dashboard, Transaksi, & Analitik AI (6 Komponen)

| Berkas & Ukuran | Exports & `Props` | Peran Utama |
| :--- | :--- | :--- |
| `DashboardTab.tsx` (5557L) | `DashboardTab`, `NeracaKekayaanBersih`, `TrendNetWorthChart`, `WawasanAI`, `FixedAssetDepreciationDetail`, `NetWorthModalCategory`, `FixedAssetModalRow` (`transactions`, `accounts`, `budgets`, `debts`, `emergencyTransactions`, `investments`, `fixedAssets?`, `savingsGoals?`, handler navigasi & penyusutan) | Pusat ringkasan finansial: Net Worth, Laba-Rugi bulan berjalan, kartu pencapaian tabungan, tren Net Worth 6+3 bulan, panel kesehatan CFP, wawasan mingguan, dan rincian modal aset/utang/penyusutan. |
| `SavingsAchievementCard.tsx` (1041L) | `SavingsAchievementCard` (`budgets`, `transactions`, `savingsGoals`, `activeMonthStr`, `activeMonthLabel`, `formatValue`, `onOpenBudgetTab`, handler CRUD `savingsGoals`) | Kartu ringkasan pencapaian tabungan dengan **grafik cincin konsentris ganda** (progres Rencana Anggaran Tabungan bulan berjalan vs akumulasi Target Tabungan), CRUD Target Tabungan, serta **proyeksi tanggal pencapaian target berbasis AI** (`/api/savings-projection`) otomatis dengan jeda singkat + tombol muat ulang. |
| `DashboardFinancialHealthPanel.tsx` (412L) | `DashboardFinancialHealthPanel` (`transactions`, `accounts`, `debts`, `investments`, `emergencyTransactions`, `fixedAssets?`, `isFocusMode?`, `onOpenReports?`) | Panel ringkasan 4 rasio kesehatan CFP & skor agregat pada Dashboard. |
| `TransactionsTab.tsx` (4054L) | `TransactionsTab` (`transactions`, `accounts`, `budgets`, `debts`, `investments`, `recurringTransactions?`, `masterCategories?`, `kprCoaMapping?`, `onAddTransaction`, `onDeleteTransaction`, dll.) | Jurnal transaksi harian, input natural language AI (`/api/parse-natural-transaction`), saran kategori AI (`/api/suggest-category`), pengelola transaksi berulang (*recurring*), transfer antar akun, dan pencatatan angsuran utang/KPR. |
| `AiAnalysisTab.tsx` (2645L) | `AiAnalysisTab`, `runDebtPayoffSimulation`, `DebtPayoffItem`, `DebtPayoffSimulationResult` (`transactions`, `budgets`, `accounts?`, `debts`, `emergencyConfig`, `emergencyBalance`, `investments`, `masterCategories?`) | Pusat asisten AI (skor kesehatan `/api/analyze`, anomali `/api/detect-anomalies`, perbandingan bulanan `/api/compare-monthly-expenses`, tren 3 bulan `/api/analyze-3month-trend`, konsolidasi kategori, dan simulasi utang). |
| `MonthlyExpenseD3TrendChart.tsx` (486L) | `MonthlyExpenseD3TrendChart` (`transactions`) | Grafik tren pengeluaran bulanan interaktif berbasis D3. |

---

## 3. Anggaran, Dana Darurat, Likuiditas, Pajak, & Simulator (9 Komponen)

| Berkas & Ukuran | Exports & `Props` | Peran Utama |
| :--- | :--- | :--- |
| `BudgetTab.tsx` | `BudgetTab` (`accounts`, `budgets`, `transactions`, `masterCategories?`, `onUpdateBudgetLimit`, `onAddBudgetCategory`, handler edit/hapus) | Manajemen batas anggaran bulanan per kategori (`expense` sebagai limit vs `saving`/`investment` sebagai goal) & realisasi bulan terpilih (termasuk `AddBudgetModal.tsx`). *(Catatan: `BudgetGaugeChart.tsx` telah dihapus pada Paket B untuk menghilangkan duplikasi visual.)* |
| `BudgetRebalancingCard.tsx` | `BudgetRebalancingCard`, `RebalanceSuggestion` (`budgets`, `transactions`, `onUpdateBudgetLimit`, `selectedMonthStr?`) | Rekomendasi penyeimbangan ulang pos anggaran pengeluaran berbasis realisasi histori (mengecualikan penyesuaian non-kas & goal tabungan). |
| `ZakatCalculatorCard.tsx` | `ZakatCalculatorCard` (`accounts`, `investments`, `emergencyTransactions`, `transactions`) | Kalkulator **Zakat Mal** (neto utang jatuh tempo CC/PayLater & valuasi buyback emas) dan **Zakat Profesi** (standar BAZNAS RI `85g emas / 12` & Qiyas `522 kg beras/bulan`) — dipusatkan di tab **Laporan & Akuntansi**. |
| `EmergencyFundTab.tsx` (458L) | `EmergencyFundTab` (`config`, `transactions`, `onUpdateConfig`, `onAddTransaction`, `onDeleteTransaction`) | Perhitungan target dana darurat dinamis (`jobStability` & `dependents` x `monthlyExpense`) & buku mutasi dana darurat. |
| `LiquidityProjectionCard.tsx` (487L) | `LiquidityProjectionCard` (`transactions`, `accounts`, `debts`, `emergencyTransactions?`, `emergencyBalance?`) | Rasio lancar (*Current Ratio*) dengan pemisahan kewajiban jangka pendek (CC/PayLater + porsi 12 bulan utang) serta pengecualian belanja non-tunai kartu kredit. |
| `FinancialHealthRatios.tsx` (218L) | `FinancialHealthRatios` (`transactions`, `accounts`, `debts`, `investments`, `emergencyTransactions?`, `fixedAssets?`) | Kartu rincian 4 indikator CFP (*DTI, Savings Ratio, Emergency Months, Liquidity Ratio*). |
| `TaxCalculatorCard.tsx` (472L) | `TaxCalculatorCard`, `TaxProfileType`, `PTKPOption`, `PTKP_LIST` (`transactions`, `className?`) | Kalkulator PPh 21 Karyawan (5 lapis UU HPP), PPh Final Orang Pribadi (`0% <= 500jt`, `0.5% > 500jt`), dan Freelance / Pekerja Bebas NPPN 50% (5 lapis UU HPP termasuk lapis `35% > Rp 5M`). |
| `WhatIfSavingsSimulator.tsx` (441L) | `WhatIfSavingsSimulator` (`transactions`, `accounts?`, `emergencyBalance?`, `budgets?`) | Simulator skenario *What-If* perubahan pengeluaran/tabungan bulanan terhadap akumulasi kekayaan di masa depan. |
| `InflationPurchasingPowerCalculator.tsx` (419L) | `InflationPurchasingPowerCalculator` (`investments?`) | Kalkulator pengikisan daya beli inflasi terhadap nilai riil aset dan target dana masa depan. |

---

## 4. Laporan Akuntansi, Master Kategori, COA, & Integritas (15 Komponen)

| Berkas & Ukuran | Exports & `Props` | Peran Utama |
| :--- | :--- | :--- |
| `ReportsTab.tsx` | `ReportsTab` (`transactions`, `accounts`, `budgets`, `debts`, `investments`, `emergencyTransactions`, `fixedAssets?`, `masterCategories?`, handler ekspor & penyesuaian) | Pusat laporan resmi (Laba-Rugi, Neraca, Arus Kas, Pivot COA, Zakat Profesi dinamis, Tax Calculator, Ekspor CSV/PDF). Mengorkestrasi `SankeyPeriodIndex` (`O(1)`), `useTransition`, `budgetVsRealization` `O(M+B)`, dan `exportPreviewSummary` *lazy*. |
| `LaporanLabaRugi.tsx` | `LaporanLabaRugi`, `IncomeStatementPeriodRange` (`transactions`, `accounts?`, `masterCategories?`, `kprCoaMapping?`, `onExportMonthCSV?`, `onExportMonthPDF?`) | Laporan Laba-Rugi Operasional rinci per periode, pemisahan bunga KPR, serta ringkasan eksekutif AI (`/api/income-statement-summary`). |
| `HierarchicalPivotReport.tsx` | `HierarchicalPivotReport` (`transactions`, `masterCategories`, `kprCoaMapping?`) | Tabel pivot bertingkat berbasis hirarki kategori dan kode COA. |
| `SankeyCashFlowSummary.tsx` | `SankeyCashFlowSummary`, `SankeyCashFlowSummaryProps` (`summary`, `transactionCount`, `periodRangeLabel`, `periodMode`, picker periode & callback terkontrol) | Kartu ringkasan arus kas di atas Sankey: 3 KPI utama (*Total Pemasukan*, *Total Pengeluaran*, *Net Surplus/Defisit* bertanda minus saat defisit) + detail *Cicilan Pokok Utang* dan *Tabungan & Investasi*, sinkron dengan filter periode (`Semua`, `Bulanan`, `Kuartal`, `Tahunan`). |
| `SankeyFlowChart.tsx` | `SankeyFlowChart` (`transactions`, `accounts?`, `debts?`, `periodIndex?`, `precomputedSummary?`, `filteredCount?`, kontrol periode opsional, `renderExternalDrilldown?`, `onDrilldownSelect?`, `clearSelectionToken?`) | Diagram aliran dana Sankey (`d3-sankey`) dari sumber pemasukan ke pengeluaran, tabungan, investasi, dan cicilan utang/KPR. Mendukung `SankeyPeriodIndex` `O(1)`, shallow clone layout D3, node penyeimbang `inc-deficit`, & audit kebocoran kas. |
| `TransactionDrillDownTable.tsx` | `TransactionDrillDownTable`, `TransactionDrillDownTableProps` (`selection`, `accounts`, `onClearSelection`) | Tabel rincian transaksi interaktif di bawah diagram Sankey saat simpul/arus diklik. Menampilkan proporsi sub-kategori/rekening yang dapat diklik, pencarian teks tertunda (`useDeferredValue`), urut **Tanggal** & **Nominal**, **Subtotal Terfilter**, dan paginasi `100` baris per halaman. |
| `AdjustingEntriesPanel.tsx` (733L) | `AdjustingEntriesPanel`, `AdjustingEntryDraft` (`transactions`, `investments`, `debts`, `kprCoaMapping?`, `coaList?`, `onApplyAdjustments`, `onReverseAdjustment`) | Panel pembuatan & pembalikan jurnal penyesuaian non-kas (penyusutan, akrual, revaluasi). |
| `MasterCategoryManager.tsx` (2928L) | `MasterCategoryManager` (`categories`, `accounts?`, `transactions?`, `kprPresets?`, `kprCoaMapping?`, handler CRUD kategori, COA, & KPR) | Pengelola master pohon kategori, kode COA (`1xxx–5xxx`), konsolidasi AI, log perubahan, dan panel preset KPR. |
| `CategoryTreeDiagram.tsx` (457L) | `CategoryTreeDiagram` (`categories`, `transactions?`) | Visualisasi pohon kategori statis/terstruktur. |
| `D3CoaInteractiveTree.tsx` (510L) | `D3CoaInteractiveTree` (`categories`, `coaList?`, `transactions`, `onReassignCategory`) | Pohon COA interaktif D3 yang mendukung peninjauan dan pemindahan kategori transaksi. |
| `AccountsTab.tsx` (1256L) | `AccountsTab` (`accounts`, `transactions`, `onUpdateAccountBalance`, `onAddAccountWithNumber`, handler edit/hapus/pembayaran CC) | Master Akun & Rekening (Kas, Bank, E-Wallet, Kartu Kredit, PayLater), limit kredit, & rekonsiliasi saldo awal. |
| `CreditOverlimitTrendAnalyzer.tsx` (1860L) | `CreditOverlimitTrendAnalyzer`, `OverlimitTrendChart` (`accounts`, `transactions`, `budgets?`, `onApplyBudgetSuggestion?`) | Analisis tren pembengkakan pengeluaran dan utilisasi kredit terhadap batas anggaran. |
| `IntegrityReport.tsx` (1067L) | `IntegrityReport`, `DiscrepancySeverity`, `DiscrepancyCategory`, `DiscrepancyItem` (`accounts`, `transactions`, `investments?`, `masterCategories?`, `debts?`, `budgets?`, `onOpenIntegrityModal?`, `onOpenModalFix?`) | Laporan deteksi ketidaksesuaian saldo GL, transaksi yatim, dan duplikasi kategori/COA. |
| `AccountingIntegrityModal.tsx` (2270L) | `AccountingIntegrityModal` (`isOpen`, `onClose`, `accounts`, `transactions`, `masterCategories`, `onHarmonize`, `onApplyAdjustments`, ...) | Modal audit menyeluruh + perbaikan satu-klik harmonisasi akun, kategori hilang, dan pembersihan anomali aman. |
| `AiLedgerReconciliation.tsx` (373L) | `AiLedgerReconciliation` (`transactions`, `accounts`, `masterCategories`, `onReconcileFix?`) | Panel bantu rekonsiliasi buku besar berbasis aturan & AI. |

---

## 5. Utang, KPR, Aset Tetap, & Portofolio Investasi (9 Komponen)

| Berkas & Ukuran | Exports & `Props` | Peran Utama |
| :--- | :--- | :--- |
| `DebtTab.tsx` (2428L) | `DebtTab`, `getDaysUntilDue` (`debts`, `accounts`, `transactions?`, `kprPresets?`, `kprCoaMapping?`, `onAddDebt`, handler bayar & hapus) | Manajemen utang produktif/konsumtif, pengingat jatuh tempo, input KPR terhubung ke Aset Tetap, dan integrasi pembayaran. |
| `DebtPriorityScheduler.tsx` (419L) | `DebtPriorityScheduler` (`debts`) | Penjadwal prioritas pelunasan Avalanche vs Snowball dengan *freed monthly payment rollover*. |
| `KprAmortizationChart.tsx` (993L) | `KprAmortizationChart`, `computeKprSchedule`, `calcAnnuityPayment`, `KprYearlyRow`, `KprMonthlyRow`, `KprScheduleResult` (`calculatorSchedule`, `calculatorName`, `calculatorScheme`, `activeKprDebts`, `visualSource`, `onChangeVisualSource`) | Kalkulator & visualisasi jadwal amortisasi KPR tahunan/bulanan (`annuity`, `tiered`, `flat`). |
| `MasterKprPresetsPanel.tsx` (1307L) | `MasterKprPresetsPanel` (`presets`, `coaList`, `categories`, `kprCoaMapping?`, `onUpdatePresets`, `onResetPresets`, `onUpdateKprCoaMapping`) | Pengaturan preset DP, BPHTB, NPOPTKP, biaya provisi/notaris, serta mapping COA transaksi KPR. |
| `FixedAssetSection.tsx` (1393L) | `FixedAssetSection`, `FixedAssetCreatePayload` (`investments`, `fixedAssets`, `debts`, `accounts`, `onAddFixedAsset?`, `onUpdateFixedAsset?`, ...) | Pengelola properti, kendaraan, dan aset tetap produktif, revaluasi, integrasi ekuitas KPR, & penyusutan tahunan. |
| `InvestmentTab.tsx` (2286L) | `InvestmentTab` (`investments`, `transactions`, `accounts?`, `fixedAssets?`, `debts?`, `onUpdateInvestment?`, `onAddFixedAsset?`, ...) | Portofolio investasi (beli/jual unit, dividen/kupon, ROI, *unrealized vs realized gain*, ekspor CSV/PDF). |
| `InvestmentGoalSection.tsx` (958L) | `InvestmentGoalSection`, `getGoalDaysRemaining`, `calculateInvestmentDuration` (`investments?`) | Pelacak target investasi berjangka beserta kalkulasi logaritmik waktu pencapaian dengan bunga majemuk & top-up bulanan. |
| `InvestmentRoiD3Chart.tsx` (592L) | `InvestmentRoiD3Chart` (`investments`, `transactions`) | Visualisasi D3 ROI per aset dan pertumbuhan portofolio terhadap modal pokok. |
| `InvestmentSimulationCalculator.tsx` (434L) | `InvestmentSimulationCalculator` (`isOpen`, `onClose`, `investments`) | Modal kalkulator simulasi DCA & bunga majemuk portofolio investasi. |
| `DividendReinvestmentModal.tsx` | `DividendReinvestmentModal`, `DividendReinvestmentModalProps` (`isOpen`, `onClose`, `investments`, `transactions?`, `initialAssetId?`) | Modal Kalkulator Reinvestasi Dividen (DRIP) dengan ekstraksi ticker otomatis & grounding yield pasar Gemini (`/api/estimate-asset-yield`), perbandingan DRIP vs Dividen Tunai, pajak dividen, & DCA bulanan. |
| `PriceHistoryModal.tsx` (383L) | `PriceHistoryModal` (`isOpen`, `onClose`, `investments`, `onUpdateInvestment?`) | Modal pencatatan & grafik riwayat perubahan harga unit aset investasi. |
| `AIDiversificationModal.tsx` (495L) | `AIDiversificationModal` (`isOpen`, `onClose`, `investments`) | Modal analisis diversifikasi aset & profil risiko melalui `/api/analyze-diversification`. |

*(Catatan: Selain 53 komponen inti yang tercantum di atas, direktori `src/components/` juga mencakup **47 komponen spesialis tambahan** hingga genap **100 berkas** pada 5 Desember 2026: **Audit & Tutup Buku 7-Pilar** [`MonthlyClosingAuditPanel`, `DayBookRegisterPanel`, `TdsRegisterPanel`, `PartyLedgerReconPanel`, `PettyCashRegisterPanel`, `AccountingHistoryReview`, `AuditLogModal`, `BalanceSheetLiabilitiesModule`], **Master Data & Optimasi** [`MasterReferenceCatalogPanel`, `MasterSetupSheetReferencePanel`, `MasterDataAuditOptimizerPanel`, `CategorySubCategoryModal`, `AddBudgetModal`], **Analitik AI & Anomali** [`AiBudgetProjectionCard`, `AiCashflowDebtAllocationCard`, `AiCategorizationAssistantPanel`, `AiCategoryExpenseTrendChart`, `AiDebtStrategyDeepPanel`, `AiFinancialGoalTrackerCard`, `AiFinancialInsightsCard`, `AnomalyAutoInsightsPanel`, `AnomalyDistributionPieChart`, `AnomalyHistoryChatBox`, `AnomalySmartCleanupCard`, `AnomalyTopSummaryTooltip`, `CategoryAnomalyTrendChart`, `CategorySpikeSparkline`, `SmartCleanupTransactionDetailModal`], **Analitik Dashboard & Belanja** [`AnimatedKpiNumber`, `CashBankTrend6MonthsCard`, `CashFlowProjectionCard`, `Dashboard7DayVelocityAlertBanner`, `DashboardAnomalyAlertBanner`, `DashboardHealthScannerCard`, `ExpenseHierarchyTreemapCard`, `SpendingBreakdownCard`, `SpendingTrendsSection`], serta **Analitik Utang & Refinancing** [`AlternativeStrategySimulator`, `DebtAccelerationDashboard`, `DebtCategoryPieCard`, `DebtPaidRadialGauge`, `DebtPayoffCalendar`, `DebtPayoffTrendsChart`, `DebtToIncomeImpactGauge`, `InterestSavingsTipCard`, `KprInterestRateWhatIfCard`, `LoanBalanceTrendChart`, `RefinancingEligibilityCalculator`].)*

---

## 6. Cadangan, Keamanan Akun, & Diagnostik Database (5 Komponen)

| Berkas & Ukuran | Exports & `Props` | Peran Utama |
| :--- | :--- | :--- |
| `BackupDataModal.tsx` (526L) | `BackupDataModal` (`isOpen`, `onClose`, `currentUser`, `appData`, handler restore/reset) | Ekspor & impor file cadangan JSON terenkripsi PBKDF2 + AES-GCM-256 (`src/utils/cryptoBackup.ts`). |
| `AccountSecurityModal.tsx` | `AccountSecurityModal` (`isOpen`, `onClose`, `currentUser`, `onAccountDeleted`) | Pengaturan keamanan akun: ganti kata sandi (`POST /api/db/auth/change-password`), kebijakan privasi UU PDP, dan hapus akun permanen (`DELETE /api/db/me`). |
| `DatabaseDiagnostics.tsx` (145L) | `DatabaseDiagnostics` | Panel uji kesehatan koneksi Neon PostgreSQL & log server (`/api/db/health`, `/api/db/logs`). |
| `DatabaseSchemaFixer.tsx` (196L) | `DatabaseSchemaFixer` | Utilitas perbaikan skema kolom `users` & pembangunan ulang tabel (`/api/db/fix-users-schema`, `/api/db/rebuild-schema`). |
| `SchemaDebugModal.tsx` (295L) | `SchemaDebugModal` (`isOpen`, `onClose`, `initialTableName?`) | Inspektur kolom tabel PostgreSQL langsung dari `information_schema.columns` (`/api/db/schema`). |

---

## 7. Panduan Pengembangan Lanjutan (*Extension Guide*)

### 7.1 Menambah Tab / Modul Baru
1. Buat komponen baru di `src/components/<NamaTab>.tsx` dengan interface `Props` eksplisit dan gunakan `ErrorBoundary` saat merender di `src/App.tsx`.
2. Daftarkan item baru ke grup yang sesuai di `NAV_GROUPS` pada `src/App.tsx` (id unik, label Indonesia, dan ikon dari `lucide-react`).
3. Tambahkan percabangan render `activeTab === '<id-baru>'` di blok konten utama `App.tsx`.
4. Seluruh data finansial dan konfigurasi master wajib disinkronkan ke **Neon PostgreSQL** via `/api/db/sync` (`secureStorage` hanya untuk preferensi UI ringan non-finansial).

### 7.2 Menambah Kategori & Kode COA Baru
1. Tambahkan node ke `DEFAULT_CATEGORY_HIERARCHY` di `src/categoryHierarchy.ts` dengan `coaCode` valid.
2. Bila memakai kode akun baru, daftarkan pada `DEFAULT_COA_LIST` di `src/coaUtils.ts` sesuai rentang kelas (`1xxx` Aset, `2xxx` Liabilitas, `3xxx` Ekuitas, `4xxx` Pendapatan, `5xxx` Beban).
3. Pemakai eksisting otomatis menerima kategori default baru melalui `mergeMissingDefaultCategories()`.
4. Pastikan klasifikasi transaksi di `classifyTransaction()` (`src/utils/accountingEngine.ts`) tidak memperlakukan transaksi non-operasional (seperti transfer/utang/aset) sebagai `operating_income`/`operating_expense`.

### 7.3 Menambah Field Baru pada Transaksi atau Entitas Keuangan
1. Perbarui interface pada `src/types.ts`.
2. Tambahkan kolom baru di `src/db/schema.ts` **dan** pernyataan `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` di `ensureTablesExist()` (`src/server/schemaMigration.ts`).
3. Perbarui pemetaan domain di `src/server/syncDomainPlanner.ts` serta baca/tulis pada `GET /api/db/sync` dan `POST /api/db/sync` di `src/server/syncRoutes.ts` (dan `src/server/transactionRoutes.ts` bila terkait transaksi).
4. Perbarui normalisasi tanggal/angka bila field berupa tanggal (wajib gunakan `toLocalYYYYMMDD` / `parseLocalDate`, dilarang memakai `.toISOString().split('T')[0]`).

### 7.4 Menambah Endpoint Gemini AI Baru
1. Tambahkan route `POST /<endpoint-baru>` pada router domain yang sesuai di `src/server/ai/` (`coreAnalyticsRoutes.ts`, `reportingAndAnomalyRoutes.ts`, atau `planningAndDebtRoutes.ts`) — ketiganya otomatis digabung oleh `src/server/aiRoutes.ts`.
2. Gunakan helper bersama di `src/server/ai/shared.ts` (`requireGeminiApiKey`, `generateContentWithRetry`, `handleGeminiRouteError`):
   - Untuk tugas ringan/cepat dengan fallback deterministik: gunakan `gemini-2.5-flash` + `responseMimeType: "application/json"` + fungsi fallback lokal bila `GEMINI_API_KEY` kosong.
   - Untuk penalaran finansial terstruktur ketat: gunakan `gemini-4-hydrogen` + `thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }` + `responseSchema` lengkap, serta kembalikan status `503`/`502` secara eksplisit jika layanan AI tidak tersedia.
3. Jaga agar `GEMINI_API_KEY` hanya dibaca di sisi server (`process.env.GEMINI_API_KEY`), tidak pernah dikirim ke bundle frontend.

### 7.5 Panduan Optimasi Performa & Dataset Besar
1. **Pre-Indexing Periode (`buildSankeyPeriodIndex`)**: Hindari memfilter dan mengklasifikasikan ulang seluruh array `transactions` di dalam setiap perubahan tab filter; bangun `Map` indeks periode satu kali per perubahan `transactions`, lalu lakukan lookup `O(1)`.
2. **Transisi & Input Non-Blocking**: Bungkus pergantian periode berat dengan `React.startTransition` dan gunakan `useDeferredValue` untuk pencarian teks pada tabel bervolume besar.
3. **Paginasi DOM**: Batasi baris tabel awal (mis. `PAGE_SIZE = 100` pada `TransactionDrillDownTable`) agar ratusan/ribuan node DOM tidak dirender sekaligus saat pengguna mengeklik simpul besar.
4. **Hindari `JSON.parse(JSON.stringify(...))` di Loop/Render**: Gunakan *shallow object copy* (`{ ...item }`) saat menyiapkan salinan node/link untuk mutasi layout D3, serta kalkulasi *lazy* untuk pratinjau modal yang sedang tertutup.
5. **Debounced Cloud Sync (`450ms`)**: Kirim perubahan state melalui `POST /api/db/sync` dengan *payload signature deduplication*, `expectedRevision` (HTTP `409`), dan validasi double-entry/Period Lock (HTTP `422`).
