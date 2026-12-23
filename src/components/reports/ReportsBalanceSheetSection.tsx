import React, { lazy, Suspense } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { Account, Debt, FixedAsset, InvestmentAsset, Transaction } from '../../types';
import type { CategoryNode } from '../../categoryHierarchy';
import { AccountBrandBadge, CategoryIconBadge } from '../ui/FinanceIcons';
import { TablePaginationBar, computePaginationSlice } from '../ui/TablePaginationBar';
import {
  calculateFixedAssetValuation,
  type BalanceSheetSummary,
} from '../../utils/accountingEngine';
import type { CategoryLedgerSummary } from '../../utils/categoryLedgerBalances';
import { getInvestmentEffectiveMarketValue } from '../../utils/goldPricing';
import { formatterIDR } from '../../utils/formatters';

const BalanceSheetLiabilitiesModule = lazy(() =>
  import('./BalanceSheetLiabilitiesModule').then((m) => ({
    default: m.BalanceSheetLiabilitiesModule,
  }))
);

export interface ReportsBalanceSheetSectionProps {
  accounts: Account[];
  investments: InvestmentAsset[];
  debts: Debt[];
  transactions: Transaction[];
  syncedFixedAssets: FixedAsset[];
  masterCategories: CategoryNode[];
  balanceSheetData: BalanceSheetSummary;
  categoryLedgerSummary: CategoryLedgerSummary;
  isPersonalMode: boolean;
  showTrialBalanceInPersonal: boolean;
  setShowTrialBalanceInPersonal: React.Dispatch<React.SetStateAction<boolean>>;
  trialBalancePage: number;
  setTrialBalancePage: React.Dispatch<React.SetStateAction<number>>;
  trialBalancePageSize: number;
  setTrialBalancePageSize: React.Dispatch<React.SetStateAction<number>>;
}

