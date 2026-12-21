import { Transaction } from '../types';

/**
 * Mengubah objek Date menjadi string YYYY-MM-DD menggunakan komponen tanggal LOKAL
 * (menghindari pergeseran mundur 1 hari akibat konversi zona waktu UTC).
 */
export function toLocalYYYYMMDD(date: Date = new Date()): string {
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const year = safeDate.getFullYear();
  const month = String(safeDate.getMonth() + 1).padStart(2, '0');
  const day = String(safeDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Mem-parsing string tanggal YYYY-MM-DD menjadi objek Date lokal (jam 00:00:00 waktu setempat).
 */
export function parseLocalDate(rawDate: unknown): Date | null {
  if (typeof rawDate !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(rawDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
}

export function normalizeAbsAmount(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.abs(num) : 0;
}

export function normalizeDebtPaymentBreakdown(
  amount: unknown,
  breakdown?: Transaction['linkedKprBreakdown']
): { principalPart: number; interestPart: number } {
  const total = normalizeAbsAmount(amount);
  const interestPart = Math.min(total, normalizeAbsAmount(breakdown?.interestPart));
  return {
    principalPart: total - interestPart,
    interestPart,
  };
}
