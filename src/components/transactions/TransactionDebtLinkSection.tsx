import React from 'react';
import { Account, Debt, KprCoaMappingConfig, TransactionType } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import {
  applyAccountBalanceChange,
  applyCreditBillPayment,
  calculateKprInstallmentBreakdown,
  getAccountCreditBill,
  getTransactionAccountDelta,
} from '../../utils/accountingEngine';
import { AlertTriangle, Home, ShieldCheck } from 'lucide-react';

export type UnifiedDebtEntry = Debt & { isAccount?: boolean };

export interface TransactionDebtLinkSectionProps {
  type: TransactionType;
  category: string;
  setCategory: (cat: string) => void;
  isDebtPayMode: boolean;
  date: string;
  accountId: string;
  amount: string;
  setAmount: (val: string) => void;
  setDescription: (val: string) => void;
  accounts: Account[];
  allDebts: UnifiedDebtEntry[];
  kprCoaMapping: KprCoaMappingConfig;
  debtCategoryOptions: string[];
  linkedDebtId: string;
  setLinkedDebtId: (id: string) => void;
  splitPrincipalInterest: boolean;
  setSplitPrincipalInterest: (val: boolean) => void;
  interestPortion: string;
  setInterestPortion: (val: string) => void;
  estimateMonthlyDebtInterest: (debt: UnifiedDebtEntry, payAmount: number) => number;
  newDebtName: string;
  setNewDebtName: (val: string) => void;
  newDebtInterestRate: string;
  setNewDebtInterestRate: (val: string) => void;
  newDebtMinPayment: string;
  setNewDebtMinPayment: (val: string) => void;
  newDebtPurpose: 'productive' | 'consumptive';
  setNewDebtPurpose: (val: 'productive' | 'consumptive') => void;
  newDebtCategory: string;
  setNewDebtCategory: (val: string) => void;
  newDebtDisbursementMode: 'cash' | 'direct_asset' | 'direct_expense';
  setNewDebtDisbursementMode: (val: 'cash' | 'direct_asset' | 'direct_expense') => void;
  newDebtDisbursementCoaCode: string;
  setNewDebtDisbursementCoaCode: (val: string) => void;
  formatterIDR: Intl.NumberFormat;
}

