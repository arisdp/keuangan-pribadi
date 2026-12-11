import React, { useMemo, useState } from 'react';
import { Account, Debt, Transaction } from '../types';
import {
  BalanceSheetLiabilityGroup,
  buildBalanceSheetLiabilityGroups,
  filterLiabilityRowsByStatus,
  LiabilityStatusFilter,
} from '../utils/balanceSheetLiabilities';
import { AccountBrandBadge } from './FinanceIcons';

interface BalanceSheetLiabilitiesModuleProps {
  accounts: Account[];
  debts: Debt[];
  transactions: Transaction[];
  ledgerCreditBillsTotal: number;
  ledgerActiveLoansTotal: number;
  otherCurrentLiabilities?: number;
  totalLiabilities: number;
  formatterIDR: Intl.NumberFormat;
}

export const BalanceSheetLiabilitiesModule: React.FC<BalanceSheetLiabilitiesModuleProps> = ({
  accounts,
  debts,
  transactions,
  ledgerCreditBillsTotal,
  ledgerActiveLoansTotal,
  otherCurrentLiabilities = 0,
  totalLiabilities,
  formatterIDR,
}) => {
  const [statusFilter, setStatusFilter] = useState<LiabilityStatusFilter>('all');

  const structured = useMemo(
    () =>
      buildBalanceSheetLiabilityGroups({
        accounts,
        debts,
        transactions,
        ledgerCreditBillsTotal,
        ledgerActiveLoansTotal,
      }),
    [accounts, debts, transactions, ledgerCreditBillsTotal, ledgerActiveLoansTotal]
  );

  const renderGroupTable = (
    group: BalanceSheetLiabilityGroup,
    options: {
      isRevolving: boolean;
      emptyRegisteredText: string;
      subtotalLabel: string;
      subtotalAmount: number;
      journalDelta?: number;
      journalDeltaLabel?: string;
    }
  ) => {
    const visibleRows = filterLiabilityRowsByStatus(group.rows, statusFilter);
    const showJournalDelta =
      typeof options.journalDelta === 'number' &&
      Math.abs(options.journalDelta) >= 1 &&
      statusFilter !== 'paid';

    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
          <p className="font-bold text-slate-800 text-[11px] uppercase tracking-wide">
            {group.title}
          </p>
          <span className="text-[11px] text-slate-500 font-mono tabular-nums">
            {group.activeCount} aktif · {group.paidCount} lunas
          </span>
        </div>

        {group.rows.length === 0 ? (
          <div className="py-2.5 px-2 text-[11px] text-slate-400 italic">
            {options.emptyRegisteredText}
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="py-2.5 px-2 text-[11px] text-slate-500 flex items-center justify-between gap-2">
            <span>
              Tidak ada baris berstatus {statusFilter === 'active' ? 'Aktif' : 'Lunas'} pada kelompok ini.
            </span>
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className="text-slate-700 font-semibold underline hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tampilkan Semua
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[10px] font-semibold text-slate-500">
                  <th className="py-1.5 pr-2">Akun / Pinjaman</th>
                  <th className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {options.isRevolving ? 'Sisa Tagihan' : 'Sisa Pokok'}
                  </th>
                  <th className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {options.isRevolving ? 'Limit Tersedia' : 'Plafon / Limit'}
                  </th>
                  <th className="py-1.5 pl-2 text-right whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRows.map((row, idx) => (
                  <tr
                    key={row.id ? `${group.key}-${row.id}-${idx}` : `${group.key}-${idx}`}
                    className="hover:bg-slate-50/70 transition-colors"
                  >
                    <td className="py-2 pr-2 align-top">
                      <div className="flex items-start gap-2">
                        <AccountBrandBadge
                          name={row.name}
                          type={
                            group.key === 'credit-card'
                              ? 'credit-card'
                              : group.key === 'paylater'
                              ? 'paylater'
                              : 'loan'
                          }
                          iconKey={accounts.find((a) => a.id === row.id)?.iconKey}
                          size="xs"
                          className="mt-0.5"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 leading-snug">
                            {row.name}
                            {row.isMostUsed && (
                              <span className="text-amber-700 font-medium">
                                {' '}
                                · Paling sering dipakai
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                            {options.isRevolving ? (
                              <>
                                {row.txCount} transaksi
                                {row.creditLimit !== null && row.utilizationPct !== null
                                  ? ` · Limit ${formatterIDR.format(row.creditLimit)} (${row.utilizationPct.toFixed(1)}%)`
                                  : ' · Limit belum diatur'}
                              </>
                            ) : (
                              <>
                                {row.typeLabel}
                                {row.status === 'active'
                                  ? ` · Cicilan ${formatterIDR.format(row.monthlyInstallment)}/bln · ${row.apr}% APR`
                                  : ' · Kewajiban selesai'}
                                {row.txCount > 0 ? ` · ${row.txCount}x angsuran` : ''}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-2 px-2 text-right align-top font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          row.remainingAmount > 0 ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {formatterIDR.format(row.remainingAmount)}
                      </span>
                    </td>

                    <td className="py-2 px-2 text-right align-top font-mono tabular-nums whitespace-nowrap">
                      {options.isRevolving ? (
                        row.creditLimit !== null ? (
                          <div>
                            <div
                              className={`font-semibold ${
                                row.overlimitAmount > 0
                                  ? 'text-rose-600'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {formatterIDR.format(row.availableLimit ?? 0)}
                            </div>
                            {row.overlimitAmount > 0 && (
                              <div className="text-[10px] text-rose-600">
                                Overlimit {formatterIDR.format(row.overlimitAmount)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )
                      ) : row.originalPlafon !== null && row.originalPlafon > 0 ? (
                        <div>
                          <div className="font-medium text-slate-700">
                            {formatterIDR.format(row.originalPlafon)}
                          </div>
                          <div className="text-[10px] text-slate-400 font-sans">
                            Plafon awal
                          </div>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400 font-sans">
                          Non-Limit
                        </span>
                      )}
                    </td>

                    <td className="py-2 pl-2 text-right align-top whitespace-nowrap">
                      <span
                        className={`font-semibold text-[11px] ${
                          row.status === 'active'
                            ? 'text-rose-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {row.statusLabel}
                      </span>
                    </td>
                  </tr>
                ))}

                {showJournalDelta && options.journalDeltaLabel && (
                  <tr className="text-slate-500">
                    <td className="py-2 pr-2" colSpan={2}>
                      {options.journalDeltaLabel}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-rose-600" colSpan={2}>
                      {formatterIDR.format(options.journalDelta!)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-800 border-t border-slate-200 pt-1.5 text-xs">
          <span>{options.subtotalLabel}</span>
          <div className="flex items-center gap-4 font-mono tabular-nums">
            {options.isRevolving && group.subtotalLimit > 0 && (
              <span className="text-[11px] font-medium text-slate-500">
                Limit Tersedia: {formatterIDR.format(group.subtotalAvailableLimit)}
              </span>
            )}
            <span className="text-rose-600">
              {formatterIDR.format(options.subtotalAmount)}
            </span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      {/* Dark Section Header */}
      <div className="p-4 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="font-extrabold text-xs uppercase tracking-wider text-rose-400">
            2. KEWAJIBAN / UTANG (LIABILITIES)
          </h3>
          <p className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
            {structured.totalActiveCount} aktif · {structured.totalPaidCount} lunas · Total {structured.totalCount} pos kewajiban
          </p>
        </div>

        {/* Global Status Filter controlling all 3 groups */}
        <div className="flex items-center gap-1 p-0.5 bg-slate-800 rounded-lg self-start sm:self-auto shrink-0">
          {(
            [
              { id: 'all', label: `Semua (${structured.totalCount})` },
              { id: 'active', label: `Aktif (${structured.totalActiveCount})` },
              { id: 'paid', label: `Lunas (${structured.totalPaidCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3 Separate Structured Tables */}
      <div className="p-4 space-y-6 text-xs">
        {renderGroupTable(structured.creditCards, {
          isRevolving: true,
          emptyRegisteredText: 'Belum ada akun Kartu Kredit terdaftar.',
          subtotalLabel: 'Subtotal Kartu Kredit',
          subtotalAmount: structured.creditCards.subtotalRemaining,
        })}

        {renderGroupTable(structured.paylaters, {
          isRevolving: true,
          emptyRegisteredText: 'Belum ada akun PayLater terdaftar.',
          subtotalLabel: 'Subtotal PayLater',
          subtotalAmount: structured.paylaters.subtotalRemaining,
        })}

        {Math.abs(structured.creditJournalDelta) >= 1 && statusFilter !== 'paid' && (
          <div className="py-2 px-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-slate-600 text-[11px]">
            <span>Penyesuaian Jurnal Kartu Kredit / PayLater (2100/2200)</span>
            <span className="font-mono tabular-nums font-semibold text-rose-600">
              {formatterIDR.format(structured.creditJournalDelta)}
            </span>
          </div>
        )}

        {renderGroupTable(structured.bankLoans, {
          isRevolving: false,
          emptyRegisteredText: 'Belum ada pinjaman bank, personal, atau KPR tercatat.',
          subtotalLabel: 'Subtotal Pinjaman Bank / Personal / KPR',
          subtotalAmount: ledgerActiveLoansTotal,
          journalDelta: structured.loanJournalDelta,
          journalDeltaLabel: 'Penyesuaian Jurnal Pinjaman & Bunga Akrual (2300/2310/2390)',
        })}

        {Math.abs(otherCurrentLiabilities) >= 1 && (
          <div className="py-2 px-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-slate-700 text-[11px]">
            <span>Kewajiban Lancar Lainnya (Utang Pajak PPh/TDS 2150 &amp; Uang Muka 2190)</span>
            <span className="font-mono tabular-nums font-semibold text-rose-700">
              {formatterIDR.format(otherCurrentLiabilities)}
            </span>
          </div>
        )}

        <div className="p-3 bg-rose-50 rounded-lg border border-rose-200 flex justify-between items-center font-black text-xs text-rose-900">
          <span>TOTAL KEWAJIBAN (UTANG)</span>
          <span className="font-mono tabular-nums text-sm">
            {formatterIDR.format(totalLiabilities)}
          </span>
        </div>
      </div>
    </div>
  );
};
