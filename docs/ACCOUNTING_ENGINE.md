# Mesin Akuntansi & Aturan Perhitungan Pribadi

Dokumen ini membedah seluruh aturan akuntansi pribadi, rumus keuangan, standar tanggal, Chart of Accounts, skema KPR, penyusutan aset tetap, perpajakan, strategi pelunasan utang, serta audit integritas *General Ledger* yang diimplementasikan di **Nusantara Wealth** (berpusat di `src/utils/accountingEngine.ts`, `src/coaUtils.ts`, `src/categoryHierarchy.ts`, `src/utils/kprPresets.ts`, dan modul perhitungan komponen).

---

## 1. Standar Tanggal Lokal (Bebas Pergeseran UTC)

Untuk mencegah pergeseran tanggal H-1 akibat konversi `.toISOString()` pada zona waktu `UTC+7`/`UTC+8`/`UTC+9` (khususnya antara pukul `00:00` hingga `07:00` WIB), seluruh mesin akuntansi mewajibkan penggunaan utilitas tanggal lokal berikut:

- **`toLocalYYYYMMDD(dateInput?: Date | string)`**: Menghasilkan string `YYYY-MM-DD` berdasarkan komponen `getFullYear()`, `getMonth() + 1`, dan `getDate()` waktu lokal perangkat.
- **`parseLocalDate(dateStr: string)`**: Mem-parsing string `YYYY-MM-DD` (atau ISO ber-prefix tanggal) menjadi objek `Date` pada `00:00:00` waktu lokal tanpa tafsir UTC midnight.
- **`normalizeLedgerDateYYYYMMDD(dateStr?: string)`**: Menormalkan format tanggal jurnal yang masuk menjadi `YYYY-MM-DD` yang konsisten untuk pengelompokan periode bulanan (`YYYY-MM`) maupun tahunan (`YYYY`).

---

## 2. Chart of Accounts 46 Akun Kanonis (`src/coaUtils.ts`) & Hirarki Kategori (`src/categoryHierarchy.ts`)

Seluruh rekening dan kategori transaksi diikat ke **46 kode akun standar 4 digit (`DEFAULT_COA_LIST`)** yang tersinkronisasi penuh antara kode (`src/coaUtils.ts`) dan tabel `user_master_configs.coa_list` di Neon PostgreSQL:

| Rentang Kode COA | Kelas Akun (`AccountCOA.category`) | Akun Kanonis Utama (`DEFAULT_COA_LIST`) |
| :--- | :--- | :--- |
| **`1100 – 1400`** | Aset Lancar (`Asset`, normal Debet) | `1100` Kas Tunai, `1110` Kas Kecil (Petty Cash Imprest), `1150` Piutang Pribadi & Usaha, `1190` Kliring Transfer Antar Rekening, `1200` Bank / Tabungan, `1300` E-Wallet, `1400` Alokasi Dana Darurat |
| **`1500 – 1690`** | Investasi & Aset Tetap (`Asset`) | `1500` Portofolio Investasi (Harga Perolehan / Cost Basis), `1580` Penyesuaian Nilai Wajar Investasi (Mark-to-Market), `1590` Akumulasi Penyesuaian Nilai Investasi (Kontra, Kredit), `1600` Aset Properti & KPR, `1610` Aset Tetap Lainnya, `1690` Akumulasi Penyusutan Aset Tetap (Kontra, Kredit) |
| **`2100 – 2390`** | Liabilitas / Utang (`Liability`, normal Kredit) | `2100` Utang Kartu Kredit, `2150` Utang Pajak & Potongan PPh (TDS Payable), `2190` Uang Muka & Dana Titipan, `2200` Utang PayLater, `2300` Pinjaman Personal / Bank / KTA, `2310` Utang Pokok KPR, `2390` Utang Bunga Akrual |
| **`3100 – 3300`** | Ekuitas / Modal (`Equity`, normal Kredit) | `3100` Modal Awal Keuangan, `3200` Saldo Laba Ditahan (*Retained Surplus*), `3300` Laba/Rugi Belum Terealisasi Investasi (OCI) |
| **`4100 – 4400`** | Pendapatan (`Income`, normal Kredit) | `4100` Pendapatan Gaji Utama, `4200` Pendapatan Freelance & Usaha, `4300` Hasil Investasi & Dividen, `4310` Apresiasi Aset Tetap, `4320` Keuntungan Pelepasan Investasi, `4400` Pendapatan Lain-lain |
| **`5100 – 5970`** | Beban (`Expense`, normal Debet) | `5100` Makanan & Minuman, `5200` Belanja Harian, `5300` Utilitas, `5400` Transportasi, `5500` Hiburan, `5600` Kesehatan, `5700` Pendidikan, `5750` Sosial/Zakat/Donasi, `5800` Angsuran Utang & Bunga, `5810` Beban Bunga KPR & Akrual, `5820` Provisi/Admin/Legal KPR, `5830` Pajak & Asuransi Properti, `5900` Operasional Lainnya, `5910` Biaya Bank, Admin Transaksi & Broker Investasi, `5950` Depresiasi Investasi, `5960` Penyusutan Aset Tetap, `5970` Kerugian Pelepasan Investasi |

