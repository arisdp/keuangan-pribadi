import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  DollarSign,
  Info,
  Lock,
  Percent,
  Plus,
  X,
} from 'lucide-react';
import type { AccountType, CurrencyCode } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import { IconPickerButton } from '../ui/FinanceIcons';
import {
  convertToIdr,
  getFxRateToIdr,
  SUPPORTED_CURRENCIES,
} from '../../utils/currencyFxEngine';
import { isCreditAccount, toLocalYYYYMMDD } from '../../utils/accountingEngine';

export interface AccountFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  fxRates: Record<string, number>;
  formatterIDR: Intl.NumberFormat;
  onAddAccountWithNumber: (
    name: string,
    type: AccountType,
    startingBalance: number,
    accountNumber?: string,
    initialDebt?: number,
    dueDay?: number,
    interestRate?: number,
    minPayment?: number,
    openingDate?: string,
    iconKey?: string,
    currencyMeta?: { currency: CurrencyCode; foreignBalance?: number; fxRateToIdr?: number }
  ) => void;
  onShowAlert: (title: string, message: string) => void;
}

export const AccountFormModal: React.FC<AccountFormModalProps> = ({
  isOpen,
  onClose,
  fxRates,
  formatterIDR,
  onAddAccountWithNumber,
  onShowAlert,
}) => {
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [currency, setCurrency] = useState<CurrencyCode>('IDR');
  const [startingBalance, setStartingBalance] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [initialDebt, setInitialDebt] = useState('');
  const [openingDate, setOpeningDate] = useState(toLocalYYYYMMDD());
  const [dueDayInput, setDueDayInput] = useState('');
  const [interestRateInput, setInterestRateInput] = useState('');
  const [minPaymentInput, setMinPaymentInput] = useState('');
  const [selectedIconKey, setSelectedIconKey] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isSelectedCreditOrPaylater = isCreditAccount({ type });

  const resetForm = () => {
    setName('');
    setType('bank');
    setCurrency('IDR');
    setStartingBalance('');
    setAccountNumber('');
    setInitialDebt('');
    setOpeningDate(toLocalYYYYMMDD());
    setDueDayInput('');
    setInterestRateInput('');
    setMinPaymentInput('');
    setSelectedIconKey(undefined);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onShowAlert('Formulir Tidak Valid', 'Nama rekening tidak boleh kosong.');
      return;
    }
    const balanceVal = parseFloat(startingBalance);
    if (Number.isNaN(balanceVal) || balanceVal < 0) {
      onShowAlert(
        'Formulir Tidak Valid',
        isSelectedCreditOrPaylater
          ? 'Limit maksimal harus bernilai 0 atau lebih.'
          : 'Saldo awal harus bernilai 0 atau lebih.'
      );
      return;
    }

    const debtVal = isSelectedCreditOrPaylater ? parseFloat(initialDebt) || 0 : 0;
    if (isSelectedCreditOrPaylater && debtVal < 0) {
      onShowAlert('Formulir Tidak Valid', 'Saldo awal utang tidak boleh negatif.');
      return;
    }
    if (isSelectedCreditOrPaylater && debtVal > balanceVal) {
      onShowAlert('Formulir Tidak Valid', 'Saldo awal utang tidak boleh melebihi limit maksimal.');
      return;
    }

    const parsedDueDay = isSelectedCreditOrPaylater ? parseInt(dueDayInput, 10) || undefined : undefined;
    const parsedInterestRate = isSelectedCreditOrPaylater
      ? parseFloat(interestRateInput) || undefined
      : undefined;
    const parsedMinPayment = isSelectedCreditOrPaylater
      ? parseFloat(minPaymentInput) || undefined
      : undefined;

    const isForeignWallet = !isSelectedCreditOrPaylater && currency !== 'IDR';
    const fxRate = getFxRateToIdr(currency, fxRates);
    const idrStartingBalance = isForeignWallet
      ? convertToIdr(balanceVal, currency, fxRates)
      : balanceVal;

    const trimmedName = name.trim();
    onAddAccountWithNumber(
      trimmedName,
      type,
      idrStartingBalance,
      accountNumber.trim() || undefined,
      debtVal,
      parsedDueDay,
      parsedInterestRate,
      parsedMinPayment,
      isSelectedCreditOrPaylater ? openingDate : undefined,
      selectedIconKey,
      isForeignWallet
        ? { currency, foreignBalance: balanceVal, fxRateToIdr: fxRate }
        : { currency: 'IDR' }
    );

    resetForm();
    onClose();
    onShowAlert('Rekening Ditambahkan', `Rekening "${trimmedName}" berhasil didaftarkan.`);
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-form-modal-title"
    >
      <div
        role="presentation"
        className="fixed inset-0 bg-slate-900/55 transition-opacity"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-light-surface-container-lowest rounded-xl border border-light-outline-variant shadow-xl">
        <div className="sticky top-0 z-10 bg-light-surface-container-lowest px-6 py-4 border-b border-light-outline-variant flex items-center justify-between gap-3">
          <div>
            <h2 id="account-form-modal-title" className="font-headline text-base font-bold text-light-on-surface">
              Tambah Rekening Baru
            </h2>
            <p className="text-xs text-light-on-surface-variant mt-0.5">
              Daftarkan rekening bank, dompet tunai, e-wallet, kartu kredit, atau PayLater.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup formulir tambah rekening"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="nw-add-acc-name"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Nama Rekening / Dompet
              </label>
              <input
                id="nw-add-acc-name"
                type="text"
                placeholder={
                  type === 'credit-card'
                    ? 'Contoh: BCA Visa Platinum'
                    : type === 'paylater'
                    ? 'Contoh: SPayLater'
                    : 'Contoh: Bank BCA Utama'
                }
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[42px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                required
              />
            </div>

            <div>
              <label
                htmlFor="nw-add-acc-type"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Tipe Rekening
              </label>
              <select
                id="nw-add-acc-type"
                value={type}
                onChange={(e) => setType(e.target.value as AccountType)}
                className="w-full min-h-[42px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
              >
                <option value="bank">Bank (M-Banking / Debit)</option>
                <option value="cash">Uang Tunai (Dompet Fisik)</option>
                <option value="e-wallet">E-Wallet (GoPay, OVO, DANA)</option>
                <option value="credit-card">Kartu Kredit (Limit)</option>
                <option value="paylater">PayLater (SPayLater, dll.)</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 py-2 px-3 rounded-lg bg-slate-50 border border-slate-200">
            <div>
              <span className="block text-xs font-semibold text-slate-800">Ikon Rekening</span>
              <span className="block text-xs text-slate-600">
                Otomatis mengikuti nama bank atau pilih manual.
              </span>
            </div>
            <IconPickerButton
              mode="account"
              value={selectedIconKey}
              onChange={setSelectedIconKey}
              autoContext={{ name, type }}
            />
          </div>

          {(type === 'bank' || type === 'credit-card' || type === 'paylater') && (
            <div>
              <label
                htmlFor="nw-add-acc-number"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {type === 'credit-card'
                  ? 'Nomor Kartu Kredit (Opsional)'
                  : type === 'paylater'
                  ? 'ID Akun / Virtual Account (Opsional)'
                  : 'Nomor Rekening (Opsional)'}
              </label>
              <input
                id="nw-add-acc-number"
                type="text"
                placeholder={
                  type === 'credit-card'
                    ? 'Contoh: 4512-xxxx-xxxx-8812'
                    : type === 'paylater'
                    ? 'Contoh: SPAYLATER-9201'
                    : 'Contoh: 1240-0092-2391'
                }
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                className="w-full min-h-[42px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <p className="text-xs text-emerald-700 mt-1 flex items-center gap-1 font-medium">
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Terenkripsi AES-256-GCM di server dan tersinkron lintas perangkat.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {!isSelectedCreditOrPaylater && (
              <div>
                <label
                  htmlFor="nw-add-acc-currency"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Mata Uang
                </label>
                <select
                  id="nw-add-acc-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="w-full min-h-[42px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                >
                  {SUPPORTED_CURRENCIES.map((cur) => (
                    <option key={cur.code} value={cur.code}>
                      {cur.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={isSelectedCreditOrPaylater ? 'sm:col-span-2' : ''}>
              <label
                htmlFor="nw-add-acc-balance"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {isSelectedCreditOrPaylater
                  ? 'Limit Kredit / PayLater Maksimal (Rp)'
                  : currency === 'IDR'
                  ? 'Saldo Awal (IDR)'
                  : `Saldo Awal (${currency})`}
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500 font-mono">
                  {isSelectedCreditOrPaylater || currency === 'IDR' ? 'Rp' : currency}
                </span>
                <FormattedNumberInput
                  id="nw-add-acc-balance"
                  placeholder="0"
                  value={startingBalance}
                  onChange={(val) => setStartingBalance(val)}
                  className="w-full min-h-[42px] bg-slate-50 border border-slate-300 rounded-lg pl-11 pr-3 py-2 text-sm font-mono font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  required
                />
              </div>
              {!isSelectedCreditOrPaylater && currency !== 'IDR' && Number(startingBalance) > 0 && (
                <p className="text-xs text-blue-700 mt-1 font-mono tabular-nums font-medium">
                  Setara {formatterIDR.format(convertToIdr(Number(startingBalance), currency, fxRates))}{' '}
                  (kurs {formatterIDR.format(getFxRateToIdr(currency, fxRates))})
                </p>
              )}
            </div>
          </div>

          {isSelectedCreditOrPaylater && (
            <div className="space-y-4 pt-2 border-t border-slate-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="nw-add-acc-initial-debt"
                    className="flex items-center gap-1 text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    <AlertCircle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                    Saldo Awal Utang Berjalan (Rp)
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500 font-mono">
                      Rp
                    </span>
                    <FormattedNumberInput
                      id="nw-add-acc-initial-debt"
                      placeholder="0"
                      value={initialDebt}
                      onChange={(val) => setInitialDebt(val)}
                      className="w-full min-h-[42px] bg-amber-50/60 border border-amber-300 rounded-lg pl-10 pr-3 py-2 text-sm font-mono font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="nw-add-acc-opening-date"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Tanggal Awal Pembukuan
                  </label>
                  <input
                    id="nw-add-acc-opening-date"
                    type="date"
                    value={openingDate}
                    onChange={(e) => setOpeningDate(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="nw-add-acc-due-day"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Tgl Jatuh Tempo (1-31)
                  </label>
                  <input
                    id="nw-add-acc-due-day"
                    type="number"
                    min="1"
                    max="31"
                    placeholder="15"
                    value={dueDayInput}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (!Number.isNaN(val) && val >= 1 && val <= 31) {
                        setDueDayInput(e.target.value);
                      } else if (e.target.value === '') {
                        setDueDayInput('');
                      }
                    }}
                    className="w-full min-h-[42px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="nw-add-acc-apr"
                    className="flex items-center gap-1 text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    <Percent className="h-3 w-3 text-blue-700" aria-hidden="true" />
                    Bunga (APR %)
                  </label>
                  <input
                    id="nw-add-acc-apr"
                    type="number"
                    step="0.1"
                    placeholder="21"
                    value={interestRateInput}
                    onChange={(e) => setInterestRateInput(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="nw-add-acc-min-pay"
                    className="flex items-center gap-1 text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    <DollarSign className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                    Min. Bayar (Rp)
                  </label>
                  <FormattedNumberInput
                    id="nw-add-acc-min-pay"
                    placeholder="100.000"
                    value={minPaymentInput}
                    onChange={(val) => setMinPaymentInput(val)}
                    className="w-full min-h-[42px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="bg-light-surface-container-low p-3 rounded-lg border border-light-outline-variant flex items-start gap-2.5">
            <Info className="h-4 w-4 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs text-light-on-surface-variant leading-relaxed">
              Rekening baru otomatis muncul sebagai pilihan sumber atau tujuan dana pada form transaksi dan mutasi.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-light-outline-variant">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface-variant text-xs font-semibold transition-colors duration-state-change cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2 rounded-lg bg-light-primary hover:bg-light-primary-container text-light-on-primary text-xs font-semibold transition-colors duration-state-change cursor-pointer inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Simpan Rekening
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
