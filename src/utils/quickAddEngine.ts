import { Account, Debt, RecurringTransaction, Transaction } from '../types';
import {
  calculateTotalLiquidCash,
  getAccountCreditBill,
  getLiquidAccounts,
  isCreditAccount,
  normalizeAbsAmount,
  parseLocalDate,
  toLocalYYYYMMDD,
} from './accountingEngine';

export type QuickAddMode = 'expense' | 'income' | 'transfer' | 'bills';

export interface QuickAddTemplate {
  id: string;
  label: string;
  mode: 'expense' | 'income' | 'transfer';
  amount: number;
  accountId: string;
  toAccountId?: string;
  adminFee?: number;
  category?: string;
  description?: string;
  pinned?: boolean;
  usageCount?: number;
  createdAt: string;
}

export interface QuickAddMemory {
  lastExpenseAccountId?: string;
  lastExpenseCategory?: string;
  lastIncomeAccountId?: string;
  lastIncomeCategory?: string;
  lastTransferFromAccountId?: string;
  lastTransferToAccountId?: string;
  lastTransferAdminFee?: number;
  lastBillPaymentAccountId?: string;
}

export interface FrequentTransactionSuggestion {
  key: string;
  label: string;
  mode: 'expense' | 'income';
  accountId: string;
  category: string;
  amount: number;
  description: string;
  occurrences: number;
  lastDate: string;
}

export interface UpcomingObligationItem {
  id: string;
  sourceKind: 'recurring' | 'credit_card' | 'debt';
  sourceId: string;
  title: string;
  subtitle: string;
  dueDate: string;
  daysUntilDue: number;
  amount: number;
  minAmount?: number;
  totalBalance?: number;
  preferredAccountId?: string;
  category: string;
  isKpr?: boolean;
  isOverdue: boolean;
  isUrgent: boolean;
  account?: Account;
  debt?: Debt;
  recurring?: RecurringTransaction;
}

export interface CashSufficiencySummary {
  totalUrgentAmount: number;
  totalAllAmount: number;
  totalLiquidCash: number;
  selectedAccountBalance: number;
  isLiquidCashSufficient: boolean;
  shortfallLiquid: number;
  surplusLiquid: number;
}

export const QUICK_NOMINAL_PRESETS = [
  15000,
  25000,
  50000,
  100000,
  250000,
  500000,
] as const;

export const QUICK_ADMIN_FEE_PRESETS = [0, 1500, 2500, 6500] as const;

const TEMPLATES_STORAGE_PREFIX = 'nw_quick_add_templates_v1_';
const MEMORY_STORAGE_PREFIX = 'nw_quick_add_memory_v1_';

function getStorageKey(prefix: string, userId?: string): string {
  const safeUser = (userId || 'default').trim() || 'default';
  return `${prefix}${safeUser}`;
}

export function loadQuickAddTemplates(userId?: string): QuickAddTemplate[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(getStorageKey(TEMPLATES_STORAGE_PREFIX, userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is QuickAddTemplate =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.label === 'string' &&
          (item.mode === 'expense' || item.mode === 'income' || item.mode === 'transfer') &&
          typeof item.accountId === 'string' &&
          Number.isFinite(Number(item.amount)) &&
          Number(item.amount) > 0
      )
      .map((item) => ({
        ...item,
        amount: normalizeAbsAmount(item.amount),
        adminFee: item.adminFee ? normalizeAbsAmount(item.adminFee) : 0,
        usageCount: Number.isFinite(Number(item.usageCount)) ? Math.max(0, Number(item.usageCount)) : 0,
      }));
  } catch {
    return [];
  }
}

export function saveQuickAddTemplates(userId: string | undefined, templates: QuickAddTemplate[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      getStorageKey(TEMPLATES_STORAGE_PREFIX, userId),
      JSON.stringify(templates)
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearLegacyQuickAddTemplatesLocal(userId?: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !userId) return;
    window.localStorage.removeItem(getStorageKey(TEMPLATES_STORAGE_PREFIX, userId));
  } catch {
    // Ignore storage access errors cleanly
  }
}

