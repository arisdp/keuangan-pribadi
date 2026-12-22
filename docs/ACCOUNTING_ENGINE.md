# Mesin Perhitungan Keuangan Pribadi (Berbasis Master Kategori Tunggal)

Dokumen ini membedah seluruh aturan perhitungan keuangan pribadi, standar tanggal lokal, **Master Kategori sebagai Sumber Referensi Tunggal (*Single Source of Truth*, tanpa COA)**, klasifikasi 14 sifat transaksi, Neraca domain-native terpadu, Rekonsiliasi Saldo Dompet jujur, skema KPR, penyusutan aset tetap, perpajakan, zakat, strategi pelunasan utang, serta audit integritas buku besar dompet yang diimplementasikan di **Nusantara Wealth** (berpusat di `src/utils/accountingEngine.ts`, `src/categoryHierarchy.ts`, `src/utils/categoryMigrationEngine.ts`, `src/utils/categoryLedgerBalances.ts`, `src/utils/kprPresets.ts`, dan modul perhitungan laporan).

---

## 1. Standar Tanggal Lokal (Bebas Pergeseran UTC)

Untuk mencegah pergeseran tanggal H-1 akibat konversi `.toISOString()` pada zona waktu `UTC+7`/`UTC+8`/`UTC+9` (khususnya antara pukul `00:00` hingga `07:00` WIB), seluruh mesin perhitungan mewajibkan penggunaan utilitas tanggal lokal berikut:

- **`toLocalYYYYMMDD(dateInput?: Date | string)`**: Menghasilkan string `YYYY-MM-DD` berdasarkan komponen `getFullYear()`, `getMonth() + 1`, dan `getDate()` waktu lokal perangkat.
- **`parseLocalDate(dateStr: string)`**: Mem-parsing string `YYYY-MM-DD` (atau ISO ber-prefix tanggal) menjadi objek `Date` pada `00:00:00` waktu lokal tanpa tafsir UTC midnight.
- **`normalizeLedgerDateYYYYMMDD(dateStr?: string)`**: Menormalkan format tanggal jurnal yang masuk menjadi `YYYY-MM-DD` yang konsisten untuk pengelompokan periode bulanan (`YYYY-MM`) maupun tahunan (`YYYY`).

---

## 2. Master Kategori sebagai Sumber Referensi Tunggal (`src/categoryHierarchy.ts` & `src/utils/categoryMigrationEngine.ts`)

Sejak **Refaktor Arsitektur v2.8**, seluruh perhitungan, penganggaran, laporan keuangan, audit integritas, dan ekspor membaca **satu referensi tunggal**: pohon **Master Kategori (`masterCategories`)** tanpa ketergantungan pada *Chart of Accounts* (COA).

### 2.1 Struktur Node Kategori Stabil (`CategoryNode`)
Setiap daun kategori pada `masterCategories` memiliki:
- **`id` (`categoryId`)**: Identitas permanen yang disimpan pada `transactions.category_id`, `budgets.category_id`, `recurring_transactions.category_id`, dan `savings_goals.category_id`.
- **`name`**: Nama tampilan aktif (dibersihkan dari tag bracket COA lama via `stripLegacyCoaBracket()`). Mengganti nama kategori melalui `renameCategoryNode()` otomatis memperbarui tampilan di seluruh transaksi & laporan secara *live* tanpa kehilangan riwayat.
- **`aliases`**: Daftar nama historis sebelum *rename*, sehingga pencocokan data lama atau impor CSV/PDF tetap terhubung ke `categoryId` yang sama.
- **`systemRole` (`CategorySystemRole`)**: Peran semantik permanen yang bertahan meski pengguna mengubah nama kategori (contoh: `operating_income`, `operating_expense`, `investment_dividend`, `investment_realized_gain`, `investment_realized_loss`, `investment_buy`, `investment_sell`, `investment_fee`, `debt_interest`, `debt_principal`, `kpr_interest`, `kpr_principal`, `kpr_closing_cost`, `fixed_asset_buy`, `fixed_asset_depreciation`, `fixed_asset_appreciation`, `internal_transfer`, `emergency_fund`, `equity_opening`, `reimbursable_advance`, `receivable_collection`, `customer_advance`).
- **`isArchived`**: Arsip non-destruktif; kategori yang diarsipkan disembunyikan dari form input baru & saran anggaran aktif, namun tetap terbaca utuh pada laporan historis.

