import type { MonthlyClosingStatement } from '../types';

/**
 * Period Lock Guard: checks whether a transaction date falls inside a closed and
 * locked monthly period. Kept in a lightweight standalone module so App.tsx and
 * mutation handlers do not pull the full closing audit engine into the initial bundle.
 */
export function findLockedClosingForDate(
  dateStr: string | undefined,
  closings: MonthlyClosingStatement[] | undefined
): MonthlyClosingStatement | null {
  if (!dateStr || !Array.isArray(closings) || closings.length === 0) return null;
  const normalizedDate = String(dateStr).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) return null;

  for (const closing of closings) {
    if (closing.status !== 'Done' || closing.isPeriodLocked === false) continue;
    const start = String(closing.periodStart || '').slice(0, 10);
    const end = String(closing.periodEnd || '').slice(0, 10);
    if (start && end && normalizedDate >= start && normalizedDate <= end) {
      return closing;
    }
  }
  return null;
}