Pemetaan kategori ke COA diputuskan secara deterministik oleh `resolveCategoryCoaInfo()` (`src/categoryHierarchy.ts`) dan `resolveTransactionCoaCodes()` (`src/utils/kprPresets.ts`):
1. Cek kata kunci/prefix khusus KPR (pokok KPR → `2310`, bunga KPR → `5810`, biaya penutupan → COA yang dikonfigurasi pada `KprCoaMappingConfig`).
2. Cek node kategori di `Master Category Hierarchy` (`coaCode` eksplisit pada `CategoryNode`, termasuk `Penjualan Investasi` → `4320`).
3. Fallback berbasis tipe transaksi & heuristik nama kategori melalui `inferFallbackCoaCode()`, serta auto-upgrade label sistem legacy `1500`/`1590` oleh `mergeMissingDefaultCoas()`.

---

## 3. Klasifikasi Akuntansi Transaksi (`classifyTransaction`)

Setiap objek `Transaction` diklasifikasikan oleh `classifyTransaction(tx)` menjadi salah satu dari **13 `TransactionAccountingNature`** (termasuk pelindung SOP Trap #1 untuk `receiptType`):

1. `operating_income`: Pendapatan operasional riil (`type === 'income'` dengan `receiptType === 'operating_income'` / kosong).
2. `operating_expense`: Beban operasional riil (`type === 'expense'`) di luar pelunasan pokok utang, pembelian aset tetap, atau transfer internal.
3. `receivable_collection`: Penerimaan pelunasan piutang (`receiptType === 'receivable_collection'`) → mengkredit `1150` (masuk Arus Kas Operasi, **bukan** pendapatan `4xxx`).
4. `customer_advance`: Penerimaan uang muka / dana titipan (`receiptType === 'customer_advance'`) → mengkredit `2190` (masuk Arus Kas Operasi, **bukan** pendapatan `4xxx`).
5. `internal_transfer`: Pemindahan dana antar akun likuid milik sendiri (`Mutasi Keluar`/`Mutasi Masuk`) — **netral** terhadap Laba-Rugi dan Net Worth.
6. `debt_principal_pay`: Pembayaran pokok utang/cicilan kartu kredit/KTA/KPR (mengurangi kas dan mengurangi liabilitas).
7. `debt_proceeds`: Pencairan pinjaman baru (`cash`, `direct_asset`, atau `direct_expense` — **bukan** pendapatan).
8. `emergency_fund_transfer`: Penyetoran atau penarikan antara rekening kas dan kantong Dana Darurat (`1400`).
9. `investment_buy`: Pembelian instrumen investasi (reklasifikasi dari Kas `1100/1200/1300` ke Aset Investasi `1500`).
10. `investment_sell`: Penjualan/pencairan instrumen investasi (kredit `1500` sebesar `investmentCostBasis`, debit `5910` untuk biaya/pajak jual, selisih terealisasi ke `4320` untung / `5970` rugi).
11. `fixed_asset_buy`: Perolehan aset tetap/properti/kendaraan (`1600`/`1610`).
12. `equity_injection`: Penyesuaian saldo awal/ekuitas (`3100`) — masuk Arus Kas Pendanaan (`equityInflows`), **tidak** masuk Laba-Rugi.
13. `non_cash_adjustment`: Penyesuaian akuntansi non-kas seperti penyusutan akhir tahun (`Dr 5960 / Cr 1690`), akrual bunga (`Dr 5810 / Cr 2390`), `subledger_posting`, `reconciliation` terkonfirmasi bukti, dan jurnal pembalik *immutable* (`reversal`).

---

## 4. Laporan Keuangan Utama

### 4.1 Laporan Laba-Rugi Operasional (`calculateIncomeStatementSummary`)
- **Pendapatan Operasional**: Jumlah seluruh transaksi `operating_income` pada periode target.
- **Beban Operasional**: Jumlah seluruh transaksi `operating_expense` ditambah **porsi bunga KPR/pinjaman (`interestPart`)** apabila transaksi angsuran memiliki komponen pokok & bunga (`resolveDebtInstallmentAccounting()`).
- **Pemisahan Angsuran KPR (`calculateKprInstallmentBreakdown`)**:
  - Jika transaksi merupakan pembayaran utang bertipe KPR, nominal angsuran dipisahkan menjadi:
    - `principalPart` -> mengurangi saldo liabilitas `2310` (masuk Arus Kas Pendanaan / Neraca, **bukan** beban Laba-Rugi).
    - `interestPart` -> diakui sebagai beban bunga `5810` pada Laporan Laba-Rugi & Arus Kas Operasi.
- **Surplus / Tabungan Bersih (*Net Operating Savings*)**:
  $$\text{NetSavings} = \text{OperatingIncome} - \text{OperatingExpense}$$
  > **Catatan Audit**: Transfer ke tabungan/dana darurat maupun pembelian investasi **tidak** dikurangkan lagi dari `NetSavings` dan **tidak** dihitung dua kali sebagai beban operasional.

### 4.2 Laporan Arus Kas 3 Pilar (`calculateCashFlowSummary`)
Mengelompokkan aliran kas **tunai/bank/e-wallet riil** menjadi 3 aktivitas:
1. **Arus Kas Operasi (*Operating Cash Flow*)**:
   - Arus masuk dari `operating_income` pada akun non-kredit.
   - Arus keluar dari `operating_expense` **hanya pada akun kas/bank/e-wallet** (pengeluaran via `credit_card` atau `paylater` dikecualikan agar tidak menghitung beban non-tunai sebelum kas benar-benar keluar), ditambah porsi bunga pinjaman/KPR.
2. **Arus Kas Investasi (*Investing Cash Flow*)**:
   - Arus masuk: `investment_sell`, dividen/kupon tunai.
   - Arus keluar: `investment_buy`, `fixed_asset_buy`, serta biaya perolehan awal properti tunai.
3. **Arus Kas Pendanaan (*Financing Cash Flow*)**:
   - Arus masuk: `debt_proceeds`, `equity_injection`.
   - Arus keluar: `debt_principal_pay` (pelunasan pokok utang, tagihan kartu kredit/paylater ketika dibayar dengan kas/bank, dan pokok angsuran KPR).

### 4.3 Neraca & Anti-Double-Counting KPR (`calculateBalanceSheet` & `syncKprDebtsToFixedAssets`)
$$\text{Total Aset} = \text{Kas \& Bank} + \text{Dana Darurat} + \text{Portofolio Investasi} + \text{Nilai Buku Bersih Aset Tetap}$$
$$\text{Total Liabilitas} = \text{Tagihan Kartu Kredit/PayLater} + \text{Total Sisa Pokok Utang (KTA, Pinjaman, KPR)}$$
$$\text{Kekayaan Bersih (Net Worth)} = \text{Total Aset} - \text{Total Liabilitas}$$

**Mekanisme Anti-Double-Counting Properti KPR**:
- Ketika utang bertipe KPR masih berjalan, nilai basis aset tetap yang disinkronkan oleh `syncKprDebtsToFixedAssets()` adalah:
  $$\text{BasisEkuitasKPR} = \begin{cases} \text{NilaiPerolehanPenuh}, & \text{jika KPR lunas (`kprIsPaidOff === true`)} \\ \max(0, \text{NilaiPerolehanPenuh} - \text{SisaPokokKPR}), & \text{jika KPR masih berjalan} \end{cases}$$
- Dengan demikian, ketika nanti Neraca menghitung `Total Aset - Total Liabilitas`, ekuitas rumah yang terhitung tidak tumpang tindih dengan utang pokok KPR yang juga mengurangi ekuitas.

### 4.4 Akuntansi Investasi MTM (`1500`/`1580`/`3300 OCI`) & Emas Dual-Pricing (`src/utils/goldPricing.ts`)

1. **Pemisahan Harga Perolehan vs Nilai Wajar (Paket A — `accountingLedger.ts`)**:
   - **COA `1500`** mencatat murni *Cost Basis* (total modal pembelian yang belum dilepas).
   - **COA `1580` ↔ `3300` (OCI)** mencatat selisih nilai pasar berjalan (*Mark-to-Market* belum terealisasi) sehingga Neraca 100% mencerminkan valuasi pasar tanpa mencemari Laba-Rugi (`4xxx`/`5xxx`) sebelum aset dijual.
   - Saat pelepasan (`investment_sell`), jurnal mencatat `Dr Kas (netProceeds) + Dr 5910 (investmentFeeOrTax) = Cr 1500 (costBasis) + Cr 4320 (Gain)` (atau `Dr 5970` jika Rugi).
2. **Emas / Logam Mulia Dual-Pricing (`src/utils/goldPricing.ts`)**:
   - **Harga Beli (*Buy / Ask*)**: Disimpan di `purchaseUnitPrice` (Avg Price tertimbang) & `marketBuyPrice` (referensi harga beli pasar terkini) — membentuk `initialCapital` & COA `1500`.
   - **Harga Jual / *Buyback* (*Sell / Bid*)**: Disimpan di `currentUnitPrice` / `unitPrice` — menjadi sumber tunggal valuasi bersih (*Net Realizable Value*) via **`getInvestmentEffectiveMarketValue(inv)`** di seluruh aplikasi (Dashboard, Neraca, MTM `1580`/`3300`, Grafik ROI D3, Zakat Mal, dan Ekspor PDF/CSV).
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
- `buildSyncedFixedAssetDepreciationAdjustment()` dan `buildBatchSyncedFixedAssetDepreciationAdjustments()` membuat entri penyesuaian non-kas:
  - **Debit**: `5960` (Beban Penyusutan Aset Tetap)
  - **Kredit**: `1690` (Akumulasi Penyusutan Aset Tetap)
  - Sekaligus memajukan `rateEffectiveDate` aset ke awal periode berikutnya agar tahun yang sama tidak disusutkan dua kali.

---

## 8. Skema KPR & Biaya Penutupan (`src/utils/kprPresets.ts` & `KprAmortizationChart.tsx`)

- **Biaya Penutupan (`calculateKprClosingCosts`)**: Menghitung rincian `dpAmount`, `bphtbTax` (Bea Perolehan Hak atas Tanah dan Bangunan setelah NPOPTKP sesuai preset), `provisiAmount`, `notaryFee`, `insuranceFee`, `adminFee`, serta total kebutuhan kas awal (*cash to close*).
- **3 Skema Amortisasi (`computeKprSchedule`) & IRR Aktuaria (`solveFlatToEffectiveApr`)**:
  1. **`annuity` (Anuitas/Efektif)**: Angsuran bulanan tetap dengan rumus $P \cdot \frac{r(1+r)^n}{(1+r)^n - 1}$, di mana porsi bunga menurun dan porsi pokok meningkat tiap bulan.
  2. **`tiered` (Berjenjang / Fixed-then-Floating)**: Menghitung suku bunga *fixed* pada tahun-tahun awal (termasuk dukungan `fixedYears = 0`) dan beralih ke suku bunga *floating* pada sisa tenor dengan re-amortisasi sisa pokok.
  3. **`flat` (Bunga Tetap)**: Pokok bulanan tetap ($P/n$, dengan penyesuaian pembulatan bulan terakhir) dan bunga dihitung konstan terhadap pokok awal ($P \cdot r_{annual} / 12$). Konversi ke bunga efektif tahunan (APR) menggunakan biseksi **IRR bulanan aktuaria eksak** (`solveFlatToEffectiveApr` di `src/utils/debtStrategyAnalytics.ts`) agar konsisten di seluruh kartu KPR & analitik utang.
- **Preset Pinjaman Digital / KTA (`DebtTab.tsx` & `App.tsx`)**: Mencatat `debt.balance = principal` (pokok asli, bukan pokok + bunga masa depan) dan memposting transaksi pendamping `direct_expense` (`Dr 5910 / Cr 2300`) untuk biaya admin potong plafon sehingga saldo GL `2300` selalu cocok 100% sejak Hari ke-0 tanpa bunga ganda.

---

## 9. Pajak Penghasilan (UU HPP 2026) & Zakat Mal / Profesi

### 9.1 Kalkulator Pajak (`TaxCalculatorCard.tsx`)
Menghitung estimasi pajak tahunan berdasarkan histori pemasukan tahun terpilih untuk 3 profil dengan **pemisahan penghasilan investasi PPh Final / Bebas Pajak (`final`/`exempt`, termasuk gain `4320`) vs penghasilan progresif (`progressive`)**:
1. **Karyawan (PPh 21)**: Pengurangan Biaya Jabatan (`5%` maks Rp 6.000.000/tahun) + pengurang tambahan → PTKP (`TK/0` Rp 54 jt s.d. `K/3` Rp 72 jt) → PKP dibulatkan ke bawah ribuan penuh (Pasal 17 ayat 4 UU PPh) → 5 lapis tarif progresif UU HPP (`5%`, `15%`, `25%`, `30%`, `35%`).
2. **UMKM / PP 55 Tahun 2022**: Omzet bruto `<= Rp 500 Juta/tahun` dikenakan `0%` (Bebas Pajak), dan selisih omzet `> Rp 500 Juta` dikenakan PPh Final `0.5%`.
3. **Pekerja Bebas / Freelance (NPPN 50%)**: Penghasilan neto `50%` dari bruto dikurangi pengurang tambahan dan PTKP → **5 lapis penuh tarif progresif UU HPP**.

### 9.2 Kalkulator Zakat Mal & Zakat Profesi (`ZakatCalculatorCard.tsx` di `ReportsTab`)
- **Zakat Mal (Harta — 2,5%)**: Menjumlahkan Kas/Bank + Portofolio Investasi (berbasis valuasi buyback NRV `getInvestmentEffectiveMarketValue`) + Dana Darurat, lalu **dikurangi utang jangka pendek jatuh tempo** (`calculateCreditPaylaterBills(accounts)`). Nisab mengacu pada **85 gram emas** (otomatis mendeteksi harga buyback emas portofolio bila tersedia).
- **Zakat Profesi (Penghasilan — 2,5%)**: Mendukung dua standar resmi Indonesia:
  1. **Standar BAZNAS RI (Default)**: `(85 gram emas × harga emas) / 12` per bulan.
  2. **Qiyas Pertanian (MUI)**: `522 kg beras × harga beras` per penerimaan/bulan (tidak dibagi 12).

---

## 10. Strategi Pelunasan Utang (`DebtPriorityScheduler.tsx` & `AiAnalysisTab.tsx`)

- Mendukung metode **Avalanche** (urutkan bunga tahunan `interestRate` tertinggi lebih dulu -> paling hemat total bunga) dan **Snowball** (urutkan sisa saldo `balance` terkecil lebih dulu -> kemenangan psikologis cepat).
- Menggunakan mekanisme **Freed Monthly Payment Rollover**: ketika satu pos utang mencapai saldo `0`, seluruh anggaran cicilan minimum + dana ekstra yang sebelumnya dialokasikan ke utang tersebut otomatis digulirkan ke utang prioritas berikutnya pada bulan yang sama/berikutnya hingga seluruh utang lunas.

---

## 11. Audit Integritas General Ledger (`auditLedgerIntegrity` & `calculateAccountGLBalance`)

1. **`calculateAccountGLBalance(account, transactions)`**: Merekonstruksi saldo akhir buku besar setiap akun dari `startingBalance` ditambah/dikurangi seluruh `getTransactionAccountDelta()` yang merujuk akun tersebut.
2. **`auditLedgerIntegrity(accounts, transactions, categories)`**: Memeriksa:
   - Selisih antara saldo `currentBalance` akun vs saldo rekonstruksi GL.
   - Transaksi yatim (*orphan*) yang merujuk `accountId` / `toAccountId` tidak valid.
   - Transaksi dengan kategori yang belum terdaftar pada `MasterCategoryManager` atau belum memiliki pemetaan COA.
   - Duplikasi kode COA dan COA yatim (`scanCoaDuplicatesAndUnused()`).
3. **`previewSafeAnomalyCleanupImpact()` & `buildTransactionDeletionPlan()`**: Mempratinjau dampak saldo akun, sisa utang, dan nilai investasi sebelum menghapus/membersihkan entri anomali, termasuk pemulihan proporsional unit dan `initialCapital` investasi ketika transaksi `investment_buy`/`investment_sell` dibatalkan.

### Kontrol Jurnal dan Pelepasan Investasi

- Porsi bunga cicilan dibatasi pada nilai pembayaran; sisa pembayaran dialokasikan ke pokok agar total jurnal, pengurangan utang, dan arus kas sama dengan transaksi. Seluruh tampilan laporan memakai normalisasi yang sama.
- Penjualan investasi menyimpan snapshot `investmentCostBasis` pada transaksi. Jurnal mendebit kas sebesar hasil penjualan, mengkredit investasi sebesar nilai perolehan yang dilepas, dan mencatat selisih terealisasi ke COA keuntungan (`4320`) atau kerugian (`5970`). Transaksi historis tanpa snapshot tidak dapat menentukan laba/rugi terealisasi secara andal dan perlu ditinjau sebelum pelaporan.
- Ringkasan laba-rugi dan ekspor menampilkan keuntungan/kerugian pelepasan secara terpisah dari pendapatan dan beban operasional; nilai ini tidak dicampurkan ke surplus operasional.
- Pemeriksaan keseimbangan menjumlahkan debit/kredit per entri jurnal, sehingga ketidakseimbangan dua entri tidak dapat saling menutup.
- Neraca pada layar laporan dan PDF ekspor menerima baris jurnal serta daftar COA yang sama. Ini menyamakan sumber perhitungan, tetapi bukan pengganti rekonsiliasi dan tinjauan akuntan atas klasifikasi, cutoff, bukti transaksi, serta kebijakan SAK/PSAK.
- Tab **Laporan Integritas Data** menampilkan penjualan lama tanpa cost basis serta perbedaan saldo utang terhadap transaksi pembukaan dan pelunasan. Hasil “konsisten dengan histori” hanya cocok dengan data internal, bukan konfirmasi dengan konfirmasi broker atau surat saldo kreditur. Basis penjualan lama dapat dikonfirmasi manual dengan memasukkan nilai perolehan bagian yang dijual dan referensi bukti; data tidak ditebak atau diperbarui otomatis. Rekonsiliasi saldo utang yang tidak cocok/tidak dapat dihitung tetap memerlukan dokumen kreditur dan koreksi jurnal yang ditinjau manusia.

### Referensi pola implementasi (bukan sumber otoritatif SAK/PSAK)

- [Money Manager EX `StockModel.cpp`](https://github.com/moneymanagerex/moneymanagerex/blob/1581fce40bd4467f7742f35e88021413af0ce9b3/src/model/StockModel.cpp) menghitung laba/rugi terealisasi memakai rata-rata harga perolehan saham dan biaya transaksi.
- [Paisa `sheets.md`](https://github.com/ananthakumaran/paisa/blob/e461de91bcd7773fc3a057fa04a397564aa10062/docs/reference/sheets.md) mendokumentasikan FIFO yang mengalokasikan penjualan ke posting pembelian tertua; jurnalnya mendukung beberapa posting per transaksi.
- [Ghostfolio `portfolio-calculator.ts`](https://github.com/ghostfolio/ghostfolio/blob/040b121c2d7438355d84c4cbad2628a9960c6a61/apps/api/src/app/portfolio/calculator/portfolio-calculator.ts) menghitung valuasi dan performa dari aktivitas beli/jual secara kronologis.
- [Firefly III `TransactionGroupRepository.php`](https://github.com/firefly-iii/firefly-iii/blob/cb8f968da72ac11d177986ca8d7028b66fcb209e/app/Repositories/TransactionGroup/TransactionGroupRepository.php) mengelompokkan jurnal yang terhubung sebagai satu transaksi/grup.

Pola-pola tersebut membantu desain audit trail dan alokasi biaya, tetapi berbeda ruang lingkup dan tidak membuktikan kepatuhan standar. Untuk SAK/PSAK, pilih kebijakan sesuai klasifikasi instrumen dan periode pelaporan bersama akuntan; dokumentasikan kebijakan sebelum mengubah catatan historis.

---

## 12. Alur Kerja `AccountingEngine` (Panduan Teknis Pengembang Bahasa Indonesia)

Bagian ini menjadi peta pemeliharaan kode bagi tim pengembang untuk memahami urutan pemrosesan data dari jurnal transaksi mentah hingga menjadi laporan keuangan, visualisasi Sankey, dan audit integritas.

### 12.1 Diagram Alir End-to-End `AccountingEngine`

```text
  [1] Raw Transaction[] / Account[] / Debt[] / FixedAsset[] / InvestmentAsset[]
         │
         ▼
  [2] Normalisasi Tanggal & Validasi Nominal
         ├── normalizeLedgerDateYYYYMMDD(tx.date)  <-- Bounded Map Cache (4096) + fast-path YYYY-MM-DD
         └── normalizeAbsAmount(tx.amount)
         │
         ▼
  [3] Klasifikasi Akuntansi (`classifyTransaction(tx, accounts)`) -> 11 Nature
         ├── operating_income / operating_expense
         ├── internal_transfer / equity_injection / non_cash_adjustment
         ├── emergency_fund_transfer / investment_buy / investment_sell / fixed_asset_buy
         └── debt_proceeds / debt_principal_pay
                                    │
                                    ▼ (khusus angsuran utang/KPR)
                             resolveDebtInstallmentAccounting(tx, debt)
                               ├── principalPayAmount -> mengurangi Liabilitas (22xx/2310)
                               └── interestExpenseAmount -> masuk Beban Bunga (5810)
         │
         ├────────────────────────────────────────────────────────┐
         ▼                                                        ▼
  [4A] Pipeline Laporan Resmi                               [4B] Pipeline Sankey O(1) (`cashFlowSankey.ts`)
         ├── calculateIncomeStatementSummary()                     ├── buildSankeyPeriodIndex(transactions)
         ├── calculateCashFlowStatement() (3 Pilar Tunai)          │     ├── all[] (pre-classified nature)
         ├── syncKprDebtsToFixedAssets() (Anti-Double-Count)       │     ├── byMonth Map<YYYY-MM, Entry[]>
         ├── calculateBalanceSheet()                               │     ├── byQuarter Map<YYYY-QQ, Entry[]>
         ├── calculateCFPFinancialHealthRatios()                   │     └── byYear Map<YYYY, Entry[]>
         └── calculateNetWorthTrendWithProjection()                ├── lookupSankeyPeriodEntries() -> O(1)
                                                                   └── aggregatePeriodCashFlowIndexed()
                                                                         ├── SankeyCashFlowSummary (KPI)
                                                                         ├── SankeyFlowChart (d3-sankey)
                                                                         └── TransactionDrillDownTable
         │
         ▼
  [5] Otomasi Akhir Tahun & Audit GL (`App.tsx` & `AccountingIntegrityModal`)
         ├── computePendingYearEndFixedAssetDepreciations() (Dr 5960 / Cr 1690)
         └── auditLedgerIntegrity() + calculateAccountGLBalance()
```

### 12.2 Tahapan Eksekusi & Tanggung Jawab Modul

1. **Tahap Normalisasi (`normalizeLedgerDateYYYYMMDD`, `toLocalYYYYMMDD`, `parseLocalDate`)**:
   - Seluruh tanggal wajib dinormalkan ke string lokal `YYYY-MM-DD`.
   - Jangan pernah menggunakan `new Date().toISOString().split('T')[0]` karena memicu pergeseran tanggal ke kemarin pada pukul `00:00–06:59` WIB.
   - Cache terikat (`MAX_LEDGER_DATE_CACHE_SIZE = 4096`) memastikan pengurutan maupun pemfilteran ribuan transaksi tidak mengulang regex atau alokasi objek `Date`.
2. **Tahap Klasifikasi (`classifyTransaction`)**:
   - Menentukan sifat akuntansi transaksi berdasarkan `tx.type`, `coaCode`, prefix/kata kunci kategori, serta tautan `linkedDebtId`, `linkedInvestmentId`, `linkedFixedAssetId`, dan flag `isAdjustment`.
   - Aturan emas pemeliharaan: **transaksi mutasi aset/liabilitas (`transfer`, `debt_principal_pay`, `debt_proceeds`, `investment_buy`, `equity_injection`, `non_cash_adjustment`) tidak boleh masuk sebagai `operating_income` atau `operating_expense` di Laporan Laba-Rugi**.
3. **Tahap Pemisahan Utang & KPR (`resolveDebtInstallmentAccounting` & `syncKprDebtsToFixedAssets`)**:
   - Untuk angsuran utang ber-bunga/KPR, engine membaca `tx.linkedKprBreakdown` atau menghitung porsi bunga efektif dan pokok cicilan secara otomatis agar Laba-Rugi hanya menanggung beban bunga (`5810`), sementara Neraca dan Arus Kas Pendanaan mencatat pengurangan pokok (`2310`).
   - Pada sisi Aset Tetap, `syncKprDebtsToFixedAssets` mengunci nilai basis properti KPR pada porsi ekuitas bersih (`NilaiPerolehan - SisaPokokKPR`) selama KPR aktif, sehingga ketika Neraca menghitung `Total Aset - Total Liabilitas`, tidak terjadi pengurangan dua kali.
4. **Tahap Mutasi Saldo & Rekonstruksi GL (`getTransactionAccountDelta` & `calculateAccountGLBalance`)**:
   - Setiap transaksi menghasilkan delta terarah untuk akun likuid (`cash`, `bank`, `e-wallet`) maupun akun kredit (`credit_card`, `paylater`, meningkatkan/mengurangi `usedLimit` dan `currentBalance`).
   - Ketika menambah jenis transaksi baru, pengembang wajib memperbarui `getTransactionAccountDelta()` agar `auditLedgerIntegrity()` tetap konsisten 100% dengan saldo akun.
5. **Tahap Pre-Indexing Sankey (`src/utils/cashFlowSankey.ts`)**:
   - `buildSankeyPeriodIndex(transactions)` berjalan satu kali per perubahan referensi `transactions`, mengelompokkan transaksi ke `Map` `byMonth`, `byQuarter`, dan `byYear` sekaligus menyimpan hasil `classifyTransaction` per entri.
   - Saat pengguna berpindah tab periode (`Semua`, `Bulanan`, `Kuartal`, `Tahunan`) di `SankeyCashFlowSummary` / `SankeyFlowChart`, `lookupSankeyPeriodEntries()` mengambil bucket secara `O(1)`, kemudian `aggregatePeriodCashFlowIndexed()` menyusun ringkasan kas dan struktur simpul/arus D3 dalam satu lintasan tanpa mengulang klasifikasi.
6. **Tahap Otomasi Penyusutan & Audit (`computePendingYearEndFixedAssetDepreciations` & `App.tsx`)**:
   - Di `App.tsx`, pengecekan penyusutan akhir tahun membaca `transactionsRef.current` dan hanya dipicu ketika `currentUser`, `loadingPg`, `fixedAssets`, atau `debts` berubah (bukan pada setiap transaksi harian) demi menjaga responsivitas jurnal.