### 2.2 Resolusi Kategori O(1) & Migrasi Idempoten (`v1`)
- **`buildCategoryLookupIndex(hierarchy)`** (berbasis `WeakMap` cache) + **`resolveCategoryReference({ categoryId, category, type }, hierarchy)`** mencocokkan referensi transaksi/anggaran secara deterministik dengan urutan: (1) `categoryId` persis → (2) nama aktif *case-insensitive* → (3) `aliases` historis → (4) fallback aman tanpa kehilangan nominal.
- **`migrateWorkspaceToCategorySingleReference()`** (`src/utils/categoryMigrationEngine.ts`, `CURRENT_CATEGORY_MIGRATION_VERSION = 1`) dijalankan otomatis & idempoten saat login PostgreSQL maupun pemulihan backup terenkripsi: menormalisasi pohon kategori, mengisi `categoryId` pada transaksi/anggaran/rutin/target lama, dan mengisi `financialImpact` (`'income' | 'expense' | 'neutral'`) pada entri penyesuaian/pembalik lama.
- **Status Penghapusan Modul COA Lama**: `src/coaUtils.ts`, `src/utils/accountingLedger.ts`, `src/utils/setupSheetReference.ts`, `D3CoaInteractiveTree.tsx`, dan `MasterSetupSheetReferencePanel.tsx` telah dihapus seluruhnya dari repositori. Log perubahan master dipindahkan ke modul mandiri `src/utils/masterChangeLog.ts` dan pemindaian anomali transaksi (`scanLedgerAnomalies`, `computeAdjustmentAccrualWindow`) dipusatkan di `src/utils/accountingEngine.ts`. Seluruh antarmuka pengguna kini bersih 100% dari istilah COA maupun PSAK.

---

## 3. Klasifikasi Perhitungan Transaksi (`classifyTransaction`)

Setiap objek `Transaction` diklasifikasikan oleh `classifyTransaction(tx, masterCategories?)` (memprioritaskan `category.systemRole` agar kebal terhadap *rename* kategori) menjadi salah satu dari **14 `TransactionAccountingNature`**:

1. `operating_income`: Pendapatan operasional riil (`type === 'income'` dengan `receiptType === 'operating_income'` / kosong).
2. `operating_expense`: Beban operasional riil (`type === 'expense'`) di luar pelunasan pokok utang, pembelian aset tetap, talangan piutang, atau transfer internal.
3. `reimbursable_advance`: Pengeluaran talangan/reimburse yang menjadi piutang (ditautkan saat pelunasan melalui `linkedReimbursementSourceTxId`). Dihitung ke Piutang Aktif di Neraca, bukan beban operasional.
4. `receivable_collection`: Penerimaan pelunasan piutang (`receiptType === 'receivable_collection'`), mengurangi saldo Piutang Aktif (masuk Arus Kas Operasi, bukan pendapatan operasional).
5. `customer_advance`: Penerimaan uang muka atau dana titipan (`receiptType === 'customer_advance'`), dicatat sebagai kewajiban Uang Muka/Titipan di Neraca (masuk Arus Kas Operasi, bukan pendapatan operasional).
6. `internal_transfer`: Pemindahan dana antar akun likuid milik sendiri (`Mutasi Keluar`/`Mutasi Masuk`), netral terhadap Laba-Rugi dan Net Worth.
7. `debt_principal_pay`: Pembayaran pokok utang/cicilan kartu kredit/KTA/KPR (mengurangi kas dan mengurangi liabilitas).
8. `debt_proceeds`: Pencairan pinjaman baru (`cash`, `direct_asset`, atau `direct_expense`), bukan pendapatan.
9. `emergency_fund_transfer`: Penyetoran atau penarikan antara rekening kas dan kantong Dana Darurat.
10. `investment_buy`: Pembelian instrumen investasi (reklasifikasi dari Kas/Bank/E-Wallet ke Aset Investasi).
11. `investment_sell`: Penjualan/pencairan instrumen investasi (mengurangi modal investasi sebesar `investmentCostBasis`, mengakui `investmentFeeOrTax` sebagai biaya jual, dan memisahkan laba/rugi terealisasi di luar surplus operasional).
12. `fixed_asset_buy`: Perolehan aset tetap/properti/kendaraan.
13. `equity_injection`: Penyesuaian saldo awal/ekuitas, masuk Arus Kas Pendanaan (`equityInflows`), tidak masuk Laba-Rugi.
14. `non_cash_adjustment`: Penyesuaian non-kas seperti penyusutan akhir tahun (`fixed_asset_depreciation`), akrual bunga (`accrued_interest`), `subledger_posting`, `reconciliation` terkonfirmasi bukti, `year_end_closing` (`financialImpact: 'neutral'`), dan entri pembalik *immutable* (`reversal`). Dampak Laba-Rugi ditentukan oleh `tx.financialImpact` (`'income' | 'expense' | 'neutral'`).

---

## 4. Laporan Keuangan Utama & Konsistensi Lintas Laporan (`Rp 0` Selisih)

