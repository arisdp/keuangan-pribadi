import { Account, CurrencyCode } from '../types';

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  label: string;
  decimals: number;
}

export const SUPPORTED_CURRENCIES: CurrencyMeta[] = [
  { code: 'IDR', symbol: 'Rp', label: 'Rupiah Indonesia (IDR)', decimals: 0 },
  { code: 'USD', symbol: '$', label: 'Dolar Amerika (USD)', decimals: 2 },
  { code: 'SGD', symbol: 'S$', label: 'Dolar Singapura (SGD)', decimals: 2 },
  { code: 'EUR', symbol: '€', label: 'Euro (EUR)', decimals: 2 },
  { code: 'AUD', symbol: 'A$', label: 'Dolar Australia (AUD)', decimals: 2 },
  { code: 'JPY', symbol: '¥', label: 'Yen Jepang (JPY)', decimals: 0 },
  { code: 'MYR', symbol: 'RM', label: 'Ringgit Malaysia (MYR)', decimals: 2 },
];

export const DEFAULT_FX_RATES_TO_IDR: Record<CurrencyCode, number> = {
  IDR: 1,
  USD: 16250,
  SGD: 12100,
  EUR: 17600,
  AUD: 10650,
  JPY: 108,
  MYR: 3680,
};

export function normalizeFxRates(customRates?: Record<string, number>): Record<CurrencyCode, number> {
  const merged: Record<CurrencyCode, number> = { ...DEFAULT_FX_RATES_TO_IDR };
  if (!customRates) return merged;
  for (const meta of SUPPORTED_CURRENCIES) {
    if (meta.code === 'IDR') {
      merged.IDR = 1;
      continue;
    }
    const val = Number(customRates[meta.code]);
    if (Number.isFinite(val) && val > 0) {
      merged[meta.code] = Math.round(val * 100) / 100;
    }
  }
  return merged;
}

export function getFxRateToIdr(currency: CurrencyCode | undefined, fxRates?: Record<string, number>): number {
  const code = currency || 'IDR';
  if (code === 'IDR') return 1;
  const normalized = normalizeFxRates(fxRates);
  return normalized[code] || DEFAULT_FX_RATES_TO_IDR[code] || 1;
}

export function convertToIdr(
  amount: number,
  currency: CurrencyCode | undefined,
  fxRates?: Record<string, number>
): number {
  const safeAmt = Number(amount) || 0;
  const code = currency || 'IDR';
  if (code === 'IDR') return Math.round(safeAmt);
  return Math.round(safeAmt * getFxRateToIdr(code, fxRates));
}

export function convertFromIdr(
  idrAmount: number,
  currency: CurrencyCode | undefined,
  fxRates?: Record<string, number>
): number {
  const safeIdr = Number(idrAmount) || 0;
  const code = currency || 'IDR';
  if (code === 'IDR') return Math.round(safeIdr);
  const rate = getFxRateToIdr(code, fxRates);
  if (rate <= 0) return 0;
  const meta = SUPPORTED_CURRENCIES.find((c) => c.code === code);
  const factor = Math.pow(10, meta?.decimals ?? 2);
  return Math.round((safeIdr / rate) * factor) / factor;
}

export function formatCurrencyAmount(amount: number, currency: CurrencyCode = 'IDR'): string {
  const meta = SUPPORTED_CURRENCIES.find((c) => c.code === currency) || SUPPORTED_CURRENCIES[0];
  const formatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  }).format(Number(amount) || 0);
  return `${meta.symbol}${currency === 'IDR' ? ' ' : ''}${formatted}`;
}

/**
 * Re-values foreign-currency accounts into IDR using updated FX rates.
 */
export function revalueForeignCurrencyAccounts(
  accounts: Account[],
  fxRates: Record<string, number>
): { accounts: Account[]; revaluedCount: number } {
  let revaluedCount = 0;
  const next = (accounts || []).map((acc) => {
    const code = acc.currency || 'IDR';
    if (code === 'IDR' || typeof acc.foreignBalance !== 'number') return acc;
    const rate = getFxRateToIdr(code, fxRates);
    const nextIdr = Math.round(acc.foreignBalance * rate);
    if (nextIdr === acc.currentBalance && rate === acc.fxRateToIdr) return acc;
    revaluedCount += 1;
    return {
      ...acc,
      fxRateToIdr: rate,
      currentBalance: nextIdr,
    };
  });
  return { accounts: next, revaluedCount };
}
