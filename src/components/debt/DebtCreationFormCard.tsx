import React, { useMemo, useState } from 'react';
import { Account, Debt } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import {
  AdminFeeMode,
  LoanCalculationMethod,
  LoanProviderPreset,
  LoanProviderPresetId,
  calculateLoanFromProviderRule,
  getDefaultLoanCalculationMethod,
  getLoanProviderPreset,
} from '../../utils/loanProviderPresets';
import {
  applyAccountBalanceChange,
  getTransactionAccountDelta,
  normalizeAbsAmount,
  toLocalYYYYMMDD,
} from '../../utils/accountingEngine';
import { Landmark, Plus, Wallet } from 'lucide-react';

export interface DebtCreationBankLink {
  accountId: string;
  disbursementMode?: 'cash' | 'direct_asset' | 'direct_expense';
  disbursementCoaCode?: string;
  transactionType?: 'income' | 'expense';
  disbursementCashAmount?: number;
}

export interface DebtCreationFormCardProps {
  effectiveLoanPresets: LoanProviderPreset[];
  effectiveDebtCategories: string[];
  liquidAccounts: Account[];
  totalDebtBalance: number;
  formatterIDR: Intl.NumberFormat;
  onSaveNewDebt: (debtPayload: Omit<Debt, 'id'>, bankLink?: DebtCreationBankLink) => void;
  onAlert: (title: string, message: string) => void;
  onNavigateToPayDebt?: (debtId?: string) => void;
}

const DIRECT_DISBURSEMENT_OPTIONS = [
  { code: '1600', name: 'Aset Properti & KPR', category: 'Asset' as const },
  { code: '1610', name: 'Aset Tetap (Kendaraan / Elektronik)', category: 'Asset' as const },
  { code: '1500', name: 'Portofolio Investasi', category: 'Asset' as const },
  { code: '5900', name: 'Pengeluaran Operasional Lainnya', category: 'Expense' as const },
  { code: '5600', name: 'Kesehatan & Medis', category: 'Expense' as const },
  { code: '5700', name: 'Pendidikan', category: 'Expense' as const },
  { code: '5830', name: 'Renovasi & Properti', category: 'Expense' as const },
];

