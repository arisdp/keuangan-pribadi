import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleHelp } from 'lucide-react';
import { Debt, Transaction } from '../../types';
import { reviewAccountingHistory } from '../../utils/accountingHistoryReview';
import { formatterIDR } from '../../utils/formatters';

interface AccountingHistoryReviewProps {
  transactions: Transaction[];
  debts: Debt[];
  onUpdateTransactions?: (transactions: Transaction[]) => void;
}

export const AccountingHistoryReview: React.FC<AccountingHistoryReviewProps> = ({
  transactions,
  debts,
  onUpdateTransactions,
}) => {
  const review = useMemo(
    () => reviewAccountingHistory(transactions, debts),
    [transactions, debts]
  );
  const debtVarianceCount = review.debtBalances.filter((item) => item.status === 'variance').length;
  const unverifiableDebtCount = review.debtBalances.filter((item) => item.status === 'unverifiable').length;
  const [basisInputs, setBasisInputs] = useState<Record<string, { amount: string; reference: string }>>({});

  const updateBasisInput = (transactionId: string, field: 'amount' | 'reference', value: string) => {
    setBasisInputs((current) => ({
      ...current,
      [transactionId]: {
        amount: current[transactionId]?.amount || '',
        reference: current[transactionId]?.reference || '',
        [field]: value,
      },
    }));
  };

  const confirmCostBasis = (transactionId: string) => {
    const input = basisInputs[transactionId];
    const amount = input ? Number(input.amount) : NaN;
    if (!input || !input.amount.trim() || !Number.isFinite(amount) || amount < 0 || !input.reference.trim() || !onUpdateTransactions) return;
    const confirmedAt = new Date().toISOString();
    onUpdateTransactions(transactions.map((tx) =>
      tx.id === transactionId
        ? {
            ...tx,
            investmentCostBasis: amount,
            investmentCostBasisReference: input.reference.trim(),
            investmentCostBasisConfirmedAt: confirmedAt,
          }
        : tx
    ));
    setBasisInputs((current) => {
      const next = { ...current };
      delete next[transactionId];
      return next;
    });
  };

  return (
    <section className="mb-6 rounded-xl border border-amber-200 bg-amber-50/70 p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
        <div>
          <h2 className="font-bold text-slate-900">Tinjauan Histori Akuntansi</h2>
          <p className="mt-1 text-sm text-slate-700">
                Pemeriksaan ini tidak mengubah saldo atau menebak nilai perolehan. Cocok dengan transaksi bukan
                berarti sudah diverifikasi ke dokumen eksternal. Cocokkan setiap temuan dengan bukti transaksi
                atau dokumen pemberi pinjaman sebelum membuat koreksi.
          </p>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="rounded-lg border border-white bg-white p-4">
          <h3 className="font-semibold text-slate-900">
            Penjualan investasi tanpa nilai perolehan ({review.legacyInvestmentSales.length})
          </h3>
          {review.legacyInvestmentSales.length === 0 ? (
            <p className="mt-2 flex items-center gap-2 text-sm text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> Semua penjualan memiliki snapshot nilai perolehan.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {review.legacyInvestmentSales.map((sale) => (
                <li key={sale.transactionId} className="py-2 text-sm">
                  <div className="font-medium text-slate-800">{sale.date} · {sale.description}</div>
                  <div className="text-slate-600">
                    Hasil {formatterIDR.format(sale.proceeds)}
                    {sale.investmentId ? ` · Investasi ${sale.investmentId}` : ''}
                    {' · '}ID {sale.transactionId}
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label={`Nilai perolehan ${sale.description}`}
                      placeholder="Nilai perolehan yang dilepas"
                      className="rounded border border-slate-300 px-2 py-1 text-slate-900"
                      value={basisInputs[sale.transactionId]?.amount || ''}
                      onChange={(event) => updateBasisInput(sale.transactionId, 'amount', event.target.value)}
                    />
                    <input
                      type="text"
                      aria-label={`Referensi bukti ${sale.description}`}
                      placeholder="Referensi bukti (mis. konfirmasi broker)"
                      className="rounded border border-slate-300 px-2 py-1 text-slate-900"
                      value={basisInputs[sale.transactionId]?.reference || ''}
                      onChange={(event) => updateBasisInput(sale.transactionId, 'reference', event.target.value)}
                    />
                    <button
                      type="button"
                      className="rounded bg-slate-900 px-3 py-1 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
                      disabled={
                        !onUpdateTransactions ||
                        !basisInputs[sale.transactionId]?.amount.trim() ||
                        !basisInputs[sale.transactionId]?.reference.trim() ||
                        !Number.isFinite(Number(basisInputs[sale.transactionId]?.amount)) ||
                        Number(basisInputs[sale.transactionId]?.amount) < 0
                      }
                      onClick={() => confirmCostBasis(sale.transactionId)}
                    >
                      Konfirmasi basis
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-lg border border-white bg-white p-4">
          <h3 className="font-semibold text-slate-900">
            Rekonsiliasi saldo pokok utang ({debtVarianceCount} selisih · {unverifiableDebtCount} belum dapat diverifikasi)
          </h3>
          {review.debtBalances.length === 0 ? (
            <p className="mt-2 text-sm text-slate-600">Belum ada utang untuk diperiksa.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {review.debtBalances.map((debt) => (
                <li key={debt.debtId} className="py-2 text-sm">
                  <div className="flex items-center gap-2 font-medium text-slate-800">
                    {debt.status === 'matches_history' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                    ) : debt.status === 'variance' ? (
                      <AlertTriangle className="h-4 w-4 text-rose-700" />
                    ) : (
                      <CircleHelp className="h-4 w-4 text-amber-700" />
                    )}
                    {debt.debtName}
                    {debt.status === 'matches_history' && (
                      <span className="text-xs font-normal text-emerald-700">Konsisten dengan histori</span>
                    )}
                  </div>
                  <div className="ml-6 text-slate-600">
                    Saldo tersimpan {formatterIDR.format(debt.storedBalance)}
                    {debt.expectedBalance !== null && (
                      <>
                        {' · '}Hasil transaksi {formatterIDR.format(debt.expectedBalance)}
                        {' · '}Selisih {formatterIDR.format(debt.variance || 0)}
                      </>
                    )}
                  </div>
                  {debt.reason && <p className="ml-6 text-xs text-amber-800">{debt.reason}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <p className="mt-4 text-xs text-slate-600">
        Pola pembanding: <a className="underline" href="https://github.com/moneymanagerex/moneymanagerex/blob/1581fce40bd4467f7742f35e88021413af0ce9b3/src/model/StockModel.cpp" target="_blank" rel="noreferrer">Money Manager EX</a> menghitung laba terealisasi dengan harga rata-rata per saham;
        {' '}<a className="underline" href="https://github.com/ananthakumaran/paisa/blob/e461de91bcd7773fc3a057fa04a397564aa10062/docs/reference/sheets.md" target="_blank" rel="noreferrer">Paisa</a> mendukung FIFO;
        {' '}<a className="underline" href="https://github.com/ghostfolio/ghostfolio/blob/040b121c2d7438355d84c4cbad2628a9960c6a61/apps/api/src/app/portfolio/calculator/portfolio-calculator.ts" target="_blank" rel="noreferrer">Ghostfolio</a> menghitung valuasi dari aktivitas beli/jual;
        {' '}<a className="underline" href="https://github.com/firefly-iii/firefly-iii/blob/cb8f968da72ac11d177986ca8d7028b66fcb209e/app/Repositories/TransactionGroup/TransactionGroupRepository.php" target="_blank" rel="noreferrer">Firefly III</a> mengelompokkan jurnal transaksi terkait.
        Ini referensi implementasi, bukan penetapan kebijakan SAK/PSAK. Metode dan bukti perlu ditetapkan akuntan sesuai instrumen.
      </p>
    </section>
  );
};