### 4.1 Laporan Laba-Rugi Operasional (`calculateIncomeStatementSummary` & `calculateMonthlyIncomeStatementSeries`)
- **Pendapatan Operasional**: Jumlah seluruh transaksi `operating_income` plus entri `subledger_posting` / `reversal` bertanda dengan `financialImpact === 'income'`.
- **Beban Operasional**: Jumlah seluruh transaksi `operating_expense` ditambah **porsi bunga KPR/pinjaman (`interestPart`)** dari `resolveDebtInstallmentAccounting()`, biaya/pajak jual investasi (`investmentFeeOrTax`), penyusutan non-kas bertanda, akrual bunga bertanda, dan entri `subledger_posting`/`reversal` dengan `financialImpact === 'expense'`.
- **Pengelompokan Berbasis `categoryId` Tanpa Tag `[xxxx]`**: `calculateMonthlyIncomeStatementSeries(transactions, monthsBack, anchorDate, preIndexedByMonth, masterCategories)` mengelompokkan baris berdasarkan `categoryId` (dengan nama tampilan aktif hasil *rename*) tanpa awalan kode COA `[5810]`/`[4320]`/`[5970]`/`[5910]`/`[5950/5960]`, serta menyertakan penyesuaian bertanda agar $\sum \text{baris kategori} \equiv \text{Total Pendapatan / Total Beban}$ tepat `Rp 0`.
- **Pemisahan Angsuran KPR (`calculateKprInstallmentBreakdown`)**:
  - `principalPart` → mengurangi saldo liabilitas utang KPR (ditautkan ke `principalCategoryId`, masuk Arus Kas Pendanaan / Neraca, **bukan** beban Laba-Rugi).
  - `interestPart` → diakui sebagai beban bunga KPR (ditautkan ke `interestCategoryId`, masuk Laporan Laba-Rugi & Arus Kas Operasi).
- **Surplus / Tabungan Bersih (*Net Operating Savings*)**:
  $$\text{NetSavings} = \text{OperatingIncome} - \text{OperatingExpense}$$
  > **Catatan Audit**: Transfer ke tabungan/dana darurat maupun pembelian investasi **tidak** dikurangkan lagi dari `NetSavings` dan **tidak** dihitung dua kali sebagai beban operasional.

### 4.2 Laporan Arus Kas 3 Pilar (`calculateCashFlowSummary`)
Mengelompokkan aliran kas **tunai/bank/e-wallet riil** menjadi 3 aktivitas:
1. **Arus Kas Operasi (*Operating Cash Flow*)**:
   - Arus masuk dari `operating_income`, `receivable_collection`, dan `customer_advance` pada akun non-kredit.
   - Arus keluar dari `operating_expense` **hanya pada akun kas/bank/e-wallet** (pengeluaran via `credit_card` atau `paylater` dikecualikan agar tidak menghitung beban non-tunai sebelum kas benar-benar keluar), ditambah porsi bunga pinjaman/KPR.
2. **Arus Kas Investasi (*Investing Cash Flow*)**:
   - Arus masuk: `investment_sell`, dividen/kupon tunai.
   - Arus keluar: `investment_buy`, `fixed_asset_buy`, serta biaya perolehan awal properti tunai.
3. **Arus Kas Pendanaan (*Financing Cash Flow*)**:
   - Arus masuk: `debt_proceeds`, `equity_injection`.
   - Arus keluar: `debt_principal_pay` (pelunasan pokok utang, tagihan kartu kredit/paylater ketika dibayar dengan kas/bank, dan pokok angsuran KPR).

### 4.3 Neraca Domain-Native Terpadu & Rekonsiliasi Saldo Dompet Jujur (`calculateBalanceSheet` & `calculateCategoryLedgerBalances`)
Seluruh aplikasi (**Dashboard, ReportsTab, CFP Ratios, Tutup Buku Bulanan, Ekspor PDF, Ekspor Excel 8-Sheet, dan Lampiran SPT**) kini memanggil **satu jalur tunggal** `calculateBalanceSheet(accounts, emergencyTransactions, investments, debts, fixedAssets, transactions?)` tanpa percabangan COA/jurnal yang sebelumnya menyebabkan angka berbeda antar layar:

$$\text{Total Aset} = \text{Kas \& Bank} + \text{Dana Darurat} + \text{Piutang Aktif} + \text{Portofolio Investasi (Buyback NRV)} + \text{Nilai Buku Bersih Aset Tetap}$$
$$\text{Total Liabilitas} = \text{Tagihan Kartu Kredit/PayLater} + \text{Uang Muka / Dana Titipan} + \text{Total Sisa Pokok Utang (KTA, Pinjaman, KPR)}$$
$$\text{Kekayaan Bersih (Equity / Net Worth)} = \text{Total Aset} - \text{Total Liabilitas}$$

- **Piutang Aktif (`calculatePendingReceivables`)**: Menghitung saldo bersih piutang talangan (`reimbursable_advance`) dikurangi pelunasan tertaut (`receivable_collection` via `linkedReimbursementSourceTxId`) secara eksak; turut masuk ke kode harta SPT `021`.
- **Uang Muka / Dana Titipan (`calculateCustomerAdvancesLiability`)**: Menghitung liabilitas lancar atas dana titipan/uang muka belum diselesaikan; turut masuk ke kode utang SPT `109` sehingga `spt.netHartaSpt === bs.equity` (`Rp 0` selisih).
- **Kejujuran Keseimbangan (`isBalanced`) & `calculateCategoryLedgerBalances` (`src/utils/categoryLedgerBalances.ts`)**:
  - Tidak lagi menggunakan angka pengisi diam-diam (*silent equity plug*).
  - Memverifikasi setiap dompet/rekening terhadap saldo mutasi buku besar (`calculateAccountGLBalance(acc, transactions)`), menghasilkan `walletReconciliations`, `unreconciledWalletCount`, `totalWalletVariance`, `categoryRows` (rekap aktivitas 1-to-1 per `categoryId`), `positionRows` (posisi aset & liabilitas identik Neraca), dan flag `isReconciled`.
  - Pada `calculateBalanceSheet`, `isBalanced` bernilai `true` hanya apabila seluruh dompet terrekonsiliasi (`variance === 0`) saat `transactions` diteruskan (atau `null` bila dipanggil tanpa `transactions`).