export const DebtCreationFormCard: React.FC<DebtCreationFormCardProps> = ({
  effectiveLoanPresets,
  effectiveDebtCategories,
  liquidAccounts,
  totalDebtBalance,
  formatterIDR,
  onSaveNewDebt,
  onAlert,
  onNavigateToPayDebt,
}) => {
  const initialLoanPreset = getLoanProviderPreset('spinjam', effectiveLoanPresets);
  const initialLoanRule = initialLoanPreset.getRuleForTenor(initialLoanPreset.defaultTenor);

  const [loanProviderId, setLoanProviderId] = useState<LoanProviderPresetId>('spinjam');
  const [loanPrincipalInput, setLoanPrincipalInput] = useState('');
  const [loanTenorMonths, setLoanTenorMonths] = useState<number>(initialLoanPreset.defaultTenor);
  const [loanMonthlyRateInput, setLoanMonthlyRateInput] = useState<string>(
    String(initialLoanRule.monthlyFlatRatePct)
  );
  const [loanAdminFeePctInput, setLoanAdminFeePctInput] = useState<string>(
    String(initialLoanRule.adminFeePct)
  );
  const [loanAdminFeeMode, setLoanAdminFeeMode] = useState<AdminFeeMode>(
    initialLoanRule.adminFeeMode
  );
  const [loanCalculationMethod, setLoanCalculationMethod] = useState<LoanCalculationMethod>(
    getDefaultLoanCalculationMethod('spinjam')
  );
  const [loanCustomInstallmentInput, setLoanCustomInstallmentInput] = useState<string>('');

  const [name, setName] = useState(initialLoanPreset.defaultName);
  const [balance, setBalance] = useState('');
  const [interestRate, setInterestRate] = useState('');
  const [minPayment, setMinPayment] = useState('');
  const [purpose, setPurpose] = useState<'productive' | 'consumptive'>(
    initialLoanPreset.defaultPurpose
  );
  const [category, setCategory] = useState(initialLoanPreset.defaultCategory);
  const [dueDayInput, setDueDayInput] = useState('');
  const [linkBankEnabled, setLinkBankEnabled] = useState<boolean>(false);
  const [addDisburseAccountId, setAddDisburseAccountId] = useState('');
  const [debtDisbursementMode, setDebtDisbursementMode] = useState<
    'cash' | 'direct_asset' | 'direct_expense'
  >('cash');
  const [debtDisbursementCoaCode, setDebtDisbursementCoaCode] = useState<string>('1610');

  const activeLoanPreset = useMemo(
    () => getLoanProviderPreset(loanProviderId, effectiveLoanPresets),
    [loanProviderId, effectiveLoanPresets]
  );

  const isPresetLoanMode = loanProviderId !== 'custom';

  const loanRuleCalculation = useMemo(() => {
    const parsedPrincipal = normalizeAbsAmount(parseFloat(loanPrincipalInput));
    const parsedMonthlyRate = Math.max(0, parseFloat(loanMonthlyRateInput) || 0);
    const parsedAdminPct = Math.max(0, parseFloat(loanAdminFeePctInput) || 0);
    const parsedOverrideInstallment = normalizeAbsAmount(parseFloat(loanCustomInstallmentInput));
    return calculateLoanFromProviderRule({
      providerId: loanProviderId,
      principal: parsedPrincipal,
      tenorMonths: loanTenorMonths,
      monthlyFlatRatePct: parsedMonthlyRate,
      adminFeePct: parsedAdminPct,
      adminFeeMode: loanAdminFeeMode,
      calculationMethod: loanCalculationMethod,
      overrideMonthlyInstallment:
        parsedOverrideInstallment > 0 ? parsedOverrideInstallment : undefined,
      customPresets: effectiveLoanPresets,
    });
  }, [
    loanProviderId,
    loanPrincipalInput,
    loanTenorMonths,
    loanMonthlyRateInput,
    loanAdminFeePctInput,
    loanAdminFeeMode,
    loanCalculationMethod,
    loanCustomInstallmentInput,
    effectiveLoanPresets,
  ]);

  const handleSelectLoanProvider = (nextId: LoanProviderPresetId) => {
    const prevPreset = getLoanProviderPreset(loanProviderId, effectiveLoanPresets);
    const nextPreset = getLoanProviderPreset(nextId, effectiveLoanPresets);
    const nextRule = nextPreset.getRuleForTenor(nextPreset.defaultTenor);

    setLoanProviderId(nextId);
    setCategory(nextPreset.defaultCategory);
    setPurpose(nextPreset.defaultPurpose);
    setLoanTenorMonths(nextPreset.defaultTenor);
    setLoanMonthlyRateInput(String(nextRule.monthlyFlatRatePct));
    setLoanAdminFeePctInput(String(nextRule.adminFeePct));
    setLoanAdminFeeMode(nextRule.adminFeeMode);
    setLoanCalculationMethod(getDefaultLoanCalculationMethod(nextId));
    setLoanCustomInstallmentInput('');

    const trimmedName = name.trim();
    const isAutoPresetName =
      !trimmedName ||
      trimmedName === prevPreset.defaultName ||
      effectiveLoanPresets.some((p) => p.defaultName && p.defaultName === trimmedName);

    if (isAutoPresetName) {
      setName(nextId === 'custom' ? '' : nextPreset.defaultName);
    }
  };

  const handleSelectLoanTenor = (nextTenor: number) => {
    setLoanTenorMonths(nextTenor);
    const rule = activeLoanPreset.getRuleForTenor(nextTenor);
    setLoanMonthlyRateInput(String(rule.monthlyFlatRatePct));
    setLoanAdminFeePctInput(String(rule.adminFeePct));
    setLoanAdminFeeMode(rule.adminFeeMode);
    setLoanCustomInstallmentInput('');
  };

  const resetForm = () => {
    const resetPreset = getLoanProviderPreset(loanProviderId, effectiveLoanPresets);
    const resetRule = resetPreset.getRuleForTenor(resetPreset.defaultTenor);
    setName(loanProviderId === 'custom' ? '' : resetPreset.defaultName);
    setLoanPrincipalInput('');
    setLoanTenorMonths(resetPreset.defaultTenor);
    setLoanMonthlyRateInput(String(resetRule.monthlyFlatRatePct));
    setLoanAdminFeePctInput(String(resetRule.adminFeePct));
    setLoanAdminFeeMode(resetRule.adminFeeMode);
    setLoanCalculationMethod(getDefaultLoanCalculationMethod(loanProviderId));
    setLoanCustomInstallmentInput('');
    setBalance('');
    setInterestRate('');
    setMinPayment('');
    setDueDayInput('');
    setLinkBankEnabled(false);
    setAddDisburseAccountId('');
    setDebtDisbursementMode('cash');
  };

  const handleAddDebtSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const d = parseInt(dueDayInput, 10) || undefined;
    const todayDateStr = toLocalYYYYMMDD();

    let debtPayload: Omit<Debt, 'id'>;
    let cashDisbursementAmount: number | undefined;

    if (isPresetLoanMode) {
      const parsedPrincipal = normalizeAbsAmount(parseFloat(loanPrincipalInput));
      const parsedRate = parseFloat(loanMonthlyRateInput);
      const parsedAdmin = parseFloat(loanAdminFeePctInput);

      if (
        !name.trim() ||
        parsedPrincipal <= 0 ||
        isNaN(parsedRate) ||
        parsedRate < 0 ||
        isNaN(parsedAdmin) ||
        parsedAdmin < 0 ||
        loanRuleCalculation.totalObligation <= 0
      ) {
        onAlert(
          'Formulir Tidak Valid',
          'Mohon isi nama pinjaman, nominal pinjaman pokok (> 0), tenor cicilan, serta persentase bunga & biaya admin (>= 0) dengan benar.'
        );
        return;
      }

      debtPayload = {
        name: name.trim(),
        balance: loanRuleCalculation.principal,
        interestRate: loanRuleCalculation.effectiveApr,
        minPayment: loanRuleCalculation.monthlyInstallment,
        purpose,
        category,
        dueDay: d && d >= 1 && d <= 31 ? d : undefined,
        startDate: todayDateStr,
        tenorMonths: loanRuleCalculation.tenorMonths,
        loanProviderId,
        loanPrincipal: loanRuleCalculation.principal,
        monthlyFlatRatePct: loanRuleCalculation.monthlyFlatRatePct,
        adminFeePct: loanRuleCalculation.adminFeePct,
        adminFeeAmount: loanRuleCalculation.adminFeeAmount,
        netDisbursedAmount: loanRuleCalculation.netDisbursedAmount,
      };
      cashDisbursementAmount = loanRuleCalculation.netDisbursedAmount;
    } else {
      const b = parseFloat(balance);
      const i = parseFloat(interestRate);
      const m = parseFloat(minPayment);

      if (!name.trim() || isNaN(b) || b <= 0 || isNaN(i) || i < 0 || isNaN(m) || m <= 0) {
        onAlert(
          'Formulir Tidak Valid',
          'Mohon isi nama, saldo pokok (> 0), bunga APR (>= 0), dan cicilan minimum (> 0) dengan benar.'
        );
        return;
      }

      debtPayload = {
        name: name.trim(),
        balance: b,
        interestRate: i,
        minPayment: m,
        purpose,
        category,
        dueDay: d && d >= 1 && d <= 31 ? d : undefined,
        startDate: todayDateStr,
        loanProviderId: 'custom',
      };
    }

    if (linkBankEnabled) {
      if (!addDisburseAccountId) {
        onAlert(
          'Pilih Akun Bank',
          'Silakan pilih akun bank/kas yang akan dihubungkan dengan utang baru ini.'
        );
        return;
      }
      const targetAcc = liquidAccounts.find((a) => a.id === addDisburseAccountId);
      if (!targetAcc) {
        onAlert('Akun Tidak Ditemukan', 'Akun bank/kas yang dipilih tidak tersedia.');
        return;
      }
      const selectedDisbOption = DIRECT_DISBURSEMENT_OPTIONS.find(
        (c) => c.code === debtDisbursementCoaCode
      );
      const effectiveMode: 'cash' | 'direct_asset' | 'direct_expense' =
        debtDisbursementMode === 'cash'
          ? 'cash'
          : selectedDisbOption?.category === 'Expense'
          ? 'direct_expense'
          : 'direct_asset';
      onSaveNewDebt(debtPayload, {
        accountId: targetAcc.id,
        disbursementMode: effectiveMode,
        disbursementCoaCode: effectiveMode !== 'cash' ? debtDisbursementCoaCode : undefined,
        transactionType: effectiveMode === 'cash' ? 'income' : 'expense',
        disbursementCashAmount: effectiveMode === 'cash' ? cashDisbursementAmount : undefined,
      });
      resetForm();
      return;
    }

    onSaveNewDebt(debtPayload);
    resetForm();
  };

  return (
    <div className="space-y-6 lg:col-span-1">
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 bg-blue-600 text-white flex items-center gap-2 border-b border-blue-700/40">
          <Plus className="h-4 w-4 shrink-0" />
          <span className="text-xs font-extrabold uppercase">Tambah Hutang Baru</span>
        </div>

        <form onSubmit={handleAddDebtSubmit} className="p-5 space-y-4">
          <div>
            <h3 className="font-bold text-slate-800 text-sm">Tambah Catatan Utang Baru</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Pilih penyedia pinjaman untuk hitung bunga &amp; cicilan tenor otomatis, atau pilih
              Custom untuk input manual.
            </p>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-bold text-slate-600 block">
              Penyedia Pinjaman (Aturan Otomatis)
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {effectiveLoanPresets.map((preset) => {
                const isSelected = loanProviderId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectLoanProvider(preset.id)}
                    className={`px-2 py-2 rounded-lg text-xs font-semibold border transition-colors text-center truncate cursor-pointer ${
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset.shortLabel}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-slate-500 leading-snug">{activeLoanPreset.ruleSummary}</p>
          </div>

          <div className="space-y-1">
            <label htmlFor="nw-debt-create-name" className="text-xs font-bold text-slate-600 block">
              Nama Hutang / Kreditur
            </label>
            <input
              id="nw-debt-create-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                isPresetLoanMode
                  ? `Contoh: ${activeLoanPreset.defaultName}`
                  : 'Contoh: KTA Bank Mandiri / Cicilan Mobil'
              }
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="nw-debt-create-category"
                className="text-xs font-bold text-slate-600 block"
              >
                Kategori
              </label>
              <select
                id="nw-debt-create-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800 cursor-pointer"
              >
                {Array.from(new Set([...effectiveDebtCategories, category].filter(Boolean))).map(
                  (cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="nw-debt-create-purpose"
                className="text-xs font-bold text-slate-600 block"
              >
                Sifat Utang
              </label>
              <select
                id="nw-debt-create-purpose"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as 'productive' | 'consumptive')}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <option value="consumptive">Konsumtif</option>
                <option value="productive">Produktif</option>
              </select>
            </div>
          </div>

          {isPresetLoanMode ? (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <label
                  htmlFor="nw-debt-create-principal"
                  className="text-xs font-bold text-slate-600 block"
                >
                  Nominal Pinjaman Pokok (Rp)
                </label>
                <FormattedNumberInput
                  id="nw-debt-create-principal"
                  value={loanPrincipalInput}
                  onChange={(val) => setLoanPrincipalInput(String(val))}
                  placeholder="Contoh: 3.000.000"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-bold text-slate-600 block">
                  Pilihan Tenor Cicilan ({activeLoanPreset.shortLabel})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {activeLoanPreset.tenors.map((tenor) => {
                    const isActiveTenor = loanTenorMonths === tenor;
                    return (
                      <button
                        key={tenor}
                        type="button"
                        onClick={() => handleSelectLoanTenor(tenor)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isActiveTenor
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {tenor}x
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label
                    htmlFor="nw-debt-create-monthly-rate"
                    className="text-xs font-bold text-slate-600 block"
                  >
                    Bunga / Bln (%)
                  </label>
                  <input
                    id="nw-debt-create-monthly-rate"
                    type="number"
                    step="0.05"
                    min="0"
                    value={loanMonthlyRateInput}
                    onChange={(e) => setLoanMonthlyRateInput(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="nw-debt-create-admin-fee"
                    className="text-xs font-bold text-slate-600 block"
                  >
                    Biaya Admin (%)
                  </label>
                  <input
                    id="nw-debt-create-admin-fee"
                    type="number"
                    step="0.1"
                    min="0"
                    value={loanAdminFeePctInput}
                    onChange={(e) => setLoanAdminFeePctInput(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="nw-debt-create-due-day-preset"
                    className="text-xs font-bold text-slate-600 block"
                  >
                    Tgl Tempo
                  </label>
                  <input
                    id="nw-debt-create-due-day-preset"
                    type="number"
                    min="1"
                    max="31"
                    value={dueDayInput}
                    onChange={(e) => setDueDayInput(e.target.value)}
                    placeholder="1 - 31"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="space-y-2.5 pt-0.5">
                <div className="space-y-1">
                  <span className="text-xs font-bold text-slate-600 block">
                    Metode Hitung Cicilan
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLoanCalculationMethod('effective_annuity_2dec')}
                      className={`px-2.5 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        loanCalculationMethod === 'effective_annuity_2dec'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Anuitas 2 Desimal
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoanCalculationMethod('flat')}
                      className={`px-2.5 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        loanCalculationMethod === 'flat'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Flat Murni
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 leading-snug">
                    {loanCalculationMethod === 'effective_annuity_2dec'
                      ? 'Standar SPinjam: bunga setara flat dikonversi ke efektif bulanan (2 desimal) lalu dihitung anuitas.'
                      : 'Bunga flat murni dihitung tetap dari pokok pinjaman setiap bulan.'}
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="nw-debt-create-custom-installment"
                      className="text-xs font-bold text-slate-600"
                    >
                      Cicilan Aktual / Bln (Rp){' '}
                      <span className="font-normal text-slate-500">(opsional)</span>
                    </label>
                    {loanCustomInstallmentInput && (
                      <button
                        type="button"
                        onClick={() => setLoanCustomInstallmentInput('')}
                        className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        Reset otomatis
                      </button>
                    )}
                  </div>
                  <FormattedNumberInput
                    id="nw-debt-create-custom-installment"
                    value={loanCustomInstallmentInput}
                    onChange={(val) =>
                      setLoanCustomInstallmentInput(Number(val) > 0 ? String(val) : '')
                    }
                    placeholder="Kosongkan untuk hitung otomatis, atau isi nominal tagihan real"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <span className="font-bold text-slate-800">
                    Estimasi {activeLoanPreset.shortLabel} ({loanRuleCalculation.tenorMonths}x)
                  </span>
                  <span className="font-mono tabular-nums text-xs font-semibold text-amber-700">
                    ~{loanRuleCalculation.effectiveApr.toFixed(1)}% APR efektif
                  </span>
                </div>

                {loanRuleCalculation.principal <= 0 ? (
                  <p className="text-xs text-slate-500">
                    Masukkan nominal pinjaman pokok di atas untuk melihat rincian bunga tenor, dana
                    cair bersih, cicilan/bulan, dan total cicilan otomatis.
                  </p>
                ) : (
                  <div className="space-y-1.5 text-xs font-mono tabular-nums">
                    <div className="flex justify-between gap-2">
                      <span className="font-sans text-slate-500">Pokok Dicatat di Neraca</span>
                      <span className="font-semibold text-slate-800">
                        {formatterIDR.format(loanRuleCalculation.principal)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="font-sans text-slate-500">
                        Biaya Admin ({loanRuleCalculation.adminFeePct}% ·{' '}
                        {loanRuleCalculation.adminFeeMode === 'deduct_disbursement'
                          ? 'potong cair'
                          : 'ke tagihan'}
                        )
                      </span>
                      <span className="font-semibold text-slate-700">
                        {formatterIDR.format(loanRuleCalculation.adminFeeAmount)}
                      </span>
                    </div>
                    {loanRuleCalculation.adminFeeMode === 'deduct_disbursement' && (
                      <div className="flex justify-between gap-2">
                        <span className="font-sans text-slate-500">Dana Cair Bersih</span>
                        <span className="font-bold text-emerald-700">
                          {formatterIDR.format(loanRuleCalculation.netDisbursedAmount)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <span className="font-sans text-slate-500">
                        {loanRuleCalculation.isInstallmentOverridden
                          ? 'Total Bunga (Sesuai Cicilan Aktual)'
                          : loanRuleCalculation.calculationMethod === 'effective_annuity_2dec'
                          ? `Total Bunga (Efektif ${loanRuleCalculation.effectiveMonthlyRatePct.toFixed(2)}%/bln)`
                          : `Total Bunga (${loanRuleCalculation.monthlyFlatRatePct}% × ${loanRuleCalculation.tenorMonths} bln)`}
                      </span>
                      <span className="font-semibold text-rose-700">
                        +{formatterIDR.format(loanRuleCalculation.totalInterest)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 pt-1.5 border-t border-slate-200">
                      <span className="font-sans font-semibold text-slate-700">
                        {loanRuleCalculation.isInstallmentOverridden
                          ? 'Cicilan per Bulan (Aktual)'
                          : 'Cicilan per Bulan'}
                      </span>
                      <span className="font-bold text-slate-900">
                        {formatterIDR.format(loanRuleCalculation.monthlyInstallment)}/bln
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 pt-1">
                      <span className="font-sans font-bold text-slate-900">
                        Total Cicilan s.d. Lunas
                      </span>
                      <span className="font-extrabold text-blue-700 text-xs">
                        {formatterIDR.format(loanRuleCalculation.totalObligation)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <label
                  htmlFor="nw-debt-create-balance"
                  className="text-xs font-bold text-slate-600 block"
                >
                  Sisa Pokok Hutang (Rp)
                </label>
                <FormattedNumberInput
                  id="nw-debt-create-balance"
                  value={balance}
                  onChange={(val) => setBalance(String(val))}
                  placeholder="Contoh: 15.000.000"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="nw-debt-create-apr"
                    className="text-xs font-bold text-slate-600 block"
                  >
                    Bunga (% APR/Thn)
                  </label>
                  <input
                    id="nw-debt-create-apr"
                    type="number"
                    step="0.1"
                    min="0"
                    value={interestRate}
                    onChange={(e) => setInterestRate(e.target.value)}
                    placeholder="Contoh: 12"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="nw-debt-create-due-day-custom"
                    className="text-xs font-bold text-slate-600 block"
                  >
                    Tgl Jatuh Tempo
                  </label>
                  <input
                    id="nw-debt-create-due-day-custom"
                    type="number"
                    min="1"
                    max="31"
                    value={dueDayInput}
                    onChange={(e) => setDueDayInput(e.target.value)}
                    placeholder="1 - 31"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="nw-debt-create-minpay"
                  className="text-xs font-bold text-slate-600 block"
                >
                  Cicilan Minimum / Bulan (Rp)
                </label>
                <FormattedNumberInput
                  id="nw-debt-create-minpay"
                  value={minPayment}
                  onChange={(val) => setMinPayment(String(val))}
                  placeholder="Contoh: 750.000"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <Landmark className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <span className="text-xs font-extrabold text-slate-800 block leading-tight">
                    Hubungkan ke Akun Bank
                  </span>
                  <span className="text-xs text-slate-500 block mt-0.5 leading-snug">
                    Catat pencairan pinjaman &amp; sinkronkan saldo dompet saat disimpan.
                  </span>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={linkBankEnabled}
                onClick={() => {
                  const next = !linkBankEnabled;
                  setLinkBankEnabled(next);
                  if (next && !addDisburseAccountId && liquidAccounts.length > 0) {
                    const preferredBank =
                      liquidAccounts.find((a) => a.type === 'bank') || liquidAccounts[0];
                    setAddDisburseAccountId(preferredBank.id);
                  }
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                  linkBankEnabled ? 'bg-blue-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition duration-200 ${
                    linkBankEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {linkBankEnabled && (
              <div className="space-y-3 pt-2.5 border-t border-slate-200">
                <div className="space-y-1">
                  <label
                    htmlFor="nw-debt-create-bank-account"
                    className="text-xs font-bold text-slate-600 block"
                  >
                    Pilih Akun Bank / Kas Terhubung
                  </label>
                  <select
                    id="nw-debt-create-bank-account"
                    value={addDisburseAccountId}
                    onChange={(e) => setAddDisburseAccountId(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer"
                    required={linkBankEnabled}
                  >
                    <option value="">-- Pilih Akun Bank --</option>
                    {liquidAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.type === 'bank' ? '[Bank] ' : ''}
                        {acc.name} ({formatterIDR.format(acc.currentBalance)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-bold text-slate-600 block">
                    Skenario Pencairan Pinjaman
                  </span>

                  <button
                    type="button"
                    onClick={() => setDebtDisbursementMode('cash')}
                    className={`w-full py-2.5 px-3 rounded-xl text-left transition cursor-pointer border ${
                      debtDisbursementMode === 'cash'
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`text-xs font-extrabold block ${
                        debtDisbursementMode === 'cash' ? 'text-emerald-700' : 'text-slate-700'
                      }`}
                    >
                      1. Diterima ke Kas / Bank
                    </span>
                    <span className="text-xs text-slate-500 block mt-0.5">
                      Dana cair menambah saldo rekening dan mencatat kewajiban utang.
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDebtDisbursementMode('direct_asset')}
                    className={`w-full py-2.5 px-3 rounded-xl text-left transition cursor-pointer border ${
                      debtDisbursementMode === 'direct_asset'
                        ? 'bg-blue-50 border-blue-400 text-blue-800'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`text-xs font-extrabold block ${
                        debtDisbursementMode === 'direct_asset' ? 'text-blue-700' : 'text-slate-700'
                      }`}
                    >
                      2. Langsung untuk Aset / Biaya (Tidak ke Kas)
                    </span>
                    <span className="text-xs text-slate-500 block mt-0.5">
                      Dana diteruskan ke pembelian aset/biaya; saldo kas tidak berubah.
                    </span>
                  </button>

                  {debtDisbursementMode === 'direct_asset' && (
                    <div className="pl-3 space-y-1.5 border-l-2 border-blue-200">
                      <span className="text-xs font-bold text-blue-700 block">
                        Tujuan Alokasi Aset / Beban:
                      </span>
                      <div className="grid grid-cols-1 gap-1">
                        {DIRECT_DISBURSEMENT_OPTIONS.slice(0, 3).map((opt) => (
                          <button
                            key={opt.code}
                            type="button"
                            onClick={() => setDebtDisbursementCoaCode(opt.code)}
                            className={`w-full py-1.5 px-2.5 rounded-lg text-xs font-bold border transition cursor-pointer text-left ${
                              debtDisbursementCoaCode === opt.code
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {opt.name}
                          </button>
                        ))}
                      </div>
                      {DIRECT_DISBURSEMENT_OPTIONS.length > 3 && (
                        <select
                          value={debtDisbursementCoaCode}
                          onChange={(e) => setDebtDisbursementCoaCode(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          {DIRECT_DISBURSEMENT_OPTIONS.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              {opt.name} ({opt.category === 'Asset' ? 'Aset' : 'Beban'})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                </div>

                {(() => {
                  const selectedAcc = liquidAccounts.find((a) => a.id === addDisburseAccountId);
                  const parsedLiabilityBal = isPresetLoanMode
                    ? loanRuleCalculation.totalObligation
                    : normalizeAbsAmount(parseFloat(balance));
                  const parsedCashInflow = isPresetLoanMode
                    ? loanRuleCalculation.netDisbursedAmount
                    : parsedLiabilityBal;
                  if (!selectedAcc) return null;
                  const cashDelta =
                    debtDisbursementMode === 'cash'
                      ? getTransactionAccountDelta({ type: 'income', amount: parsedCashInflow })
                      : 0;
                  const projectedBankBal =
                    debtDisbursementMode === 'cash'
                      ? applyAccountBalanceChange(selectedAcc, cashDelta).currentBalance
                      : selectedAcc.currentBalance;
                  return (
                    <div
                      className={`border rounded-xl p-2.5 text-xs space-y-1 ${
                        debtDisbursementMode === 'cash'
                          ? 'bg-emerald-50 border-emerald-200'
                          : 'bg-blue-50 border-blue-200'
                      }`}
                    >
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-600 font-semibold">
                          Saldo {selectedAcc.name}:
                        </span>
                        <span className="font-mono tabular-nums font-bold text-slate-800">
                          {formatterIDR.format(selectedAcc.currentBalance)}{' '}
                          {debtDisbursementMode === 'cash' ? (
                            <>
                              &rarr;{' '}
                              <span className="text-emerald-700">
                                {formatterIDR.format(projectedBankBal)}
                              </span>
                            </>
                          ) : (
                            <span className="text-blue-700 italic">(tidak berubah)</span>
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-600 font-semibold">
                          Total Kewajiban Utang:
                        </span>
                        <span className="font-mono tabular-nums font-bold text-slate-800">
                          {formatterIDR.format(totalDebtBalance)} &rarr;{' '}
                          <span className="text-rose-700">
                            {formatterIDR.format(totalDebtBalance + parsedLiabilityBal)}
                          </span>
                        </span>
                      </div>
                      <div
                        className={`text-xs font-semibold mt-1 ${
                          debtDisbursementMode === 'cash' ? 'text-emerald-700' : 'text-blue-700'
                        }`}
                      >
                        {debtDisbursementMode === 'cash'
                          ? `Pencatatan: Kas ${selectedAcc.name} +${formatterIDR.format(parsedCashInflow)} / Utang +${formatterIDR.format(parsedLiabilityBal)}`
                          : `Pencatatan: Alokasi ${DIRECT_DISBURSEMENT_OPTIONS.find((o) => o.code === debtDisbursementCoaCode)?.name || 'Aset / Beban'} / Utang +${formatterIDR.format(parsedLiabilityBal)}`}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          <button
            type="submit"
            className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Simpan &amp; Sinkronkan Hutang
          </button>
        </form>
      </div>

      <div className="bg-slate-900 text-white p-5 rounded-xl border border-slate-800 shadow-xs space-y-3">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-emerald-400 shrink-0" />
          <h4 className="font-bold text-xs uppercase text-slate-100">
            Pembayaran &amp; Pelunasan Terpusat
          </h4>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Menu Hutang khusus untuk{' '}
          <strong>
            perhitungan kapasitas, simulasi &amp; penambahan KPR baru, serta pencatatan hutang baru
          </strong>
          . Seluruh pembayaran cicilan hutang maupun KPR dilakukan dalam{' '}
          <strong>satu proses</strong> di menu <strong>Jurnal Transaksi</strong> agar tidak terjadi
          transaksi ganda.
        </p>
        {onNavigateToPayDebt && (
          <button
            type="button"
            onClick={() => onNavigateToPayDebt()}
            className="w-full py-2.5 px-3 bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Wallet className="h-3.5 w-3.5" />
            Bayar Cicilan di Jurnal Transaksi &rarr;
          </button>
        )}
      </div>
    </div>
  );
};