export function loadQuickAddMemory(userId?: string): QuickAddMemory {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(getStorageKey(MEMORY_STORAGE_PREFIX, userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as QuickAddMemory;
  } catch {
    return {};
  }
}

export function saveQuickAddMemory(userId: string | undefined, memory: QuickAddMemory): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      getStorageKey(MEMORY_STORAGE_PREFIX, userId),
      JSON.stringify(memory)
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function sortQuickAddTemplates(templates: QuickAddTemplate[]): QuickAddTemplate[] {
  return [...templates].sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;
    const usageDiff = (b.usageCount || 0) - (a.usageCount || 0);
    if (usageDiff !== 0) return usageDiff;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

export function upsertQuickAddTemplate(
  templates: QuickAddTemplate[],
  draft: Omit<QuickAddTemplate, 'id' | 'createdAt' | 'usageCount'> & { id?: string }
): QuickAddTemplate[] {
  const cleanLabel = draft.label.trim();
  const cleanAmount = normalizeAbsAmount(draft.amount);
  if (!cleanLabel || cleanAmount <= 0 || !draft.accountId) return templates;

  const existingIndex = draft.id
    ? templates.findIndex((t) => t.id === draft.id)
    : templates.findIndex(
        (t) =>
          t.mode === draft.mode &&
          t.label.toLowerCase() === cleanLabel.toLowerCase() &&
          t.accountId === draft.accountId
      );

  if (existingIndex >= 0) {
    const next = [...templates];
    next[existingIndex] = {
      ...next[existingIndex],
      ...draft,
      label: cleanLabel,
      amount: cleanAmount,
      adminFee: draft.adminFee ? normalizeAbsAmount(draft.adminFee) : 0,
    };
    return sortQuickAddTemplates(next);
  }

  const created: QuickAddTemplate = {
    id: draft.id || `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: cleanLabel,
    mode: draft.mode,
    amount: cleanAmount,
    accountId: draft.accountId,
    toAccountId: draft.toAccountId,
    adminFee: draft.adminFee ? normalizeAbsAmount(draft.adminFee) : 0,
    category: draft.category,
    description: draft.description?.trim() || '',
    pinned: draft.pinned ?? true,
    usageCount: 1,
    createdAt: new Date().toISOString(),
  };

  return sortQuickAddTemplates([created, ...templates]);
}

export function removeQuickAddTemplate(templates: QuickAddTemplate[], id: string): QuickAddTemplate[] {
  return templates.filter((t) => t.id !== id);
}

export function togglePinQuickAddTemplate(templates: QuickAddTemplate[], id: string): QuickAddTemplate[] {
  return sortQuickAddTemplates(
    templates.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t))
  );
}

export function bumpTemplateUsage(templates: QuickAddTemplate[], id: string): QuickAddTemplate[] {
  return sortQuickAddTemplates(
    templates.map((t) =>
      t.id === id ? { ...t, usageCount: (t.usageCount || 0) + 1 } : t
    )
  );
}

export function isEmoneyOrEwalletAccount(account: Pick<Account, 'type' | 'name' | 'iconKey'>): boolean {
  if (account.type === 'e-wallet') return true;
  if (account.iconKey && /^(emoney_|ewallet_)/i.test(account.iconKey)) return true;
  const lower = (account.name || '').toLowerCase();
  return /(flazz|e-money|emoney|brizzi|tapcash|jakcard|jaklingko|kmt|gopay|ovo|dana|shopeepay|linkaja|astrapay|isaku|sakuku|doku|kaspro|e-toll|etoll)/i.test(
    lower
  );
}

export function suggestDefaultTransferPair(
  accounts: Account[],
  memory: QuickAddMemory
): { fromAccountId: string; toAccountId: string } {
  const liquid = getLiquidAccounts(accounts);
  if (liquid.length === 0) {
    return { fromAccountId: '', toAccountId: '' };
  }
  if (liquid.length === 1) {
    return { fromAccountId: liquid[0].id, toAccountId: '' };
  }

  const validFrom = liquid.find((a) => a.id === memory.lastTransferFromAccountId);
  const validTo = liquid.find(
    (a) => a.id === memory.lastTransferToAccountId && a.id !== validFrom?.id
  );
  if (validFrom && validTo) {
    return { fromAccountId: validFrom.id, toAccountId: validTo.id };
  }

  const primaryBank =
    validFrom ||
    liquid.find((a) => a.type === 'bank' && !isEmoneyOrEwalletAccount(a)) ||
    liquid[0];

  const preferredTarget =
    validTo ||
    liquid.find((a) => a.id !== primaryBank.id && isEmoneyOrEwalletAccount(a)) ||
    liquid.find((a) => a.id !== primaryBank.id) ||
    liquid[0];

  return {
    fromAccountId: primaryBank.id,
    toAccountId: preferredTarget.id === primaryBank.id ? '' : preferredTarget.id,
  };
}

export function extractFrequentTransactionSuggestions(
  transactions: Transaction[],
  accounts: Account[],
  limit = 6
): FrequentTransactionSuggestion[] {
  const accountIds = new Set(accounts.map((a) => a.id));
  const groups = new Map<
    string,
    {
      mode: 'expense' | 'income';
      accountId: string;
      category: string;
      description: string;
      amounts: number[];
      lastDate: string;
      count: number;
    }
  >();

  for (const tx of transactions) {
    if (tx.isAdjustment) continue;
    if (tx.type !== 'expense' && tx.type !== 'income') continue;
    if (!accountIds.has(tx.accountId)) continue;
    const catLower = (tx.category || '').trim().toLowerCase();
    if (
      !catLower ||
      catLower === 'mutasi keluar' ||
      catLower === 'mutasi masuk' ||
      catLower === 'transfer antar akun'
    ) {
      continue;
    }
    const amt = normalizeAbsAmount(tx.amount);
    if (amt <= 0) continue;

    const cleanDesc = (tx.description || '').replace(/^\[Jadwal Otomatis\]\s*/i, '').trim();
    const labelSeed = cleanDesc.length > 0 && cleanDesc.length <= 40 ? cleanDesc : tx.category.trim();
    const groupKey = `${tx.type}|${tx.accountId}|${catLower}|${labelSeed.toLowerCase()}`;

    const existing = groups.get(groupKey);
    if (!existing) {
      groups.set(groupKey, {
        mode: tx.type,
        accountId: tx.accountId,
        category: tx.category.trim(),
        description: cleanDesc || tx.category.trim(),
        amounts: [amt],
        lastDate: tx.date || '',
        count: 1,
      });
    } else {
      existing.count += 1;
      existing.amounts.push(amt);
      if ((tx.date || '') > existing.lastDate) {
        existing.lastDate = tx.date || '';
        if (cleanDesc) existing.description = cleanDesc;
      }
    }
  }

  return Array.from(groups.entries())
    .map(([key, entry]) => {
      const sortedAmts = [...entry.amounts].sort((a, b) => a - b);
      const medianAmt = sortedAmts[Math.floor(sortedAmts.length / 2)] || sortedAmts[0];
      const displayLabel =
        entry.description.length > 28
          ? `${entry.description.slice(0, 27).trim()}...`
          : entry.description;
      return {
        key,
        label: displayLabel,
        mode: entry.mode,
        accountId: entry.accountId,
        category: entry.category,
        amount: medianAmt,
        description: entry.description,
        occurrences: entry.count,
        lastDate: entry.lastDate,
      };
    })
    .sort((a, b) => {
      if (b.occurrences !== a.occurrences) return b.occurrences - a.occurrences;
      return b.lastDate.localeCompare(a.lastDate);
    })
    .slice(0, limit);
}

function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

export function computeMonthlyDueDate(
  dayOfMonth: number,
  referenceDate: Date,
  alreadyPaidThisMonth = false
): Date {
  const safeDay = Math.min(31, Math.max(1, Math.round(dayOfMonth || 1)));
  const baseYear = referenceDate.getFullYear();
  const baseMonth = referenceDate.getMonth();

  const targetMonthOffset = alreadyPaidThisMonth ? 1 : 0;
  const candidateMonthIndex = baseMonth + targetMonthOffset;
  const candidateYear = baseYear + Math.floor(candidateMonthIndex / 12);
  const normalizedMonth = ((candidateMonthIndex % 12) + 12) % 12;
  const clampedDay = Math.min(safeDay, daysInMonth(candidateYear, normalizedMonth));

  return new Date(candidateYear, normalizedMonth, clampedDay);
}

function diffDaysLocal(targetDate: Date, referenceDate: Date): number {
  const startTarget = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate()
  ).getTime();
  const startRef = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  ).getTime();
  return Math.round((startTarget - startRef) / (1000 * 60 * 60 * 24));
}

export function buildUpcomingObligations(params: {
  recurringTransactions: RecurringTransaction[];
  accounts: Account[];
  debts: Debt[];
  transactions?: Transaction[];
  referenceDate?: Date;
  urgentHorizonDays?: number;
  maxHorizonDays?: number;
}): UpcomingObligationItem[] {
  const {
    recurringTransactions,
    accounts,
    debts,
    transactions = [],
    referenceDate = new Date(),
    urgentHorizonDays = 14,
    maxHorizonDays = 31,
  } = params;

  const refDate = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const currentMonthPrefix = toLocalYYYYMMDD(refDate).slice(0, 7);
  const liquidAccounts = getLiquidAccounts(accounts);
  const defaultLiquidId = liquidAccounts[0]?.id || '';
  const items: UpcomingObligationItem[] = [];

  // 1. Active monthly recurring schedules (exclude income schedules)
  for (const rec of recurringTransactions) {
    if (!rec.isActive) continue;
    if (rec.type === 'income') continue;
    const amt = normalizeAbsAmount(rec.amount);
    if (amt <= 0) continue;

    const alreadyPaidThisMonth = Boolean(
      rec.lastProcessedDate && rec.lastProcessedDate.slice(0, 7) === currentMonthPrefix
    );
    const dueDateObj = computeMonthlyDueDate(rec.dayOfMonth, refDate, alreadyPaidThisMonth);
    const daysUntilDue = diffDaysLocal(dueDateObj, refDate);

    if (daysUntilDue <= maxHorizonDays) {
      items.push({
        id: `ob-rec-${rec.id}`,
        sourceKind: 'recurring',
        sourceId: rec.id,
        title: rec.title,
        subtitle: `Jadwal bulanan tanggal ${rec.dayOfMonth}`,
        dueDate: toLocalYYYYMMDD(dueDateObj),
        daysUntilDue,
        amount: amt,
        preferredAccountId: rec.accountId || defaultLiquidId,
        category: rec.category || 'Tagihan Rutin',
        isOverdue: daysUntilDue < 0,
        isUrgent: daysUntilDue <= urgentHorizonDays,
        recurring: rec,
      });
    }
  }

  // 2. Credit Card & PayLater accounts with active bill
  for (const acc of accounts) {
    if (!isCreditAccount(acc)) continue;
    const bill = getAccountCreditBill(acc);
    if (bill <= 0) continue;

    const paidThisMonth = transactions.some(
      (tx) =>
        tx.linkedDebtAction === 'pay' &&
        tx.linkedDebtId === `acc-debt-${acc.id}` &&
        (tx.date || '').slice(0, 7) === currentMonthPrefix
    );

    const dueDay = acc.dueDay && acc.dueDay >= 1 && acc.dueDay <= 31 ? acc.dueDay : refDate.getDate();
    const dueDateObj = computeMonthlyDueDate(dueDay, refDate, paidThisMonth);
    const daysUntilDue = diffDaysLocal(dueDateObj, refDate);

    if (daysUntilDue <= maxHorizonDays) {
      const minPay = acc.minPayment && acc.minPayment > 0 ? Math.min(bill, normalizeAbsAmount(acc.minPayment)) : undefined;
      items.push({
        id: `ob-cc-${acc.id}`,
        sourceKind: 'credit_card',
        sourceId: acc.id,
        title: acc.name,
        subtitle: acc.dueDay
          ? `${acc.type === 'paylater' ? 'PayLater' : 'Kartu Kredit'} · Jatuh tempo tgl ${acc.dueDay}`
          : `${acc.type === 'paylater' ? 'PayLater' : 'Kartu Kredit'} · Tagihan aktif`,
        dueDate: toLocalYYYYMMDD(dueDateObj),
        daysUntilDue,
        amount: bill,
        minAmount: minPay,
        totalBalance: bill,
        preferredAccountId: defaultLiquidId,
        category: 'Cicilan / Pelunasan Utang',
        isOverdue: daysUntilDue < 0,
        isUrgent: daysUntilDue <= urgentHorizonDays,
        account: acc,
      });
    }
  }

  // 3. Active Debts & KPR installments
  for (const debt of debts) {
    const remaining = normalizeAbsAmount(debt.balance);
    if (remaining <= 0) continue;

    const paidThisMonth = transactions.some(
      (tx) =>
        tx.linkedDebtAction === 'pay' &&
        tx.linkedDebtId === debt.id &&
        (tx.date || '').slice(0, 7) === currentMonthPrefix
    );

    let dueDateObj: Date | null = null;
    if (debt.dueDay && debt.dueDay >= 1 && debt.dueDay <= 31) {
      dueDateObj = computeMonthlyDueDate(debt.dueDay, refDate, paidThisMonth);
    } else if (debt.dueDate) {
      const parsed = parseLocalDate(debt.dueDate);
      if (parsed) {
        dueDateObj = parsed;
      }
    }

    if (!dueDateObj) continue;
    const daysUntilDue = diffDaysLocal(dueDateObj, refDate);
    if (daysUntilDue > maxHorizonDays) continue;

    const isKpr =
      debt.category === 'KPR / Properti' ||
      Boolean(debt.kprScheme) ||
      /\bkpr\b/i.test(debt.name || '');

    const suggestedPay =
      debt.minPayment && debt.minPayment > 0
        ? Math.min(remaining, normalizeAbsAmount(debt.minPayment))
        : remaining;

    items.push({
      id: `ob-debt-${debt.id}`,
      sourceKind: 'debt',
      sourceId: debt.id,
      title: debt.name,
      subtitle: isKpr
        ? `Cicilan KPR · Jatuh tempo tgl ${dueDateObj.getDate()}`
        : `${debt.category || 'Pinjaman'} · Jatuh tempo tgl ${dueDateObj.getDate()}`,
      dueDate: toLocalYYYYMMDD(dueDateObj),
      daysUntilDue,
      amount: suggestedPay,
      minAmount: suggestedPay,
      totalBalance: remaining,
      preferredAccountId: defaultLiquidId,
      category: isKpr ? 'Cicilan KPR' : 'Cicilan / Pelunasan Utang',
      isKpr,
      isOverdue: daysUntilDue < 0,
      isUrgent: daysUntilDue <= urgentHorizonDays,
      debt,
    });
  }

  return items.sort((a, b) => {
    if (a.daysUntilDue !== b.daysUntilDue) return a.daysUntilDue - b.daysUntilDue;
    return b.amount - a.amount;
  });
}

export function evaluateCashSufficiency(
  obligations: UpcomingObligationItem[],
  accounts: Account[],
  selectedAccountId?: string
): CashSufficiencySummary {
  const totalUrgentAmount = obligations
    .filter((o) => o.isUrgent)
    .reduce((sum, o) => sum + normalizeAbsAmount(o.amount), 0);
  const totalAllAmount = obligations.reduce(
    (sum, o) => sum + normalizeAbsAmount(o.amount),
    0
  );
  const totalLiquidCash = calculateTotalLiquidCash(accounts);
  const selectedAcc = accounts.find((a) => a.id === selectedAccountId);
  const selectedAccountBalance = selectedAcc ? selectedAcc.currentBalance : 0;

  const isLiquidCashSufficient = totalLiquidCash >= totalUrgentAmount;
  const shortfallLiquid = Math.max(0, totalUrgentAmount - totalLiquidCash);
  const surplusLiquid = Math.max(0, totalLiquidCash - totalUrgentAmount);

  return {
    totalUrgentAmount,
    totalAllAmount,
    totalLiquidCash,
    selectedAccountBalance,
    isLiquidCashSufficient,
    shortfallLiquid,
    surplusLiquid,
  };
}

export function formatDueCountdownLabel(daysUntilDue: number): string {
  if (daysUntilDue < 0) return `Lewat ${Math.abs(daysUntilDue)} hari`;
  if (daysUntilDue === 0) return 'Jatuh tempo hari ini';
  if (daysUntilDue === 1) return 'Besok';
  return `${daysUntilDue} hari lagi`;
}