**Mekanisme Anti-Double-Counting Properti KPR**:
- Ketika utang bertipe KPR masih berjalan, nilai basis aset tetap yang disinkronkan oleh `syncKprDebtsToFixedAssets()` adalah:
  $$\text{BasisEkuitasKPR} = \begin{cases} \text{NilaiPerolehanPenuh}, & \text{jika KPR lunas (`kprIsPaidOff === true`)} \\ \max(0, \text{NilaiPerolehanPenuh} - \text{SisaPokokKPR}), & \text{jika KPR masih berjalan} \end{cases}$$
- Dengan demikian, ketika Neraca menghitung `Total Aset - Total Liabilitas`, ekuitas rumah yang terhitung tidak tumpang tindih dengan utang pokok KPR.

### 4.4 Valuasi Investasi Mark-to-Market & Emas Dual-Pricing (`src/utils/goldPricing.ts`)

1. **Pemisahan Harga Perolehan vs Nilai Pasar (Domain-Native)**:
   - `initialCapital` mencatat murni *Cost Basis* (total modal pembelian yang belum dilepas).
   - Selisih nilai pasar berjalan (*Mark-to-Market* belum terealisasi = `marketValue - initialCapital`) langsung tercermin pada **Neraca** tanpa mencemari **Laporan Laba-Rugi Operasional** sebelum aset benar-benar dijual.
   - Saat pelepasan (`investment_sell`), transaksi menyimpan snapshot `investmentCostBasis` dan `investmentFeeOrTax` sehingga laba/rugi terealisasi (`netProceeds - investmentCostBasis`) dilaporkan secara terpisah dari surplus operasional.
2. **Emas / Logam Mulia Dual-Pricing (`src/utils/goldPricing.ts`)**:
   - **Harga Beli (*Buy / Ask*)**: Disimpan di `purchaseUnitPrice` (harga beli rata-rata tertimbang) dan `marketBuyPrice` (referensi harga beli pasar terkini) untuk membentuk `initialCapital`.
   - **Harga Jual / *Buyback* (*Sell / Bid*)**: Disimpan di `currentUnitPrice` / `unitPrice` sebagai sumber valuasi bersih (*Net Realizable Value*) melalui `getInvestmentEffectiveMarketValue(inv)` di Dashboard, Neraca, Grafik ROI D3, Zakat Mal, SPT, Excel 8-Sheet, dan PDF/CSV.
   - **Spread & Titik Impas (BEP)**: `spreadPerUnit = marketBuyPrice - buybackPrice`; `gapToBreakEvenPerUnit = max(0, avgBuyPrice - buybackPrice)`. Keuntungan hanya muncul positif setelah harga *buyback* melampaui Harga Beli Rata-Rata.
   - **Pembelian Ulang (DCA & Re-buy dari 0)**: DCA menjaga harga buyback tetap utuh kecuali diperbarui eksplisit; pembelian ulang setelah terjual habis (`qty === 0`) otomatis mereset harga buyback lama.

---

## 5. Proyeksi Kekayaan Bersih 6+3 Bulan (`calculateNetWorthTrendWithProjection`)

1. **Histori Aktual 6 Bulan (`calculateNetWorthHistory6Months`)**:
   - Melakukan *rollback* mundur dari posisi aset & liabilitas saat ini berdasarkan arus transaksi historis tiap bulan (`YYYY-MM`) untuk 6 bulan terakhir.
2. **Proyeksi 3 Bulan ke Depan**:
   - Menghitung kemiringan (*slope*) regresi linear dari 6 titik historis Net Worth melalui `computeLinearRegressionSlope()`.
   - Menghitung rata-rata arus kas operasional bersih bulanan (3–6 bulan).
   - Memadukan proyeksi dengan bobot seimbang (**50% tren regresi linear historis + 50% rata-rata surplus operasional bulanan**) untuk memproyeksikan titik bulan +1, +2, dan +3.

---

## 6. Rasio Kesehatan Keuangan CFP (`calculateCFPFinancialHealthRatios`) & Likuiditas

Keempat rasio standar *Certified Financial Planner* dihitung sebagai berikut:

| Rasio | Rumus | Ideal (`healthy`) | Waspada (`warning`) | Kritis (`danger`) |
| :--- | :--- | :--- | :--- | :--- |
| **Debt-to-Income (DTI)** | `totalMonthlyDebtService / avgMonthlyIncome * 100%` | `<= 30%` | `> 30% s.d. 40%` | `> 40%` |
| **Savings Ratio** | `(avgMonthlyIncome - avgMonthlyExpense) / avgMonthlyIncome * 100%` | `>= 20%` | `10% s.d. < 20%` | `< 10%` |
| **Emergency Fund Coverage** | `totalEmergencyFund / avgMonthlyExpense` (dalam bulan) | `>= 6 bulan` | `3 s.d. < 6 bulan` | `< 3 bulan` |
| **Liquidity / Current Ratio** | `(liquidCash + emergencyBalance) / currentLiabilities` | `>= 1.5x` | `1.0x s.d. < 1.5x` | `< 1.0x` |

