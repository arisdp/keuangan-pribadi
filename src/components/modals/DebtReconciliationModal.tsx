import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Landmark,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Debt, KprCoaMappingConfig, Transaction } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import { useEscapeClose } from '../../hooks/useEscapeClose';
import {
  calculateKprInstallmentBreakdown,
  DebtReconciliationPayload,
  isAnnualRestAnnuityDebt,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  resolveEffectiveKprCoaForEngine,
  toLocalYYYYMMDD,
} from '../../utils/accountingEngine';
import { formatCurrencyIDR } from '../../utils/formatters';

interface DebtReconciliationModalProps {
  debt: Debt | null;
  transactions: Transaction[];
  kprCoaMapping?: KprCoaMappingConfig;
  onClose: () => void;
  onSubmit: (payload: DebtReconciliationPayload) => void;
}

export const DebtReconciliationModal: React.FC<DebtReconciliationModalProps> = ({
  debt,
  transactions,
  kprCoaMapping,
  onClose,
  onSubmit,
}) => {
  useEscapeClose(Boolean(debt), onClose);

  const isKpr = useMemo(() => {
    if (!debt) return false;
    return (
      debt.category === 'KPR / Properti' ||
      Boolean(debt.kprScheme) ||
      /\bkpr\b/i.test(debt.name || '')
    );
  }, [debt]);

  const isAnnuityKpr = isKpr && (debt?.kprScheme || 'annuity') === 'annuity';

  const linkedPayments = useMemo(() => {
    if (!debt) return [];
    return transactions
      .filter((t) => t.linkedDebtId === debt.id && t.linkedDebtAction === 'pay')
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [debt, transactions]);

  const initialPlafonFromDebt = useMemo(() => {
    if (!debt) return 0;
    if (debt.propertyPrice && debt.downPayment !== undefined) {
      return Math.max(0, Math.round(debt.propertyPrice - debt.downPayment));
    }
    return 0;
  }, [debt]);

  const [targetBalance, setTargetBalance] = useState<string>('');
  const [kprAnnuityMethod, setKprAnnuityMethod] = useState<'annual' | 'monthly'>('annual');
  const [kprInitialPrincipal, setKprInitialPrincipal] = useState<string>('');
  const [shouldCorrectPayment, setShouldCorrectPayment] = useState<boolean>(false);
  const [selectedTxId, setSelectedTxId] = useState<string>('');
  const [interestPartInput, setInterestPartInput] = useState<string>('');
  const [postGlAdjustment, setPostGlAdjustment] = useState<boolean>(true);
  const [adjustmentDate, setAdjustmentDate] = useState<string>(() => toLocalYYYYMMDD());

  useEffect(() => {
    if (!debt) return;
    setTargetBalance(String(Math.max(0, Math.round(Number(debt.balance) || 0))));
    const detectedAnnual = isAnnualRestAnnuityDebt(debt);
    setKprAnnuityMethod(debt.kprAnnuityMethod || (detectedAnnual ? 'annual' : 'monthly'));
    setKprInitialPrincipal(initialPlafonFromDebt > 0 ? String(initialPlafonFromDebt) : '');
    setPostGlAdjustment(true);
    setAdjustmentDate(toLocalYYYYMMDD());

    if (linkedPayments.length > 0) {
      const latest = linkedPayments[0];
      setShouldCorrectPayment(true);
      setSelectedTxId(latest.id);
      setInterestPartInput(
        String(Math.max(0, Math.round(Number(latest.linkedKprBreakdown?.interestPart) || 0)))
      );
    } else {
      setShouldCorrectPayment(false);
      setSelectedTxId('');
      setInterestPartInput('0');
    }
  }, [debt, initialPlafonFromDebt, linkedPayments]);

  const selectedTx = useMemo(
    () => linkedPayments.find((t) => t.id === selectedTxId) || null,
    [linkedPayments, selectedTxId]
  );

  const handleSelectTx = (txId: string) => {
    setSelectedTxId(txId);
    const found = linkedPayments.find((t) => t.id === txId);
    if (found) {
      setInterestPartInput(
        String(Math.max(0, Math.round(Number(found.linkedKprBreakdown?.interestPart) || 0)))
      );
    }
  };

  if (!debt) return null;

  const parsedTargetBalance = Math.max(0, Math.round(Number(targetBalance) || 0));
  const balanceDelta = parsedTargetBalance - Math.round(Number(debt.balance) || 0);
  const parsedPlafon = Math.max(0, Math.round(Number(kprInitialPrincipal) || 0));

  const selectedTxAmount = selectedTx ? normalizeAbsAmount(selectedTx.amount) : 0;
  const clampedInterestPart = selectedTx
    ? Math.min(selectedTxAmount, Math.max(0, Math.round(Number(interestPartInput) || 0)))
    : 0;
  const computedPrincipalPart = selectedTx
    ? Math.max(0, selectedTxAmount - clampedInterestPart)
    : 0;

  const prevSelectedPrincipal =
    shouldCorrectPayment && selectedTx
      ? selectedTx.linkedKprBreakdown
        ? normalizeDebtPaymentBreakdown(selectedTxAmount, selectedTx.linkedKprBreakdown).principalPart
        : selectedTxAmount
      : 0;
  const principalChangeFromPaymentPatch =
    shouldCorrectPayment && selectedTx ? computedPrincipalPart - prevSelectedPrincipal : 0;
  const glResidualDelta = Math.round(balanceDelta + principalChangeFromPaymentPatch);
  const effectiveCoa = resolveEffectiveKprCoaForEngine(kprCoaMapping, debt.kprCoaSnapshot);
  const liabilityCoaCode = isKpr ? effectiveCoa.principalLiabilityCode : '2300';

  const handleRecalculateSplitFromScheme = () => {
    if (!selectedTx) return;
    const prevPrincipal = Math.max(
      0,
      Math.round(Number(selectedTx.linkedKprBreakdown?.principalPart) || 0)
    );
    const estimatedPrePaymentBalance = parsedTargetBalance + prevPrincipal;
    const previewDebt: Debt = {
      ...debt,
      balance: estimatedPrePaymentBalance,
      kprScheme: isKpr ? debt.kprScheme || 'annuity' : debt.kprScheme,
      kprAnnuityMethod: isAnnuityKpr ? kprAnnuityMethod : debt.kprAnnuityMethod,
    };
    if (isKpr && parsedPlafon > 0) {
      if (debt.propertyPrice && debt.propertyPrice >= parsedPlafon) {
        previewDebt.downPayment = Math.max(0, Math.round(debt.propertyPrice - parsedPlafon));
      } else {
        previewDebt.propertyPrice = parsedPlafon + Math.max(0, Math.round(Number(debt.downPayment) || 0));
        previewDebt.downPayment = Math.max(0, Math.round(Number(debt.downPayment) || 0));
      }
    }

    const split = calculateKprInstallmentBreakdown({
      debt: previewDebt,
      paymentAmount: selectedTxAmount,
      paymentDate: selectedTx.date,
      baseCoaMapping: kprCoaMapping,
    });
    setInterestPartInput(String(split.interestPart));
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      debtId: debt.id,
      targetBalance: parsedTargetBalance,
      kprAnnuityMethod: isAnnuityKpr ? kprAnnuityMethod : undefined,
      kprInitialPrincipal: isKpr && parsedPlafon > 0 ? parsedPlafon : undefined,
      paymentCorrection:
        shouldCorrectPayment && selectedTx
          ? {
              transactionId: selectedTx.id,
              interestPart: clampedInterestPart,
            }
          : null,
      postGlAdjustment,
      adjustmentDate,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="debt-reconcile-title"
    >
      <div
        role="presentation"
        className="fixed inset-0 bg-slate-900/60 transition-opacity"
        onClick={onClose}
      />
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-xl w-full max-h-[90vh] overflow-y-auto relative z-10 animate-slide-in">
        <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-5 py-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-blue-50 text-blue-700 shrink-0">
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <h3
                id="debt-reconcile-title"
                className="text-sm font-bold text-slate-900"
              >
                Koreksi Saldo & Rekonsiliasi Bank
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {debt.name} · Saldo tercatat:{' '}
                <strong className="font-mono tabular-nums text-slate-800">
                  {formatCurrencyIDR(debt.balance)}
                </strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal koreksi saldo"
            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="p-5 space-y-5">
          {/* Zero-drift safety reassurance */}
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 flex items-start gap-2.5">
            <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
            <p className="text-xs text-emerald-900 leading-relaxed">
              <strong>Aman tanpa hapus data:</strong> Saldo rekening kas/bank Anda{' '}
              <strong>tidak akan berubah</strong> karena total nominal transfer cicilan tetap sama.
              Perubahan langsung tersimpan dan memperbarui saldo utang Anda.
            </p>
          </div>

          {/* Section 1: Principal Balance & KPR Scheme */}
          <div className="space-y-4">
            <div>
              <label
                htmlFor="reconcile-target-balance"
                className="block text-xs font-semibold text-slate-800 mb-1.5"
              >
                Sisa Pokok Murni Sesuai Aplikasi Bank (Rp)
              </label>
              <FormattedNumberInput
                id="reconcile-target-balance"
                value={targetBalance}
                onChange={setTargetBalance}
                placeholder="Contoh: 158764133"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">
                  Masukkan saldo pokok murni akhir setelah potongan pokok &amp; bunga.
                </span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    balanceDelta === 0
                      ? 'text-slate-500'
                      : balanceDelta < 0
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                  }`}
                >
                  {balanceDelta === 0
                    ? 'Tidak ada selisih'
                    : `Selisih: ${balanceDelta > 0 ? '+' : ''}${formatCurrencyIDR(balanceDelta)}`}
                </span>
              </div>
            </div>

            {isAnnuityKpr && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <Landmark className="h-4 w-4 text-blue-700 shrink-0" />
                  <span>Metode Perhitungan Anuitas KPR (Untuk Cicilan Berikutnya)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setKprAnnuityMethod('annual')}
                    className={`text-left p-2.5 rounded-lg border text-xs transition cursor-pointer ${
                      kprAnnuityMethod === 'annual'
                        ? 'bg-blue-50 border-blue-500 text-blue-900 ring-1 ring-blue-500/30'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="font-bold">Anuitas Tahunan (BTN FLPP)</div>
                    <div className="text-slate-600 mt-0.5">
                      Bunga tetap 12 bln dari saldo awal tahun (pembulatan ke bawah).
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setKprAnnuityMethod('monthly')}
                    className={`text-left p-2.5 rounded-lg border text-xs transition cursor-pointer ${
                      kprAnnuityMethod === 'monthly'
                        ? 'bg-blue-50 border-blue-500 text-blue-900 ring-1 ring-blue-500/30'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="font-bold">Anuitas Bulanan (Umum)</div>
                    <div className="text-slate-600 mt-0.5">
                      Bunga dihitung ulang setiap bulan dari sisa pokok berjalan.
                    </div>
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="reconcile-kpr-plafon"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Plafon Pinjaman Awal KPR (Rp, Opsional)
                  </label>
                  <FormattedNumberInput
                    id="reconcile-kpr-plafon"
                    value={kprInitialPrincipal}
                    onChange={setKprInitialPrincipal}
                    placeholder="Contoh: 160000000"
                    className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                  />
                  <p className="text-xs text-slate-500 mt-1">
                    Dipakai sebagai acuan saldo awal Tahun ke-1 agar bunga bulanan Anuitas Tahunan tepat (mis. Rp 160.000.000 → Rp 666.666/bln).
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Payment Breakdown Correction */}
          <div className="rounded-lg border border-slate-200 p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={shouldCorrectPayment && linkedPayments.length > 0}
                  disabled={linkedPayments.length === 0}
                  onChange={(e) => setShouldCorrectPayment(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <div>
                  <span className="text-xs font-bold text-slate-800 block">
                    Koreksi Porsi Bunga vs Pokok pada Transaksi Cicilan
                  </span>
                  <span className="text-xs text-slate-500 block mt-0.5">
                    {linkedPayments.length > 0
                      ? 'Perbaiki pecahan Pokok & Bunga pada riwayat bayar yang sudah tercatat tanpa mengubah total transfer bank.'
                      : 'Belum ada transaksi pembayaran terhubung untuk utang ini.'}
                  </span>
                </div>
              </label>
            </div>

            {shouldCorrectPayment && linkedPayments.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div>
                  <label
                    htmlFor="reconcile-tx-select"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Pilih Transaksi Pembayaran
                  </label>
                  <select
                    id="reconcile-tx-select"
                    value={selectedTxId}
                    onChange={(e) => handleSelectTx(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-mono"
                  >
                    {linkedPayments.map((tx) => (
                      <option key={tx.id} value={tx.id}>
                        {tx.date} · {formatCurrencyIDR(tx.amount)}
                        {tx.linkedKprBreakdown
                          ? ` (Bunga ${formatCurrencyIDR(tx.linkedKprBreakdown.interestPart ?? 0)} / Pokok ${formatCurrencyIDR(tx.linkedKprBreakdown.principalPart ?? 0)})`
                          : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedTx && (
                  <>
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <label
                          htmlFor="reconcile-interest-part"
                          className="text-xs font-semibold text-slate-700"
                        >
                          Porsi Bunga Aktual Bank (Rp)
                        </label>
                        {isKpr && (
                          <button
                            type="button"
                            onClick={handleRecalculateSplitFromScheme}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition cursor-pointer"
                          >
                            <Calculator className="h-3.5 w-3.5" />
                            <span>Hitung Ulang Rumus</span>
                          </button>
                        )}
                      </div>
                      <FormattedNumberInput
                        id="reconcile-interest-part"
                        value={interestPartInput}
                        onChange={setInterestPartInput}
                        placeholder="Contoh: 666666"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs">
                      <div>
                        <span className="text-slate-500 block">Total Bayar (Tetap)</span>
                        <strong className="font-mono tabular-nums text-slate-900 mt-0.5 block">
                          {formatCurrencyIDR(selectedTxAmount)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Porsi Bunga (5810)</span>
                        <strong className="font-mono tabular-nums text-amber-700 mt-0.5 block">
                          {formatCurrencyIDR(clampedInterestPart)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Porsi Pokok (2300)</span>
                        <strong className="font-mono tabular-nums text-emerald-700 mt-0.5 block">
                          {formatCurrencyIDR(computedPrincipalPart)}
                        </strong>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Section 3: Non-Cash GL Adjustment Preview & Control */}
          {Math.abs(glResidualDelta) >= 1 && (
            <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4 space-y-3">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={postGlAdjustment}
                  onChange={(e) => setPostGlAdjustment(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <div>
                  <span className="text-xs font-bold text-slate-900 block">
                    Catat Jurnal Penyesuaian Non-Kas GL untuk Selisih Historis
                  </span>
                  <span className="text-xs text-slate-600 block mt-0.5">
                    Menjaga Neraca Buku Besar ({liabilityCoaCode}) 100% sinkron dengan saldo utang baru tanpa mengubah saldo rekening bank.
                  </span>
                </div>
              </label>

              {postGlAdjustment && (
                <div className="space-y-2.5 pt-2 border-t border-blue-200/70">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="reconcile-adj-date"
                      className="text-xs font-semibold text-slate-700"
                    >
                      Tanggal Jurnal Penyesuaian
                    </label>
                    <input
                      id="reconcile-adj-date"
                      type="date"
                      value={adjustmentDate}
                      onChange={(e) => setAdjustmentDate(e.target.value)}
                      className="px-2.5 py-1 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                  </div>
                  <div className="rounded-lg bg-white border border-blue-200/80 p-2.5 text-xs space-y-1">
                    <div className="font-semibold text-slate-700">
                      Pratinjau Entri Jurnal Non-Kas:
                    </div>
                    <div className="flex items-center justify-between font-mono tabular-nums">
                      <span className="text-slate-600">
                        Debit {glResidualDelta < 0 ? `${liabilityCoaCode} (Utang)` : '3100 (Ekuitas Awal)'}
                      </span>
                      <strong className="text-slate-900">
                        {formatCurrencyIDR(Math.abs(glResidualDelta))}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between font-mono tabular-nums">
                      <span className="text-slate-600">
                        Kredit {glResidualDelta < 0 ? '3100 (Ekuitas Awal)' : `${liabilityCoaCode} (Utang)`}
                      </span>
                      <strong className="text-slate-900">
                        {formatCurrencyIDR(Math.abs(glResidualDelta))}
                      </strong>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer shadow-sm"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Simpan Koreksi ke Database</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