export const TransactionDebtLinkSection: React.FC<TransactionDebtLinkSectionProps> = ({
  type,
  category,
  setCategory,
  isDebtPayMode,
  date,
  accountId,
  amount,
  setAmount,
  setDescription,
  accounts,
  allDebts,
  kprCoaMapping,
  debtCategoryOptions,
  linkedDebtId,
  setLinkedDebtId,
  splitPrincipalInterest,
  setSplitPrincipalInterest,
  interestPortion,
  setInterestPortion,
  estimateMonthlyDebtInterest,
  newDebtName,
  setNewDebtName,
  newDebtInterestRate,
  setNewDebtInterestRate,
  newDebtMinPayment,
  setNewDebtMinPayment,
  newDebtPurpose,
  setNewDebtPurpose,
  newDebtCategory,
  setNewDebtCategory,
  newDebtDisbursementMode,
  setNewDebtDisbursementMode,
  newDebtDisbursementCoaCode,
  setNewDebtDisbursementCoaCode,
  formatterIDR,
}) => {
  return (
    <>
      {isDebtPayMode &&
        (() => {
          const activeDebtsList = allDebts.filter((d) => d.balance > 0);
          const selectedDebtObj = activeDebtsList.find((d) => d.id === linkedDebtId);
          const sourceAccObj = accounts.find((a) => a.id === accountId);
          const parsedPayAmt = Math.abs(parseFloat(amount) || 0);
          const canSplitLoan = Boolean(
            selectedDebtObj && !selectedDebtObj.isAccount && (selectedDebtObj.interestRate || 0) > 0
          );
          const activeInterestAmt =
            canSplitLoan && splitPrincipalInterest
              ? Math.min(parsedPayAmt, Math.abs(parseFloat(interestPortion) || 0))
              : 0;
          const effectivePrincipalPay = Math.max(0, parsedPayAmt - activeInterestAmt);
          const isInsufficientSource = Boolean(
            sourceAccObj && parsedPayAmt > 0 && sourceAccObj.currentBalance < parsedPayAmt
          );
          const isOverDebtBalance = Boolean(
            selectedDebtObj && effectivePrincipalPay > selectedDebtObj.balance
          );
          const isSameCardAccount = Boolean(
            linkedDebtId && linkedDebtId === `acc-debt-${accountId}`
          );

          return (
            <div className="bg-emerald-50/70 p-4 rounded-xl border border-emerald-200 space-y-3 animate-slide-in">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase text-emerald-900">
                  <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                  Pembayaran Cicilan Hutang &amp; KPR
                </div>
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  1 Proses Terintegrasi
                </span>
              </div>
              <p className="text-xs text-emerald-800/90 leading-snug">
                Mencatat pengeluaran jurnal, memotong saldo rekening sumber, dan mengurangi sisa
                pokok hutang/KPR secara bersamaan tanpa duplikasi.
              </p>

              <div>
                <span className="block text-xs font-bold text-slate-600 mb-1">
                  Pilih Hutang / KPR yang Dibayar atau Dilunasi
                </span>
                {activeDebtsList.length === 0 ? (
                  <div className="text-xs text-rose-600 bg-rose-50 px-3 py-2 rounded-lg border border-rose-100 font-medium">
                    Belum ada catatan utang atau KPR aktif. Silakan tambah utang atau KPR baru
                    melalui menu <strong>Hutang</strong> terlebih dahulu.
                  </div>
                ) : (
                  <select
                    value={linkedDebtId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setLinkedDebtId(nextId);
                      const picked = activeDebtsList.find((d) => d.id === nextId);
                      if (picked) {
                        const suggested =
                          picked.minPayment > 0
                            ? Math.min(picked.minPayment, picked.balance)
                            : picked.balance;
                        const roundedSuggested = Math.round(suggested);
                        setAmount(String(roundedSuggested));
                        const hasRate = !picked.isAccount && (picked.interestRate || 0) > 0;
                        setSplitPrincipalInterest(hasRate);
                        setInterestPortion(
                          String(estimateMonthlyDebtInterest(picked, roundedSuggested))
                        );
                        const isKpr =
                          picked.category === 'KPR / Properti' || Boolean(picked.kprScheme);
                        if (isKpr) {
                          setCategory(kprCoaMapping.principalPaymentCategory || 'Cicilan KPR');
                        } else if (
                          category.trim().toLowerCase() ===
                          (kprCoaMapping.principalPaymentCategory || 'Cicilan KPR').toLowerCase()
                        ) {
                          setCategory('Cicilan / Pelunasan Utang');
                        }
                        setDescription(
                          isKpr
                            ? `Pembayaran Cicilan KPR: ${picked.name}`
                            : `Pembayaran Cicilan Hutang: ${picked.name}`
                        );
                      }
                    }}
                    className="w-full bg-white border border-emerald-300 rounded-lg px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 font-bold cursor-pointer"
                    required
                  >
                    <option value="">-- Pilih Hutang / KPR / Tagihan --</option>
                    {activeDebtsList.map((d) => {
                      const isKpr = d.category === 'KPR / Properti' || Boolean(d.kprScheme);
                      return (
                        <option key={d.id} value={d.id}>
                          {isKpr ? '[KPR] ' : ''}
                          {d.name} (Sisa: {formatterIDR.format(d.balance)})
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>

              {selectedDebtObj && (
                <div className="bg-white rounded-xl border border-emerald-200/80 p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {(selectedDebtObj.category === 'KPR / Properti' ||
                        Boolean(selectedDebtObj.kprScheme)) && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-blue-100 text-blue-700 rounded text-xs font-bold shrink-0">
                          <Home className="h-3 w-3" /> KPR
                        </span>
                      )}
                      <span className="font-extrabold text-slate-800 truncate">
                        {selectedDebtObj.name}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-slate-500">
                      Bunga {selectedDebtObj.interestRate}% · Jth Tempo Tgl{' '}
                      {selectedDebtObj.dueDay || '-'}
                    </span>
                  </div>

                  {(selectedDebtObj.category === 'KPR / Properti' ||
                    Boolean(selectedDebtObj.kprScheme)) &&
                    (() => {
                      const schemePreview = calculateKprInstallmentBreakdown({
                        debt: selectedDebtObj,
                        paymentAmount:
                          parsedPayAmt > 0
                            ? parsedPayAmt
                            : selectedDebtObj.minPayment || selectedDebtObj.balance || 0,
                        paymentDate: date,
                        baseCoaMapping: kprCoaMapping,
                        creditAccountCoaCode: '',
                      });
                      return (
                        <div className="text-xs font-mono tabular-nums text-blue-700 bg-blue-50/70 border border-blue-100 rounded-lg px-2.5 py-1.5 space-y-0.5">
                          <div>
                            Skema KPR:{' '}
                            <strong>
                              {schemePreview.phaseLabel} ({schemePreview.activeAnnualRate}%/thn)
                            </strong>{' '}
                            · Bulan ke-{schemePreview.elapsedMonths}
                          </div>
                          <div className="font-sans text-slate-600">
                            Cicilan otomatis dipisah: pokok mengurangi saldo KPR, bunga dicatat
                            sebagai Beban Bunga KPR.
                          </div>
                        </div>
                      );
                    })()}

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-slate-50 p-2 rounded-lg">
                      <span className="text-slate-500 block font-semibold">Sisa Pokok Saat Ini</span>
                      <strong className="text-rose-700 font-mono text-xs">
                        {formatterIDR.format(selectedDebtObj.balance)}
                      </strong>
                    </div>
                    <div className="bg-slate-50 p-2 rounded-lg">
                      <span className="text-slate-500 block font-semibold">Cicilan Bulanan</span>
                      <strong className="text-slate-800 font-mono text-xs">
                        {formatterIDR.format(selectedDebtObj.minPayment || 0)}
                      </strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {selectedDebtObj.minPayment > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const cicilan = Math.round(
                            Math.min(selectedDebtObj.minPayment, selectedDebtObj.balance)
                          );
                          setAmount(String(cicilan));
                          const hasRate =
                            !selectedDebtObj.isAccount && (selectedDebtObj.interestRate || 0) > 0;
                          setSplitPrincipalInterest(hasRate);
                          setInterestPortion(
                            String(estimateMonthlyDebtInterest(selectedDebtObj, cicilan))
                          );
                          const isKpr =
                            selectedDebtObj.category === 'KPR / Properti' ||
                            Boolean(selectedDebtObj.kprScheme);
                          setDescription(
                            isKpr
                              ? `Pembayaran Cicilan KPR: ${selectedDebtObj.name}`
                              : `Pembayaran Cicilan Hutang: ${selectedDebtObj.name}`
                          );
                        }}
                        className="flex-1 py-1.5 px-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition cursor-pointer"
                      >
                        Isi Cicilan (
                        {formatterIDR.format(
                          Math.min(selectedDebtObj.minPayment, selectedDebtObj.balance)
                        )}
                        )
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const payoff = Math.round(selectedDebtObj.balance);
                        setAmount(String(payoff));
                        setSplitPrincipalInterest(false);
                        setInterestPortion('0');
                        const isKpr =
                          selectedDebtObj.category === 'KPR / Properti' ||
                          Boolean(selectedDebtObj.kprScheme);
                        setDescription(
                          isKpr
                            ? `Pelunasan Penuh KPR: ${selectedDebtObj.name}`
                            : `Pelunasan Penuh Hutang: ${selectedDebtObj.name}`
                        );
                      }}
                      className="flex-1 py-1.5 px-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold transition cursor-pointer"
                    >
                      Lunasi Penuh ({formatterIDR.format(selectedDebtObj.balance)})
                    </button>
                  </div>

                  {canSplitLoan && (
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={splitPrincipalInterest}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setSplitPrincipalInterest(checked);
                              if (checked) {
                                setInterestPortion(
                                  String(estimateMonthlyDebtInterest(selectedDebtObj, parsedPayAmt))
                                );
                              } else {
                                setInterestPortion('0');
                              }
                            }}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          <span className="font-bold text-slate-700">
                            Pisahkan Pokok &amp; Bunga ke Laba Rugi
                          </span>
                        </label>
                        {splitPrincipalInterest && (
                          <button
                            type="button"
                            onClick={() =>
                              setInterestPortion(
                                String(estimateMonthlyDebtInterest(selectedDebtObj, parsedPayAmt))
                              )
                            }
                            className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-blue-700 transition cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Hitung Otomatis
                          </button>
                        )}
                      </div>
                      {splitPrincipalInterest && (
                        <div className="space-y-1.5 pt-1 border-t border-slate-200/80">
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <span className="text-slate-500 block font-semibold mb-1">
                                Porsi Bunga (Beban Laba Rugi)
                              </span>
                              <input
                                type="number"
                                min="0"
                                max={Math.max(0, parsedPayAmt)}
                                value={interestPortion}
                                onChange={(e) => setInterestPortion(e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded px-2 py-1 font-mono tabular-nums font-bold text-slate-800"
                              />
                            </div>
                            <div className="flex flex-col justify-between bg-white border border-slate-200 rounded px-2 py-1">
                              <span className="text-slate-500 font-semibold">
                                Porsi Pokok (- Utang)
                              </span>
                              <span className="font-mono tabular-nums font-bold text-emerald-700">
                                {formatterIDR.format(effectivePrincipalPay)}
                              </span>
                            </div>
                          </div>
                          <p className="text-xs leading-snug text-slate-500">
                            Catatan: Sisa utang hanya berkurang sebesar{' '}
                            <strong>Porsi Pokok</strong>. Pastikan saldo utang di Master Utang
                            adalah <strong>sisa pokok murni</strong> (bukan saldo sementara bank
                            yang sudah ditambah tagihan bunga). Nominal bunga bisa disesuaikan agar
                            cocok Rp 0 dengan mutasi bank.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {parsedPayAmt > 0 && (
                    <div className="pt-2 border-t border-slate-100 space-y-1 text-xs">
                      {sourceAccObj && (
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500 font-semibold">
                            Saldo {sourceAccObj.name}:
                          </span>
                          <span
                            className={`font-mono font-bold ${
                              isInsufficientSource ? 'text-rose-600' : 'text-slate-800'
                            }`}
                          >
                            {formatterIDR.format(sourceAccObj.currentBalance)} &rarr;{' '}
                            {formatterIDR.format(
                              applyAccountBalanceChange(
                                sourceAccObj,
                                getTransactionAccountDelta({
                                  type: 'expense',
                                  amount: parsedPayAmt,
                                })
                              ).currentBalance
                            )}
                          </span>
                        </div>
                      )}
                      {(() => {
                        const creditCardTarget = selectedDebtObj.isAccount
                          ? accounts.find((a) => `acc-debt-${a.id}` === selectedDebtObj.id)
                          : null;
                        if (creditCardTarget) {
                          const projectedCard = applyCreditBillPayment(
                            creditCardTarget,
                            parsedPayAmt,
                            'pay'
                          );
                          const nextBill = getAccountCreditBill(projectedCard);
                          return (
                            <>
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-500 font-semibold">
                                  Sisa Tagihan Setelah Bayar:
                                </span>
                                <span
                                  className={`font-mono tabular-nums font-bold ${
                                    isOverDebtBalance ? 'text-rose-600' : 'text-emerald-700'
                                  }`}
                                >
                                  {isOverDebtBalance
                                    ? 'Nominal melebihi sisa tagihan!'
                                    : nextBill <= 0
                                    ? 'Rp 0 (LUNAS!)'
                                    : formatterIDR.format(nextBill)}
                                </span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-500 font-semibold">
                                  Proyeksi Sisa Limit {creditCardTarget.name}:
                                </span>
                                <span className="font-mono tabular-nums font-bold text-slate-800">
                                  {formatterIDR.format(creditCardTarget.currentBalance)} &rarr;{' '}
                                  {formatterIDR.format(projectedCard.currentBalance)}
                                </span>
                              </div>
                            </>
                          );
                        }
                        return (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500 font-semibold">
                              Sisa Pokok Setelah Bayar:
                            </span>
                            <span
                              className={`font-mono tabular-nums font-bold ${
                                isOverDebtBalance ? 'text-rose-600' : 'text-emerald-700'
                              }`}
                            >
                              {isOverDebtBalance
                                ? 'Porsi pokok melebihi sisa utang!'
                                : selectedDebtObj.balance - effectivePrincipalPay <= 0
                                ? 'Rp 0 (LUNAS!)'
                                : formatterIDR.format(
                                    selectedDebtObj.balance - effectivePrincipalPay
                                  )}
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {(isInsufficientSource || isOverDebtBalance || isSameCardAccount) && (
                    <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-xs font-bold text-rose-700 flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-600 shrink-0 mt-0.5" />
                      <span>
                        {isSameCardAccount
                          ? 'Tidak dapat membayar tagihan kartu/paylater menggunakan rekening tagihan yang sama.'
                          : isInsufficientSource
                          ? `Saldo ${sourceAccObj?.name} tidak mencukupi untuk nominal cicilan ini.`
                          : `Porsi pokok pembayaran (${formatterIDR.format(effectivePrincipalPay)}) melebihi sisa pokok hutang (${formatterIDR.format(selectedDebtObj.balance)}).`}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

      {type === 'income' && category === 'Penerimaan Utang Baru' && (
        <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 space-y-3 animate-slide-in">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-blue-800">
            <ShieldCheck className="h-4 w-4 text-blue-600 shrink-0" />
            Pencatatan Hutang Baru
          </div>
          <div className="space-y-2.5 text-xs">
            <div>
              <label
                htmlFor="nw-tx-new-debt-name"
                className="block text-xs font-bold text-slate-600 mb-1"
              >
                Nama Hutang / Kreditur
              </label>
              <input
                id="nw-tx-new-debt-name"
                type="text"
                placeholder="e.g. Pinjaman Bank Mandiri"
                value={newDebtName}
                onChange={(e) => setNewDebtName(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-medium"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="nw-tx-new-debt-apr"
                  className="block text-xs font-bold text-slate-600 mb-1"
                >
                  Bunga APR (%)
                </label>
                <input
                  id="nw-tx-new-debt-apr"
                  type="number"
                  placeholder="e.g. 12"
                  value={newDebtInterestRate}
                  onChange={(e) => setNewDebtInterestRate(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                  required
                />
              </div>
              <div>
                <label
                  htmlFor="nw-tx-new-debt-minpay"
                  className="block text-xs font-bold text-slate-600 mb-1"
                >
                  Cicilan Min/Bulan (Rp)
                </label>
                <FormattedNumberInput
                  id="nw-tx-new-debt-minpay"
                  placeholder="e.g. 400.000"
                  value={newDebtMinPayment}
                  onChange={(val) => setNewDebtMinPayment(val)}
                  className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="nw-tx-new-debt-purpose"
                  className="block text-xs font-bold text-slate-600 mb-1"
                >
                  Tujuan Hutang
                </label>
                <select
                  id="nw-tx-new-debt-purpose"
                  value={newDebtPurpose}
                  onChange={(e) =>
                    setNewDebtPurpose(e.target.value as 'productive' | 'consumptive')
                  }
                  className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700"
                >
                  <option value="consumptive">Konsumtif</option>
                  <option value="productive">Produktif</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="nw-tx-new-debt-category"
                  className="block text-xs font-bold text-slate-600 mb-1"
                >
                  Kategori Hutang
                </label>
                <select
                  id="nw-tx-new-debt-category"
                  value={newDebtCategory}
                  onChange={(e) => setNewDebtCategory(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700"
                >
                  {Array.from(new Set([...debtCategoryOptions, newDebtCategory].filter(Boolean))).map(
                    (cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    )
                  )}
                </select>
              </div>
            </div>
            <div>
              <label
                htmlFor="nw-tx-new-debt-disb-mode"
                className="block text-xs font-bold text-slate-600 mb-1"
              >
                Tujuan Pencairan
              </label>
              <select
                id="nw-tx-new-debt-disb-mode"
                value={newDebtDisbursementMode}
                onChange={(e) => {
                  const mode = e.target.value as 'cash' | 'direct_asset' | 'direct_expense';
                  setNewDebtDisbursementMode(mode);
                  setNewDebtDisbursementCoaCode(mode === 'direct_asset' ? '1610' : '5900');
                }}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700"
              >
                <option value="cash">Diterima ke kas / bank</option>
                <option value="direct_asset">Langsung untuk aset</option>
                <option value="direct_expense">Diteruskan untuk biaya</option>
              </select>
            </div>
            {newDebtDisbursementMode !== 'cash' && (
              <div>
                <label
                  htmlFor="nw-tx-new-debt-disb-coa"
                  className="block text-xs font-bold text-slate-600 mb-1"
                >
                  Pos Tujuan Pencairan
                </label>
                <select
                  id="nw-tx-new-debt-disb-coa"
                  value={newDebtDisbursementCoaCode}
                  onChange={(e) => setNewDebtDisbursementCoaCode(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700"
                >
                  {newDebtDisbursementMode === 'direct_asset' ? (
                    <>
                      <option value="1610">Aset Tetap (Kendaraan / Elektronik)</option>
                      <option value="1600">Aset Properti &amp; KPR</option>
                      <option value="1500">Portofolio Investasi</option>
                    </>
                  ) : (
                    <>
                      <option value="5900">Pengeluaran Operasional Lainnya</option>
                      <option value="5600">Kesehatan &amp; Medis</option>
                      <option value="5700">Pendidikan</option>
                      <option value="5830">Renovasi &amp; Properti</option>
                    </>
                  )}
                </select>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