- **Definisi Kewajiban Lancar (`currentLiabilities`)**:
  - Pada `calculateCFPFinancialHealthRatios`: menggunakan total tagihan berjalan `credit_card` dan `paylater` (mengecualikan pokok utang jangka panjang seperti KPR).
  - Pada `LiquidityProjectionCard`: menggunakan `creditPaylaterLiabilities + shortTermDebtPortion`, di mana `shortTermDebtPortion = sum(min(debt.balance, debt.minPayment * 12))` agar kewajiban cicilan 12 bulan ke depan tercermin akurat.
- **Skor Kesehatan (0–100)**: Dimulai dari `100`, dikurangi `25` poin untuk setiap rasio berstatus `danger` dan `12` poin untuk setiap rasio berstatus `warning` (batas bawah `0`).

---

## 7. Penyusutan Akhir Tahun Otomatis Aset Tetap

- Fungsi `calculateAssetDepreciation()` (overloaded untuk per-aset dan agregat) menghitung akumulasi penyusutan metode garis lurus (*straight-line*) dengan memperhitungkan `usefulLifeYears`, `salvageValue`, dan `rateEffectiveDate` (untuk perubahan nilai/tarif di tengah masa manfaat).
- `computePendingYearEndFixedAssetDepreciations()` mendeteksi apakah tahun buku yang telah berakhir memiliki beban penyusutan yang belum dijurnal.
- `buildSyncedFixedAssetDepreciationAdjustment()` dan `buildBatchSyncedFixedAssetDepreciationAdjustments()` membuat entri penyesuaian non-kas berbasis kategori (`adjustmentType: 'fixed_asset_depreciation'`, `categoryId` kategori Penyusutan Aset Tetap, dan `financialImpact: 'expense'` tanpa kode COA) sekaligus memajukan `rateEffectiveDate` aset ke awal periode berikutnya agar tahun yang sama tidak disusutkan dua kali.

---

## 8. Skema KPR & Biaya Penutupan (`src/utils/kprPresets.ts` & `KprAmortizationChart.tsx`)

- **Biaya Penutupan (`calculateKprClosingCosts`)**: Menghitung rincian `dpAmount`, `bphtbTax` (Bea Perolehan Hak atas Tanah dan Bangunan setelah NPOPTKP sesuai preset), `provisiAmount`, `notaryFee`, `insuranceFee`, `adminFee`, serta total kebutuhan kas awal (*cash to close*).
- **3 Skema Amortisasi (`computeKprSchedule`) & IRR Aktuaria (`solveFlatToEffectiveApr`)**:
  1. **`annuity` (Anuitas/Efektif)**: Angsuran bulanan tetap dengan rumus $P \cdot \frac{r(1+r)^n}{(1+r)^n - 1}$, di mana porsi bunga menurun dan porsi pokok meningkat tiap bulan (termasuk varian anuitas tahunan BTN FLPP `calcAnnualRestAnnuityPayment`).
  2. **`tiered` (Berjenjang / Fixed-then-Floating)**: Menghitung suku bunga *fixed* pada tahun-tahun awal (termasuk dukungan `fixedYears = 0`) dan beralih ke suku bunga *floating* pada sisa tenor dengan re-amortisasi sisa pokok.
  3. **`flat` (Bunga Tetap)**: Pokok bulanan tetap ($P/n$, dengan penyesuaian pembulatan bulan terakhir) dan bunga dihitung konstan terhadap pokok awal ($P \cdot r_{annual} / 12$). Konversi ke bunga efektif tahunan (APR) menggunakan biseksi **IRR bulanan aktuaria eksak** (`solveFlatToEffectiveApr` di `src/utils/debtStrategyAnalytics.ts`) agar konsisten di seluruh kartu KPR & analitik utang.
- **Preset Pinjaman Digital / KTA (`DebtTab.tsx` & `App.tsx`)**: Mencatat `debt.balance = principal` (pokok asli, bukan pokok + bunga masa depan) dan memposting transaksi pendamping `direct_expense` berbasis kategori `Biaya Admin / Bank` (`categoryId` terikat) untuk biaya admin potong plafon sehingga saldo utang & neraca selalu cocok 100% sejak Hari ke-0 tanpa bunga ganda.

---

## 9. Pajak Penghasilan (UU HPP 2026) & Zakat Mal / Profesi