export const ReportsBalanceSheetSection: React.FC<ReportsBalanceSheetSectionProps> = ({
  accounts,
  investments,
  debts,
  transactions,
  syncedFixedAssets,
  masterCategories,
  balanceSheetData,
  categoryLedgerSummary,
  isPersonalMode,
  showTrialBalanceInPersonal,
  setShowTrialBalanceInPersonal,
  trialBalancePage,
  setTrialBalancePage,
  trialBalancePageSize,
  setTrialBalancePageSize,
}) => {
  return (
    <div className="space-y-6 animate-fadeIn">
      <div
        className={`p-4 rounded-xl border flex items-center justify-between gap-4 ${
          balanceSheetData.isBalanced === null
            ? 'bg-slate-50 border-slate-200 text-slate-700'
            : balanceSheetData.isBalanced
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}
      >
        <div className="flex items-center gap-3">
          <ShieldCheck
            className={`h-6 w-6 shrink-0 ${
              balanceSheetData.isBalanced === null
                ? 'text-slate-500'
                : balanceSheetData.isBalanced
                ? 'text-emerald-700'
                : 'text-rose-700'
            }`}
          />
          <div>
            <p className="font-extrabold text-xs">
              {balanceSheetData.isBalanced === null
                ? 'Posisi Kekayaan Bersih (Aset − Kewajiban = Ekuitas)'
                : balanceSheetData.isBalanced
                ? 'Neraca Seimbang (Aset = Kewajiban + Ekuitas)'
                : `Ada Selisih Saldo pada ${categoryLedgerSummary.unreconciledWalletCount} Rekening`}
            </p>
            <p className="text-xs text-slate-600 mt-0.5 font-mono tabular-nums">
              Total Aset {formatterIDR.format(balanceSheetData.totalAssets)} = Kewajiban{' '}
              {formatterIDR.format(balanceSheetData.totalLiabilities)} + Ekuitas{' '}
              {formatterIDR.format(balanceSheetData.equity)}
              {categoryLedgerSummary.totalWalletVariance >= 1 && (
                <span className="ml-2 text-rose-700 font-bold">
                  · Selisih Saldo: {formatterIDR.format(categoryLedgerSummary.totalWalletVariance)}
                </span>
              )}
            </p>
          </div>
        </div>
        <span
          className={`px-3 py-1 text-white text-xs font-black rounded-lg uppercase shrink-0 ${
            balanceSheetData.isBalanced === null
              ? 'bg-slate-600'
              : balanceSheetData.isBalanced
              ? 'bg-emerald-700'
              : 'bg-rose-700'
          }`}
        >
          {balanceSheetData.isBalanced === null
            ? 'RINGKASAN'
            : balanceSheetData.isBalanced
            ? 'SEIMBANG'
            : 'PERLU DICEK'}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
            <h3 className="font-extrabold text-xs text-emerald-400">1. ASET / HARTA (ASSETS)</h3>
            <span className="text-xs text-slate-300">Sisi Aktiva</span>
          </div>

          <div className="p-4 space-y-4 text-xs">
            <div>
              <p className="font-bold text-slate-700 text-xs mb-2 border-b pb-1">
                A. Aset Lancar &amp; Kas Bank
              </p>
              <div className="space-y-1.5 pl-2 text-slate-600">
                {accounts
                  .filter((a) => a.type !== 'credit-card' && a.type !== 'paylater')
                  .map((acc, index) => (
                    <div
                      key={acc.id ? `acc-${acc.id}-${index}` : `acc-${index}`}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <AccountBrandBadge account={acc} size="xs" />
                        <span className="truncate">
                          {acc.name} ({acc.type.toUpperCase()})
                        </span>
                      </span>
                      <span className="font-mono tabular-nums font-semibold shrink-0">
                        {formatterIDR.format(acc.currentBalance)}
                      </span>
                    </div>
                  ))}
                <div className="flex justify-between font-bold text-slate-800 border-t pt-1 mt-1">
                  <span>Total Aset Lancar Likuid</span>
                  <span className="font-mono text-emerald-700">
                    {formatterIDR.format(balanceSheetData.liquidAssets)}
                  </span>
                </div>
                {(balanceSheetData.receivablesAssets || 0) !== 0 && (
                  <div className="flex justify-between text-slate-600 pt-1">
                    <span>Piutang Pribadi &amp; Usaha</span>
                    <span className="font-mono font-semibold">
                      {formatterIDR.format(balanceSheetData.receivablesAssets || 0)}
                    </span>
                  </div>
                )}
                {(balanceSheetData.otherAssets || 0) !== 0 && (
                  <div className="flex justify-between text-slate-600 pt-1">
                    <span>Aset Lancar / Lainnya</span>
                    <span className="font-mono font-semibold">
                      {formatterIDR.format(balanceSheetData.otherAssets || 0)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div>
              <p className="font-bold text-slate-700 text-xs mb-2 border-b pb-1">
                B. Cadangan Dana Darurat
              </p>
              <div className="space-y-1.5 pl-2 text-slate-600">
                <div className="flex justify-between">
                  <span>Saldo Alokasi Dana Darurat</span>
                  <span className="font-mono font-semibold">
                    {formatterIDR.format(balanceSheetData.emergencyAssets)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <p className="font-bold text-slate-700 text-xs mb-2 border-b pb-1">
                C. Aset Investasi &amp; Portofolio
              </p>
              <div className="space-y-1.5 pl-2 text-slate-600">
                {investments.map((inv, index) => {
                  const legacyInv = inv as InvestmentAsset & { assetType?: string; type?: string };
                  return (
                    <div
                      key={inv.id ? `inv-${inv.id}-${index}` : `inv-${index}`}
                      className="flex justify-between"
                    >
                      <span>
                        {inv.name} (
                        {legacyInv.assetType || inv.category || legacyInv.type || 'Investasi'})
                      </span>
                      <span className="font-mono font-semibold">
                        {formatterIDR.format(getInvestmentEffectiveMarketValue(inv))}
                      </span>
                    </div>
                  );
                })}
                {balanceSheetData.investmentFairValueAdjustment !== undefined &&
                  Math.abs(balanceSheetData.investmentFairValueAdjustment) >= 1 && (
                    <div className="pt-1.5 mt-1 border-t border-dashed border-slate-200 space-y-1 text-xs text-slate-500">
                      <div className="flex justify-between">
                        <span>Harga Perolehan / Cost Basis</span>
                        <span className="font-mono">
                          {formatterIDR.format(balanceSheetData.investmentHistoricalCost || 0)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Penyesuaian Nilai Pasar (MTM)</span>
                        <span
                          className={`font-mono font-semibold ${
                            balanceSheetData.investmentFairValueAdjustment >= 0
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {balanceSheetData.investmentFairValueAdjustment >= 0 ? '+' : ''}
                          {formatterIDR.format(balanceSheetData.investmentFairValueAdjustment)}
                        </span>
                      </div>
                    </div>
                  )}
                <div className="flex justify-between font-bold text-slate-800 border-t pt-1 mt-1">
                  <span>Total Aset Investasi (Nilai Pasar)</span>
                  <span className="font-mono text-blue-600">
                    {formatterIDR.format(balanceSheetData.investmentAssets)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <p className="font-bold text-slate-700 text-xs mb-2 border-b pb-1">
                D. Aset Tetap &amp; Ekuitas Properti KPR
              </p>
              <div className="space-y-2 pl-2 text-slate-600">
                {syncedFixedAssets.length === 0 ? (
                  <div className="text-xs text-slate-500 italic">
                    Belum ada aset tetap atau properti KPR tercatat.
                  </div>
                ) : (
                  syncedFixedAssets.map((fa, index) => {
                    const val = calculateFixedAssetValuation(fa, debts);
                    const statusText = fa.isKprLinked
                      ? val.isPaidOff
                        ? 'Lunas · 100% Aset Tetap'
                        : `KPR ${val.ownershipPct.toFixed(1)}% lunas`
                      : fa.category;
                    return (
                      <div
                        key={fa.id ? `fa-${fa.id}-${index}` : `fa-${index}`}
                        className="flex justify-between items-start gap-2"
                      >
                        <div className="min-w-0">
                          <span className="block text-slate-700 font-medium truncate">
                            {fa.name} ({statusText})
                          </span>
                          <span className="text-xs text-slate-500 font-mono tabular-nums block">
                            Basis {formatterIDR.format(val.basisValue)} · Penyesuaian{' '}
                            {val.totalNetValueChange >= 0 ? '+' : ''}
                            {formatterIDR.format(val.totalNetValueChange)}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums font-semibold shrink-0">
                          {formatterIDR.format(val.currentBookValue)}
                        </span>
                      </div>
                    );
                  })
                )}
                <div className="flex justify-between font-bold text-slate-800 border-t pt-1 mt-1">
                  <span>Total Nilai Buku Aset Tetap</span>
                  <span className="font-mono tabular-nums text-emerald-700">
                    {formatterIDR.format(balanceSheetData.fixedAssetsValue)}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-2.5 bg-blue-50/70 rounded-lg border border-blue-200/80 flex justify-between items-center text-xs font-bold text-blue-900">
              <span>Kombinasi Portofolio Investasi &amp; Aset Tetap</span>
              <span className="font-mono tabular-nums">
                {formatterIDR.format(balanceSheetData.combinedInvestmentAndFixedAssets)}
              </span>
            </div>

            <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200 flex justify-between items-center font-black text-sm text-emerald-900 mt-4">
              <span>TOTAL ASET (HARTA)</span>
              <span className="font-mono text-base">
                {formatterIDR.format(balanceSheetData.totalAssets)}
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <Suspense
            fallback={<div className="h-44 rounded-xl bg-white border border-slate-200" />}
          >
            <BalanceSheetLiabilitiesModule
              accounts={accounts}
              debts={debts}
              transactions={transactions}
              ledgerCreditBillsTotal={balanceSheetData.creditCardPaylaterBills}
              ledgerActiveLoansTotal={balanceSheetData.activeDebtsBalance}
              otherCurrentLiabilities={balanceSheetData.otherCurrentLiabilities}
              totalLiabilities={balanceSheetData.totalLiabilities}
              formatterIDR={formatterIDR}
            />
          </Suspense>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-extrabold text-xs text-blue-300">
                3. EKUITAS / KEKAYAAN BERSIH (EQUITY)
              </h3>
              <span className="text-xs text-slate-300">Sisi Pasiva (Modal)</span>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="space-y-1.5 text-slate-600">
                <div className="flex justify-between">
                  <span>Modal &amp; Akumulasi Surplus Terealisasi</span>
                  <span className="font-mono font-semibold text-slate-700">
                    {formatterIDR.format(
                      balanceSheetData.equity - (balanceSheetData.investmentUnrealizedOci || 0)
                    )}
                  </span>
                </div>
                {balanceSheetData.investmentUnrealizedOci !== undefined &&
                  Math.abs(balanceSheetData.investmentUnrealizedOci) >= 1 && (
                    <div className="flex justify-between">
                      <span>Laba/Rugi Belum Terealisasi Investasi</span>
                      <span
                        className={`font-mono font-semibold ${
                          balanceSheetData.investmentUnrealizedOci >= 0
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {balanceSheetData.investmentUnrealizedOci >= 0 ? '+' : ''}
                        {formatterIDR.format(balanceSheetData.investmentUnrealizedOci)}
                      </span>
                    </div>
                  )}
                <div className="flex justify-between border-t border-slate-100 pt-1.5">
                  <span>Kekayaan Bersih Terakumulasi (Net Worth)</span>
                  <span className="font-mono font-bold text-blue-600">
                    {formatterIDR.format(balanceSheetData.equity)}
                  </span>
                </div>
              </div>

              <div className="p-3 bg-blue-50 rounded-lg border border-blue-200 flex justify-between items-center font-black text-xs text-blue-900 mt-2">
                <span>TOTAL EKUITAS</span>
                <span className="font-mono text-sm">
                  {formatterIDR.format(balanceSheetData.equity)}
                </span>
              </div>
            </div>
          </div>

          <div className="p-4 bg-slate-900 text-white rounded-xl shadow-md flex justify-between items-center font-black text-sm">
            <span>TOTAL KEWAJIBAN + EKUITAS</span>
            <span className="font-mono text-emerald-400 text-base">
              {formatterIDR.format(balanceSheetData.totalLiabilities + balanceSheetData.equity)}
            </span>
          </div>
        </div>
      </div>

      {isPersonalMode && !showTrialBalanceInPersonal ? (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`px-2 py-0.5 text-xs font-bold rounded-md ${
                categoryLedgerSummary.isReconciled
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-rose-100 text-rose-800'
              }`}
            >
              {categoryLedgerSummary.isReconciled
                ? 'Saldo Seimbang'
                : `${categoryLedgerSummary.unreconciledWalletCount} Rekening Selisih`}
            </span>
            <span className="text-xs text-slate-600 font-medium">
              Rincian Neraca Saldo (Debit/Kredit) dan cek saldo rekening disembunyikan pada Mode
              Ringkas.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowTrialBalanceInPersonal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer shrink-0 self-start sm:self-auto"
          >
            <span>Lihat Neraca Saldo</span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-xs text-emerald-300">Neraca Saldo</h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Ringkasan posisi aset, kewajiban, ekuitas, pemasukan, dan pengeluaran per
                  kategori.
                </p>
              </div>
              <div className="flex items-center gap-2 text-right">
                {isPersonalMode && (
                  <button
                    type="button"
                    onClick={() => setShowTrialBalanceInPersonal(false)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
                  >
                    Sembunyikan
                  </button>
                )}
                <span
                  className={`px-2 py-0.5 text-xs font-black rounded-md uppercase ${
                    Math.abs(
                      categoryLedgerSummary.totalTrialDebit - categoryLedgerSummary.totalTrialCredit
                    ) < 1 && categoryLedgerSummary.isReconciled
                      ? 'bg-emerald-700 text-white'
                      : 'bg-rose-700 text-white'
                  }`}
                >
                  {Math.abs(
                    categoryLedgerSummary.totalTrialDebit - categoryLedgerSummary.totalTrialCredit
                  ) < 1 && categoryLedgerSummary.isReconciled
                    ? 'SEIMBANG'
                    : 'PERLU DICEK'}
                </span>
              </div>
            </div>

            {(() => {
              const rows = categoryLedgerSummary.trialBalanceRows;
              const tbSlice = computePaginationSlice(rows, trialBalancePage, trialBalancePageSize);
              const grandDebit = categoryLedgerSummary.totalTrialDebit;
              const grandCredit = categoryLedgerSummary.totalTrialCredit;
              const isTrialBalanced =
                Math.abs(grandDebit - grandCredit) < 1 && categoryLedgerSummary.isReconciled;
              const groupColors: Record<string, string> = {
                Aset: 'bg-emerald-100 text-emerald-800',
                Kewajiban: 'bg-rose-100 text-rose-800',
                Ekuitas: 'bg-blue-100 text-blue-800',
                Pemasukan: 'bg-emerald-50 text-emerald-700',
                Pengeluaran: 'bg-amber-100 text-amber-800',
              };

              return (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2.5 text-left font-extrabold text-slate-600 uppercase tracking-wider text-xs">
                            Kategori / Pos
                          </th>
                          <th className="px-4 py-2.5 text-center font-extrabold text-slate-600 uppercase tracking-wider text-xs w-28">
                            Kelompok
                          </th>
                          <th className="px-4 py-2.5 text-right font-extrabold text-blue-700 uppercase tracking-wider text-xs w-36">
                            Total Debit
                          </th>
                          <th className="px-4 py-2.5 text-right font-extrabold text-slate-700 uppercase tracking-wider text-xs w-36">
                            Total Kredit
                          </th>
                          <th className="px-4 py-2.5 text-right font-extrabold text-slate-600 uppercase tracking-wider text-xs w-36">
                            Saldo Akhir
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {tbSlice.pageItems.map((row) => {
                          const isCreditNormal =
                            row.group === 'Kewajiban' ||
                            row.group === 'Ekuitas' ||
                            row.group === 'Pemasukan';
                          const txTypeHint =
                            row.group === 'Pemasukan'
                              ? 'income'
                              : row.group === 'Pengeluaran'
                              ? 'expense'
                              : undefined;
                          return (
                            <tr key={row.key} className="hover:bg-slate-50 transition">
                              <td className="px-4 py-2 text-slate-800 font-semibold">
                                <div className="flex items-center gap-2 min-w-0">
                                  <CategoryIconBadge
                                    categoryName={row.label}
                                    transactionType={txTypeHint}
                                    categories={masterCategories}
                                    size="xs"
                                  />
                                  <span className="truncate">{row.label}</span>
                                  {row.txCount !== undefined && row.txCount > 0 && (
                                    <span className="text-xs font-normal text-slate-400 shrink-0">
                                      ({row.txCount} trx)
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded text-xs font-bold ${
                                    groupColors[row.group] || 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {row.group}
                                </span>
                              </td>
                              <td className="px-4 py-2 text-right font-mono tabular-nums text-blue-700 font-semibold">
                                {row.debit > 0 ? formatterIDR.format(row.debit) : '-'}
                              </td>
                              <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700 font-semibold">
                                {row.credit > 0 ? formatterIDR.format(row.credit) : '-'}
                              </td>
                              <td
                                className={`px-4 py-2 text-right font-mono tabular-nums font-black ${
                                  row.balance > 0
                                    ? isCreditNormal
                                      ? 'text-slate-800'
                                      : 'text-emerald-700'
                                    : row.balance < 0
                                    ? 'text-rose-700'
                                    : 'text-slate-500'
                                }`}
                              >
                                {row.balance !== 0 ? formatterIDR.format(row.balance) : 'Rp 0'}
                              </td>
                            </tr>
                          );
                        })}
                        <tr className="bg-slate-900 text-white font-black text-xs border-t-2 border-slate-700">
                          <td colSpan={2} className="px-4 py-3 uppercase tracking-wider">
                            TOTAL ({rows.length} POS)
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-blue-300">
                            {formatterIDR.format(grandDebit)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">
                            {formatterIDR.format(grandCredit)}
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-mono tabular-nums ${
                              isTrialBalanced ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {isTrialBalanced
                              ? 'SEIMBANG'
                              : categoryLedgerSummary.totalWalletVariance >= 1
                              ? `Selisih Dompet: ${formatterIDR.format(
                                  categoryLedgerSummary.totalWalletVariance
                                )}`
                              : `Selisih: ${formatterIDR.format(grandDebit - grandCredit)}`}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="px-4 pb-3 border-t border-slate-100">
                    <TablePaginationBar
                      totalItems={rows.length}
                      currentPage={tbSlice.safePage}
                      pageSize={trialBalancePageSize}
                      onPageChange={setTrialBalancePage}
                      onPageSizeChange={(size) => {
                        setTrialBalancePageSize(size);
                        setTrialBalancePage(1);
                      }}
                      pageSizeOptions={[10, 15, 25, 50]}
                      itemLabel="pos neraca saldo"
                    />
                  </div>
                </>
              );
            })()}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-xs text-blue-300">
                  Cek Kesesuaian Saldo Rekening
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Perbandingan saldo awal dan mutasi transaksi dengan saldo tercatat di setiap
                  rekening.
                </p>
              </div>
              <span
                className={`px-2 py-0.5 text-xs font-black rounded-md uppercase ${
                  categoryLedgerSummary.isReconciled
                    ? 'bg-emerald-700 text-white'
                    : 'bg-rose-700 text-white'
                }`}
              >
                {categoryLedgerSummary.isReconciled
                  ? 'SESUAI'
                  : `${categoryLedgerSummary.unreconciledWalletCount} SELISIH`}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-extrabold text-slate-600 uppercase tracking-wider text-xs">
                      Rekening
                    </th>
                    <th className="px-3 py-2.5 text-right font-extrabold text-slate-600 uppercase tracking-wider text-xs">
                      Saldo Awal
                    </th>
                    <th className="px-3 py-2.5 text-right font-extrabold text-emerald-700 uppercase tracking-wider text-xs">
                      Masuk
                    </th>
                    <th className="px-3 py-2.5 text-right font-extrabold text-rose-700 uppercase tracking-wider text-xs">
                      Keluar
                    </th>
                    <th className="px-3 py-2.5 text-right font-extrabold text-blue-700 uppercase tracking-wider text-xs">
                      Saldo Hitung
                    </th>
                    <th className="px-3 py-2.5 text-right font-extrabold text-slate-700 uppercase tracking-wider text-xs">
                      Saldo Tercatat
                    </th>
                    <th className="px-4 py-2.5 text-right font-extrabold text-slate-600 uppercase tracking-wider text-xs">
                      Selisih
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {categoryLedgerSummary.walletReconciliations.map((w) => (
                    <tr key={w.accountId} className="hover:bg-slate-50 transition">
                      <td className="px-4 py-2 font-semibold text-slate-800">
                        <span>{w.accountName}</span>
                        <span className="text-xs font-normal text-slate-400 ml-1.5">
                          ({w.txCount} trx)
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                        {formatterIDR.format(w.startingBalance - w.initialDebt)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                        {w.totalIn > 0 ? `+${formatterIDR.format(w.totalIn)}` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-rose-700 font-semibold">
                        {w.totalOut > 0 ? `-${formatterIDR.format(w.totalOut)}` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-blue-700 font-bold">
                        {formatterIDR.format(w.calculatedBalance)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900 font-bold">
                        {formatterIDR.format(w.recordedBalance)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums font-black">
                        {w.isReconciled ? (
                          <span className="text-emerald-700">Rp 0 (Sesuai)</span>
                        ) : (
                          <span className="text-rose-700">
                            {w.variance > 0 ? '+' : ''}
                            {formatterIDR.format(w.variance)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