### 9.1 Kalkulator Pajak Penghasilan Pribadi (`TaxCalculatorCard.tsx`)
Menghitung estimasi pajak tahunan pribadi berdasarkan histori pemasukan tahun terpilih untuk **2 profil wajib pajak orang pribadi** dengan **pemisahan penghasilan investasi PPh Final / Bebas Pajak (`final`/`exempt`, termasuk keuntungan pelepasan investasi) vs penghasilan progresif (`progressive`)**:
1. **Karyawan (PPh 21)**: Pengurangan Biaya Jabatan (`5%` maks Rp 6.000.000/tahun) + pengurang tambahan → PTKP (`TK/0` Rp 54 jt s.d. `K/3` Rp 72 jt) → PKP dibulatkan ke bawah ribuan penuh (Pasal 17 ayat 4 UU PPh) → 5 lapis tarif progresif UU HPP (`5%`, `15%`, `25%`, `30%`, `35%`).
2. **Pekerja Bebas / Freelance (NPPN 50%)**: Penghasilan neto `50%` dari bruto dikurangi pengurang tambahan dan PTKP → **5 lapis penuh tarif progresif UU HPP**.

### 9.2 Kalkulator Zakat Mal & Zakat Profesi (`ZakatCalculatorCard.tsx` di `ReportsTab`)
- **Zakat Mal (Harta, 2,5%)**: Menjumlahkan Kas/Bank + Portofolio Investasi (berbasis valuasi buyback NRV `getInvestmentEffectiveMarketValue`) + Dana Darurat, lalu dikurangi utang jangka pendek jatuh tempo (`calculateCreditPaylaterBills(accounts)`). Nisab mengacu pada 85 gram emas (otomatis mendeteksi harga buyback emas portofolio bila tersedia).
- **Zakat Profesi (Penghasilan, 2,5%)**: Mendukung dua standar resmi Indonesia:
  1. **Standar BAZNAS RI (Default)**: `(85 gram emas × harga emas) / 12` per bulan.
  2. **Qiyas Pertanian (MUI)**: `522 kg beras × harga beras` per penerimaan/bulan (tidak dibagi 12).

---

## 10. Strategi Pelunasan Utang (`DebtPriorityScheduler.tsx` & `AiAnalysisTab.tsx`)

- Mendukung metode **Avalanche** (urutkan bunga tahunan `interestRate` tertinggi lebih dulu -> paling hemat total bunga) dan **Snowball** (urutkan sisa saldo `balance` terkecil lebih dulu -> kemenangan psikologis cepat).
- Menggunakan mekanisme **Freed Monthly Payment Rollover**: ketika satu pos utang mencapai saldo `0`, seluruh anggaran cicilan minimum + dana ekstra yang sebelumnya dialokasikan ke utang tersebut otomatis digulirkan ke utang prioritas berikutnya pada bulan yang sama/berikutnya hingga seluruh utang lunas.

---

## 11. Audit Integritas Buku Besar Dompet, Net Worth Roll-Forward, Valas, & Kategori (`auditLedgerIntegrity`, `auditNetWorthRollForward`, `auditMultiCurrencyExposure`)

1. **`calculateAccountGLBalance(account, transactions)`**: Merekonstruksi saldo akhir buku besar setiap dompet/rekening dari `startingBalance` ditambah/dikurangi seluruh `getTransactionAccountDelta()` yang merujuk rekening tersebut.
2. **`auditNetWorthRollForward(...)` (`src/utils/netWorthRollForwardAudit.ts`)**: Membandingkan perubahan kekayaan bersih aktual sejak snapshot sebelumnya (`currentNetWorth - baselineSnapshot.netWorth`) terhadap perubahan yang dapat dijelaskan transaksi periode tersebut (`operatingSurplus + equityInjections + valuationDelta + fxRevaluationDelta`). Dengan pencatatan eksplisit `foreignCurrencyExposureIdr` dan `fxSnapshotRates` pada `NetWorthSnapshot`, perubahan kurs valas yang sah tidak memicu peringatan selisih palsu, sementara perubahan manual saldo utang, dana darurat, atau dompet tanpa transaksi langsung terdeteksi di `IntegrityReport`.
3. **`auditMultiCurrencyExposure(accounts, fxRates)` (`src/utils/netWorthRollForwardAudit.ts`)**: Memeriksa setiap rekening valas non-IDR (`foreignBalance * currentFxRate` vs `currentBalance`), menyertakan `fxExposure` pada hasil `calculateBalanceSheet()`, dan menyediakan perbaikan 1 klik di `IntegrityReport` saat kurs berubah.
4. **`auditLedgerIntegrity(transactions, accounts)`** & **`auditMasterDataHealth(...)`**: Memeriksa:
   - Selisih antara saldo `currentBalance` dompet vs saldo rekonstruksi mutasi (`calculateAccountGLBalance`).
   - Transaksi yatim (*orphan*) yang merujuk `accountId` tidak valid atau kosong.
   - Duplikat ID dan duplikat identik harian (*same-day duplicate*).
   - Transaksi atau anggaran yang belum terpetakan ke `categoryId` / `aliases` pada `masterCategories` (tanpa penalti atau peringatan COA palsu).
3. **`previewSafeAnomalyCleanupImpact()` & `buildTransactionDeletionPlan()`**: Mempratinjau dampak saldo akun, sisa utang, dan nilai investasi sebelum menghapus/membersihkan entri anomali, termasuk pemulihan proporsional unit dan `initialCapital` investasi ketika transaksi `investment_buy`/`investment_sell` dibatalkan.

### Kontrol Konsistensi Laporan & Pelepasan Investasi

- Porsi bunga cicilan dibatasi pada nilai pembayaran; sisa pembayaran dialokasikan ke pokok agar total mutasi, pengurangan utang, dan arus kas sama dengan transaksi. Seluruh tampilan laporan memakai normalisasi yang sama.
- Penjualan investasi menyimpan snapshot `investmentCostBasis` dan `investmentFeeOrTax` pada transaksi. Selisih terealisasi (`netProceeds - investmentCostBasis`) dilaporkan terpisah dari pendapatan dan beban operasional. Transaksi historis tanpa snapshot cost basis ditandai di **Integritas Dataset** agar dapat dikonfirmasi manual tanpa ditebak otomatis.
- **Jaminan Kesamaan Lintas Laporan (`crossReportConsistency.test.ts`)**: Neraca di `DashboardTab`, `ReportsTab`, `calculateCFPFinancialHealthRatios`, `calculateCategoryLedgerBalances` (termasuk tabel Neraca Saldo Debit/Kredit), `monthlyClosingAudit`, PDF `exportFinancialReports`, `excelAndSptExporter` (8-sheet + SPT `netHartaSpt`), dan `LaporanLabaRugi` seluruhnya membaca mesin domain-native berbasis `categoryId` yang sama sehingga cocok tanpa selisih, bahkan setelah kategori diganti namanya.
- Tab **Integritas Dataset** menampilkan penjualan lama tanpa cost basis serta perbedaan saldo utang terhadap transaksi pembukaan dan pelunasan. Hasil “konsisten dengan histori” hanya cocok dengan data internal, bukan konfirmasi broker atau surat saldo kreditur.

### Referensi pola implementasi (bukan sumber otoritatif SAK/PSAK)

- [Money Manager EX `StockModel.cpp`](https://github.com/moneymanagerex/moneymanagerex/blob/1581fce40bd4467f7742f35e88021413af0ce9b3/src/model/StockModel.cpp) menghitung laba/rugi terealisasi memakai rata-rata harga perolehan saham dan biaya transaksi.
- [Paisa `sheets.md`](https://github.com/ananthakumaran/paisa/blob/e461de91bcd7773fc3a057fa04a397564aa10062/docs/reference/sheets.md) mendokumentasikan FIFO yang mengalokasikan penjualan ke posting pembelian tertua.
- [Ghostfolio `portfolio-calculator.ts`](https://github.com/ghostfolio/ghostfolio/blob/040b121c2d7438355d84c4cbad2628a9960c6a61/apps/api/src/app/portfolio/calculator/portfolio-calculator.ts) menghitung valuasi dan performa dari aktivitas beli/jual secara kronologis.
- [Firefly III `TransactionGroupRepository.php`](https://github.com/firefly-iii/firefly-iii/blob/cb8f968da72ac11d177986ca8d7028b66fcb209e/app/Repositories/TransactionGroup/TransactionGroupRepository.php) mengelompokkan mutasi yang terhubung sebagai satu transaksi/grup.

Pola-pola tersebut membantu desain audit trail dan alokasi biaya, tetapi berbeda ruang lingkup dan tidak membuktikan kepatuhan standar akuntansi formal.

---

## 12. Alur Kerja `AccountingEngine` (Panduan Teknis Pengembang Bahasa Indonesia)

Bagian ini menjadi peta pemeliharaan kode bagi tim pengembang untuk memahami urutan pemrosesan data dari transaksi mentah hingga menjadi 13 laporan keuangan, visualisasi Sankey, dan audit integritas dompet.

### 12.1 Diagram Alir End-to-End `AccountingEngine`

```text
  [1] Raw Transaction[] / Account[] / Debt[] / FixedAsset[] / InvestmentAsset[] / MasterCategories
         │
         ▼
  [2] Normalisasi Tanggal, Nominal & Resolusi Master Kategori Tunggal
         ├── normalizeLedgerDateYYYYMMDD(tx.date)      <-- Bounded Map Cache (4096) + fast-path YYYY-MM-DD
         ├── resolveCategoryReference(tx, categories)  <-- WeakMap O(1): categoryId -> name -> aliases -> systemRole
         └── normalizeAbsAmount(tx.amount)
         │
         ▼
  [3] Klasifikasi Transaksi (`classifyTransaction(tx, masterCategories)`) -> 14 Nature
         ├── operating_income / operating_expense
         ├── reimbursable_advance / receivable_collection / customer_advance
         ├── internal_transfer / equity_injection / non_cash_adjustment (via financialImpact)
         ├── emergency_fund_transfer / investment_buy / investment_sell / fixed_asset_buy
         └── debt_proceeds / debt_principal_pay
                                    │
                                    ▼ (khusus angsuran utang/KPR)
                             resolveDebtInstallmentAccounting(tx, debt)
                               ├── principalPayAmount -> mengurangi Liabilitas (principalCategoryId)
                               └── interestExpenseAmount -> masuk Beban Bunga (interestCategoryId)
         │
         ├────────────────────────────────────────────────────────┐
         ▼                                                        ▼
  [4A] Pipeline Laporan Resmi Terpadu                       [4B] Pipeline Sankey O(1) (`cashFlowSankey.ts`)
         ├── calculateIncomeStatementSummary()                     ├── buildSankeyPeriodIndex(transactions)
         ├── calculateMonthlyIncomeStatementSeries()               │     ├── all[] (pre-classified nature)
         ├── calculateCashFlowStatement() (3 Pilar Tunai)          │     ├── byMonth Map<YYYY-MM, Entry[]>
         ├── syncKprDebtsToFixedAssets() (Anti-Double-Count)       │     ├── byQuarter Map<YYYY-QQ, Entry[]>
         ├── calculateBalanceSheet() (Domain-Native Tunggal)       │     └── byYear Map<YYYY, Entry[]>
         ├── calculateCategoryLedgerBalances() (Dompet & Kategori) ├── lookupSankeyPeriodEntries() -> O(1)
         ├── calculateCFPFinancialHealthRatios()                   └── aggregatePeriodCashFlowIndexed()
         └── calculateNetWorthTrendWithProjection()                      ├── SankeyCashFlowSummary (KPI)
                                                                         ├── SankeyFlowChart (d3-sankey)
                                                                         └── TransactionDrillDownTable
         │
         ▼
  [5] Otomasi Akhir Tahun & Audit Dompet (`App.tsx` & `AccountingIntegrityModal`)
         ├── computePendingYearEndFixedAssetDepreciations() (`categoryId` + `financialImpact: 'expense'`)
         └── auditLedgerIntegrity() + calculateAccountGLBalance() + calculateCategoryLedgerBalances()
```

### 12.2 Tahapan Eksekusi & Tanggung Jawab Modul

1. **Tahap Normalisasi & Resolusi Kategori (`normalizeLedgerDateYYYYMMDD`, `resolveCategoryReference`)**:
   - Seluruh tanggal wajib dinormalkan ke string lokal `YYYY-MM-DD`. Jangan pernah menggunakan `new Date().toISOString().split('T')[0]`.
   - Seluruh pengelompokan laporan, anggaran, dan pivot wajib menyelesaikan kategori lewat `resolveCategoryReference()` agar *rename* kategori langsung tampil konsisten tanpa memecah data historis.
2. **Tahap Klasifikasi (`classifyTransaction`)**:
   - Memprioritaskan `systemRole` dari `masterCategories` yang diikat oleh `categoryId`, dilengkapi fallback untuk `receiptType`, tautan `linkedDebtId`/`linkedInvestmentId`/`linkedFixedAssetId`, dan `financialImpact` pada `isAdjustment`.
   - Aturan emas pemeliharaan: **transaksi mutasi aset/liabilitas (`transfer`, `reimbursable_advance`, `receivable_collection`, `customer_advance`, `debt_principal_pay`, `debt_proceeds`, `investment_buy`, `equity_injection`, `non_cash_adjustment` netral) tidak boleh masuk sebagai `operating_income` atau `operating_expense` di Laporan Laba-Rugi**.
3. **Tahap Pemisahan Utang & KPR (`resolveDebtInstallmentAccounting` & `syncKprDebtsToFixedAssets`)**:
   - Untuk angsuran utang ber-bunga/KPR, engine membaca `tx.linkedKprBreakdown` (`principalPart`, `interestPart`, `principalCategoryId`, `interestCategoryId`) agar Laba-Rugi hanya menanggung beban bunga, sementara Neraca dan Arus Kas Pendanaan mencatat pengurangan pokok.
   - Pada sisi Aset Tetap, `syncKprDebtsToFixedAssets` mengunci nilai basis properti KPR pada porsi ekuitas bersih (`NilaiPerolehan - SisaPokokKPR`) selama KPR aktif agar tidak terjadi pengurangan dua kali di Neraca.
4. **Tahap Mutasi Saldo & Rekonstruksi Dompet (`getTransactionAccountDelta` & `calculateAccountGLBalance`)**:
   - Setiap transaksi menghasilkan delta terarah untuk akun likuid (`cash`, `bank`, `e-wallet`) maupun akun kredit (`credit_card`, `paylater`, meningkatkan/mengurangi `usedLimit` dan `currentBalance`).
   - Ketika menambah jenis transaksi baru, pengembang wajib memperbarui `getTransactionAccountDelta()` agar `calculateCategoryLedgerBalances()` dan `auditLedgerIntegrity()` tetap konsisten 100% dengan saldo akun.
5. **Tahap Pre-Indexing Sankey (`src/utils/cashFlowSankey.ts`)**:
   - `buildSankeyPeriodIndex(transactions)` berjalan satu kali per perubahan referensi `transactions`, mengelompokkan transaksi ke `Map` `byMonth`, `byQuarter`, dan `byYear` sekaligus menyimpan hasil `classifyTransaction` per entri untuk lookup `O(1)`.
6. **Tahap Otomasi Penyusutan & Audit (`computePendingYearEndFixedAssetDepreciations` & `App.tsx`)**:
   - Di `App.tsx`, pengecekan penyusutan akhir tahun membaca `transactionsRef.current` dan hanya dipicu ketika `currentUser`, `loadingPg`, `fixedAssets`, atau `debts` berubah (bukan pada setiap transaksi harian) demi menjaga responsivitas antarmuka.
