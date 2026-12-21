import {
  Account,
  CategoryBudget,
  Debt,
  EmergencyFundConfig,
  EmergencyFundTransaction,
  InvestmentAsset,
  Transaction,
} from '../types';
import { normalizeAbsAmount, toLocalYYYYMMDD } from './dateAndAmountUtils';
import {
  calculateMonthlyDebtService,
  calculateTotalEmergencyFund,
  calculateTotalInvestments,
  calculateTotalLiquidCash,
  classifyTransaction,
  getAccountCreditBill,
  getCreditAccounts,
  getOperatingExpenseDetail,
  isOperatingIncome,
  normalizeLedgerDateYYYYMMDD,
} from './accountingEngine';

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export type WeeklyPrioritySeverity = 'high' | 'medium' | 'positive';

export interface WeeklyFinancialPriorityItem {
  id: string;
  rank: 1 | 2 | 3;
  severity: WeeklyPrioritySeverity;
  urgencyLabel: 'Mendesak' | 'Perlu Perhatian' | 'Terkendali';
  categoryLabel: string;
  title: string;
  metricSummary: string;
  description: string;
  actionLabel: string;
  targetTab:
    | 'budget'
    | 'debts'
    | 'emergency-fund'
    | 'investments'
    | 'transactions'
    | 'reports';
  urgencyScore: number;
}

export interface WeeklyFinancialPrioritiesResult {
  priorities: WeeklyFinancialPriorityItem[];
  thisWeekExpense: number;
  prevWeekExpense: number;
  weekDeltaAmount: number;
  weekDeltaPct: number;
  thisWeekIncome: number;
  thisWeekTxCount: number;
  prevWeekTxCount: number;
  topCategoryThisWeek: string | null;
  topCategoryAmount: number;
  anomalyCount: number;
  weekRangeLabel: string;
  weeklyTrendLabel: 'Terkendali' | 'Perlu Penyesuaian' | 'Waspada Lonjakan';
  weeklyTrendSeverity: WeeklyPrioritySeverity;
  weeklyTrendScore: string;
}

function shiftDateStringDays(baseDateStr: string, deltaDays: number): string {
  const [y, m, d] = baseDateStr.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function defaultFormatRp(amount: number): string {
  const abs = Math.abs(Math.round(amount));
  const formatted = abs.toLocaleString('id-ID');
  return amount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

function resolveBudgetLimit(budget: CategoryBudget & { monthlyLimit?: number }): number {
  const rawLimit = typeof budget.monthlyLimit === 'number' ? budget.monthlyLimit : budget.limit;
  return Number(rawLimit || 0);
}

/**
 * Menganalisis tren transaksi 7 hari terakhir vs 7 hari sebelumnya, batas anggaran aktif,
 * jatuh tempo utang, cakupan dana darurat, dan optimalisasi kas untuk menyusun
 * tepat 3 prioritas keuangan utama pengguna minggu ini.
 */
export function calculateWeeklyFinancialPriorities(params: {
  transactions: Transaction[];
  accounts: Account[];
  budgets: CategoryBudget[];
  debts: Debt[];
  investments: InvestmentAsset[];
  emergencyTransactions: EmergencyFundTransaction[];
  systemTodayStr: string;
  emergencyConfig?: EmergencyFundConfig;
  formatCurrency?: (amount: number) => string;
}): WeeklyFinancialPrioritiesResult {
  const {
    transactions = [],
    accounts = [],
    budgets = [],
    debts = [],
    investments = [],
    emergencyTransactions = [],
    systemTodayStr,
    emergencyConfig,
    formatCurrency = defaultFormatRp,
  } = params;

  const safeTodayStr =
    normalizeLedgerDateYYYYMMDD(systemTodayStr) || toLocalYYYYMMDD();
  const weekStartStr = shiftDateStringDays(safeTodayStr, -6);
  const prevWeekStartStr = shiftDateStringDays(safeTodayStr, -13);
  const prevWeekEndStr = shiftDateStringDays(safeTodayStr, -7);
  const currentMonthPrefix = safeTodayStr.slice(0, 7);

  const formatShortId = (dStr: string) => {
    const [, mm, dd] = dStr.split('-').map((n) => parseInt(n, 10));
    return `${dd} ${SHORT_MONTHS_ID[(mm || 1) - 1]}`;
  };
  const weekRangeLabel = `${formatShortId(weekStartStr)} - ${formatShortId(safeTodayStr)}`;

  let thisWeekExpense = 0;
  let prevWeekExpense = 0;
  let thisWeekIncome = 0;
  let thisWeekTxCount = 0;
  let prevWeekTxCount = 0;

  const thisWeekCategoryMap: Record<string, number> = {};
  const prevWeekCategoryMap: Record<string, number> = {};
  let largestWeekTx: { category: string; description: string; amount: number; date: string } | null = null;

  let monthOperatingIncome = 0;
  let monthOperatingExpense = 0;
  const monthExpenseByCategory: Record<string, number> = {};
  const priorMonthIncomeTotals = new Map<string, number>();

  for (const tx of transactions) {
    if (!tx || !tx.date) continue;
    const txDate = normalizeLedgerDateYYYYMMDD(tx.date);
    if (!txDate || txDate > safeTodayStr) continue;

    const amt = normalizeAbsAmount(tx.amount);
    const opExp = getOperatingExpenseDetail(tx);
    const isConfirmedReconIncome =
      classifyTransaction(tx) === 'non_cash_adjustment' &&
      tx.adjustmentType === 'reconciliation' &&
      tx.type === 'income' &&
      Boolean(tx.reconciliationEvidenceReference?.trim()) &&
      Boolean(tx.reconciliationEvidenceConfirmedAt);
    const isOpInc = isOperatingIncome(tx) || isConfirmedReconIncome;

    if (txDate >= weekStartStr && txDate <= safeTodayStr) {
      thisWeekTxCount += 1;
      if (opExp && opExp.amount > 0) {
        thisWeekExpense += opExp.amount;
        thisWeekCategoryMap[opExp.category] = (thisWeekCategoryMap[opExp.category] || 0) + opExp.amount;
        if (!largestWeekTx || opExp.amount > largestWeekTx.amount) {
          largestWeekTx = {
            category: opExp.category,
            description: tx.description || opExp.category,
            amount: opExp.amount,
            date: txDate,
          };
        }
      } else if (isOpInc && !tx.isAdjustment) {
        thisWeekIncome += amt;
      }
    } else if (txDate >= prevWeekStartStr && txDate <= prevWeekEndStr) {
      prevWeekTxCount += 1;
      if (opExp && opExp.amount > 0) {
        prevWeekExpense += opExp.amount;
        prevWeekCategoryMap[opExp.category] = (prevWeekCategoryMap[opExp.category] || 0) + opExp.amount;
      }
    }

    if (txDate.startsWith(currentMonthPrefix)) {
      if (isOpInc) {
        monthOperatingIncome += amt;
      }
      if (opExp && opExp.amount > 0) {
        monthOperatingExpense += opExp.amount;
        monthExpenseByCategory[opExp.category] =
          (monthExpenseByCategory[opExp.category] || 0) + opExp.amount;
      }
    } else if (isOpInc) {
      const ym = txDate.slice(0, 7);
      priorMonthIncomeTotals.set(ym, (priorMonthIncomeTotals.get(ym) || 0) + amt);
    }
  }

  const weekDeltaAmount = thisWeekExpense - prevWeekExpense;
  const weekDeltaPct =
    prevWeekExpense > 0
      ? (weekDeltaAmount / prevWeekExpense) * 100
      : thisWeekExpense > 0
      ? 100
      : 0;

  let topCategoryThisWeek: string | null = null;
  let topCategoryAmount = 0;
  for (const [cat, amt] of Object.entries(thisWeekCategoryMap)) {
    if (amt > topCategoryAmount) {
      topCategoryAmount = amt;
      topCategoryThisWeek = cat;
    }
  }

  // Detect category spike (7d vs prev 7d)
  let topSpikeCategory: { category: string; thisAmt: number; prevAmt: number; jumpAmt: number; jumpPct: number } | null = null;
  for (const [cat, thisAmt] of Object.entries(thisWeekCategoryMap)) {
    const prevAmt = prevWeekCategoryMap[cat] || 0;
    const jumpAmt = thisAmt - prevAmt;
    if (jumpAmt > 0 && thisAmt >= 150000) {
      const jumpPct = prevAmt > 0 ? (jumpAmt / prevAmt) * 100 : 100;
      if (!topSpikeCategory || jumpAmt > topSpikeCategory.jumpAmt) {
        topSpikeCategory = { category: cat, thisAmt, prevAmt, jumpAmt, jumpPct };
      }
    }
  }

  // Budget audit for active month
  const overBudgets: Array<{ category: string; limit: number; actual: number; overAmt: number; pct: number }> = [];
  const nearBudgets: Array<{ category: string; limit: number; actual: number; remaining: number; pct: number }> = [];

  for (const b of budgets) {
    if (!b || b.type !== 'expense') continue;
    const limit = resolveBudgetLimit(b);
    if (limit <= 0) continue;
    const matchedCat = Object.keys(monthExpenseByCategory).find(
      (k) => k.toLowerCase() === b.category.toLowerCase()
    );
    const actual = matchedCat ? monthExpenseByCategory[matchedCat] : 0;
    const pct = (actual / limit) * 100;
    if (actual > limit) {
      overBudgets.push({
        category: b.category,
        limit,
        actual,
        overAmt: actual - limit,
        pct,
      });
    } else if (pct >= 80) {
      nearBudgets.push({
        category: b.category,
        limit,
        actual,
        remaining: Math.max(0, limit - actual),
        pct,
      });
    }
  }
  overBudgets.sort((a, b) => b.overAmt - a.overAmt);
  nearBudgets.sort((a, b) => b.pct - a.pct);

  // Upcoming debts & credit card bills within 7 days
  const [ty, tm, td] = safeTodayStr.split('-').map((n) => parseInt(n, 10));
  const todayLocal = new Date(ty, (tm || 1) - 1, td || 1);
  const dueSoonDebts: Array<{ name: string; amount: number; daysLeft: number }> = [];

  for (const d of debts) {
    if (!d || d.balance <= 0) continue;
    let daysLeft: number | null = null;
    if (d.dueDate) {
      const dueStr = normalizeLedgerDateYYYYMMDD(d.dueDate);
      if (dueStr) {
        const [dy, dmo, dda] = dueStr.split('-').map((n) => parseInt(n, 10));
        const dueDt = new Date(dy, (dmo || 1) - 1, dda || 1);
        daysLeft = Math.ceil((dueDt.getTime() - todayLocal.getTime()) / (1000 * 60 * 60 * 24));
      }
    } else if (d.dueDay && d.dueDay >= 1 && d.dueDay <= 31) {
      let targetDt = new Date(todayLocal.getFullYear(), todayLocal.getMonth(), d.dueDay);
      if (d.dueDay < todayLocal.getDate()) {
        targetDt = new Date(todayLocal.getFullYear(), todayLocal.getMonth() + 1, d.dueDay);
      }
      daysLeft = Math.ceil((targetDt.getTime() - todayLocal.getTime()) / (1000 * 60 * 60 * 24));
    }
    if (daysLeft !== null && daysLeft <= 7) {
      dueSoonDebts.push({
        name: d.name,
        amount: d.minPayment > 0 ? Math.min(d.minPayment, d.balance) : d.balance,
        daysLeft,
      });
    }
  }

  for (const acc of getCreditAccounts(accounts)) {
    const bill = getAccountCreditBill(acc);
    if (bill <= 0 || !acc.dueDay) continue;
    let targetDt = new Date(todayLocal.getFullYear(), todayLocal.getMonth(), acc.dueDay);
    if (acc.dueDay < todayLocal.getDate()) {
      targetDt = new Date(todayLocal.getFullYear(), todayLocal.getMonth() + 1, acc.dueDay);
    }
    const daysLeft = Math.ceil((targetDt.getTime() - todayLocal.getTime()) / (1000 * 60 * 60 * 24));
    if (daysLeft <= 7) {
      dueSoonDebts.push({
        name: acc.name,
        amount: acc.minPayment && acc.minPayment > 0 ? Math.min(acc.minPayment, bill) : bill,
        daysLeft,
      });
    }
  }
  dueSoonDebts.sort((a, b) => a.daysLeft - b.daysLeft);

  const liquidCash = calculateTotalLiquidCash(accounts);
  const emergencyBalance = calculateTotalEmergencyFund(emergencyTransactions);
  const totalInvestments = calculateTotalInvestments(investments);
  const monthlyDebtService = calculateMonthlyDebtService(accounts, debts);
  const latestPriorIncome =
    Array.from(priorMonthIncomeTotals.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map((e) => e[1])
      .find((v) => v > 0) || 0;
  const effectiveMonthlyIncomeForDti =
    monthOperatingIncome > 0 ? monthOperatingIncome : latestPriorIncome;
  const dtiRatioPct =
    effectiveMonthlyIncomeForDti > 0
      ? (monthlyDebtService / effectiveMonthlyIncomeForDti) * 100
      : monthlyDebtService > 0
      ? 100
      : 0;

  const anomalyCount =
    overBudgets.length +
    (weekDeltaPct >= 25 && weekDeltaAmount >= 250000 ? 1 : 0) +
    (largestWeekTx && largestWeekTx.amount >= 1000000 ? 1 : 0);

  type CandidatePriority = Omit<WeeklyFinancialPriorityItem, 'rank'>;
  const candidates: CandidatePriority[] = [];

  // 1. Over-budget / near-budget priority
  if (overBudgets.length > 0) {
    const topOver = overBudgets[0];
    candidates.push({
      id: 'prio-budget-over',
      severity: 'high',
      urgencyLabel: 'Mendesak',
      categoryLabel: 'Kendali Anggaran',
      title: `Rem Pengeluaran ${topOver.category}`,
      metricSummary: `Over ${formatCurrency(topOver.overAmt)} (${Math.round(topOver.pct)}%)`,
      description: `Realisasi kategori ${topOver.category} bulan ini mencapai ${formatCurrency(topOver.actual)} dari batas ${formatCurrency(topOver.limit)}. Hentikan belanja non-esensial di pos ini hingga akhir bulan.`,
      actionLabel: 'Tinjau Anggaran',
      targetTab: 'budget',
      urgencyScore: 96,
    });
  } else if (nearBudgets.length > 0) {
    const topNear = nearBudgets[0];
    candidates.push({
      id: 'prio-budget-near',
      severity: 'medium',
      urgencyLabel: 'Perlu Perhatian',
      categoryLabel: 'Kendali Anggaran',
      title: `Jaga Sisa Limit ${topNear.category}`,
      metricSummary: `Sisa ${formatCurrency(topNear.remaining)} (${Math.round(topNear.pct)}% terpakai)`,
      description: `Anggaran ${topNear.category} sudah terpakai ${Math.round(topNear.pct)}%. Batasi pengeluaran minggu ini agar tidak melampaui plafon ${formatCurrency(topNear.limit)}.`,
      actionLabel: 'Pantau Anggaran',
      targetTab: 'budget',
      urgencyScore: 76,
    });
  }

  // 2. Debt due soon or high DTI priority
  if (dueSoonDebts.length > 0) {
    const topDue = dueSoonDebts[0];
    const isCritical = topDue.daysLeft <= 3;
    const duePhrase =
      topDue.daysLeft < 0
        ? `terlewat ${Math.abs(topDue.daysLeft)} hari`
        : topDue.daysLeft === 0
        ? 'jatuh tempo hari ini'
        : `dalam ${topDue.daysLeft} hari`;
    candidates.push({
      id: 'prio-debt-due',
      severity: isCritical ? 'high' : 'medium',
      urgencyLabel: isCritical ? 'Mendesak' : 'Perlu Perhatian',
      categoryLabel: 'Kewajiban & Jatuh Tempo',
      title: `Siapkan Tagihan ${topDue.name}`,
      metricSummary: `${formatCurrency(topDue.amount)} · ${topDue.daysLeft <= 0 ? 'Segera Bayar' : `${topDue.daysLeft} hari lagi`}`,
      description: `Pembayaran ${topDue.name} ${duePhrase}. Pastikan saldo kas likuid (${formatCurrency(liquidCash)}) mencukupi untuk menghindari denda keterlambatan.`,
      actionLabel: 'Kelola Utang',
      targetTab: 'debts',
      urgencyScore: isCritical ? 94 : 79,
    });
  } else if (dtiRatioPct > 30) {
    candidates.push({
      id: 'prio-dti-high',
      severity: dtiRatioPct > 40 ? 'high' : 'medium',
      urgencyLabel: dtiRatioPct > 40 ? 'Mendesak' : 'Perlu Perhatian',
      categoryLabel: 'Rasio Beban Utang',
      title: 'Tekan Rasio Cicilan Utang (DTI)',
      metricSummary: `${dtiRatioPct.toFixed(1)}% dari pemasukan`,
      description: `Kewajiban cicilan bulanan (${formatCurrency(monthlyDebtService)}) melampaui batas aman CFP 30%. Prioritaskan pelunasan utang berbunga tertinggi terlebih dahulu.`,
      actionLabel: 'Simulasi Pelunasan',
      targetTab: 'debts',
      urgencyScore: dtiRatioPct > 40 ? 88 : 78,
    });
  }

  // 3. Weekly spending trend spike priority
  if (thisWeekExpense > prevWeekExpense && weekDeltaAmount >= 100000 && (weekDeltaPct >= 12 || prevWeekExpense === 0)) {
    const spikeNote = topSpikeCategory
      ? ` Lonjakan terbesar berasal dari pos ${topSpikeCategory.category} (${formatCurrency(topSpikeCategory.thisAmt)}).`
      : '';
    const isHighSpike = weekDeltaPct >= 30 || weekDeltaAmount >= 750000;
    candidates.push({
      id: 'prio-weekly-spike',
      severity: isHighSpike ? 'high' : 'medium',
      urgencyLabel: isHighSpike ? 'Mendesak' : 'Perlu Perhatian',
      categoryLabel: 'Tren Transaksi 7 Hari',
      title: topSpikeCategory
        ? `Kendalikan Lonjakan ${topSpikeCategory.category}`
        : 'Rem Laju Pengeluaran Minggu Ini',
      metricSummary: `+${formatCurrency(weekDeltaAmount)} (${prevWeekExpense > 0 ? `+${weekDeltaPct.toFixed(0)}%` : 'Minggu Aktif'})`,
      description: `Pengeluaran 7 hari terakhir mencapai ${formatCurrency(thisWeekExpense)}, naik dibanding minggu sebelumnya (${formatCurrency(prevWeekExpense)}).${spikeNote}`,
      actionLabel: 'Cek Mutasi',
      targetTab: 'transactions',
      urgencyScore: isHighSpike ? 89 : 74,
    });
  }

  // 4. Current month cashflow deficit priority
  if (monthOperatingExpense > monthOperatingIncome && monthOperatingExpense > 0) {
    const deficit = monthOperatingExpense - monthOperatingIncome;
    candidates.push({
      id: 'prio-cashflow-deficit',
      severity: 'high',
      urgencyLabel: 'Mendesak',
      categoryLabel: 'Arus Kas Operasional',
      title: 'Tutup Defisit Arus Kas Bulan Ini',
      metricSummary: `Defisit ${formatCurrency(deficit)}`,
      description: `Pengeluaran operasional bulan berjalan (${formatCurrency(monthOperatingExpense)}) melampaui pemasukan (${formatCurrency(monthOperatingIncome)}). Tunda pembelian sekunder hingga arus kas kembali surplus.`,
      actionLabel: 'Buka Laporan',
      targetTab: 'reports',
      urgencyScore: 91,
    });
  }

  // 5. Emergency fund coverage priority (respect configured profile target if set)
  const configuredStabilityMult =
    emergencyConfig?.jobStability === 'high'
      ? 3
      : emergencyConfig?.jobStability === 'low'
      ? 9
      : 6;
  const configuredTargetMonths =
    emergencyConfig && (emergencyConfig.monthlyExpense || 0) > 0
      ? configuredStabilityMult + Math.max(0, Math.min(10, Math.round(emergencyConfig.dependents || 0)))
      : 3;
  const baselineMonthlyExpense =
    emergencyConfig && (emergencyConfig.monthlyExpense || 0) > 0
      ? emergencyConfig.monthlyExpense
      : Math.max(monthOperatingExpense, thisWeekExpense * 4, 2500000);
  const targetEmergency = Math.max(5000000, baselineMonthlyExpense * configuredTargetMonths);
  if (emergencyBalance < targetEmergency) {
    const coverageMonths = baselineMonthlyExpense > 0 ? emergencyBalance / baselineMonthlyExpense : 0;
    const gap = targetEmergency - emergencyBalance;
    const isVeryLow = coverageMonths < configuredTargetMonths * 0.5;
    candidates.push({
      id: 'prio-emergency-gap',
      severity: isVeryLow ? 'high' : 'medium',
      urgencyLabel: isVeryLow ? 'Mendesak' : 'Perlu Perhatian',
      categoryLabel: 'Ketahanan Dana Darurat',
      title: 'Perkuat Cadangan Dana Darurat',
      metricSummary: `${coverageMonths.toFixed(1)} bln (Target ${configuredTargetMonths} bln)`,
      description: `Saldo dana darurat saat ini ${formatCurrency(emergencyBalance)}, masih butuh ${formatCurrency(gap)} untuk menutup target ${configuredTargetMonths} bulan pengeluaran aman.`,
      actionLabel: 'Isi Dana Darurat',
      targetTab: 'emergency-fund',
      urgencyScore: isVeryLow ? 84 : 69,
    });
  }

  // 6. Idle cash optimization priority (only when emergency fund meets target & DTI is safe <= 30%)
  if (
    liquidCash > 10000000 &&
    totalInvestments < liquidCash * 0.25 &&
    emergencyBalance >= targetEmergency &&
    dtiRatioPct <= 30
  ) {
    const suggestedAlloc = Math.round(liquidCash * 0.2);
    candidates.push({
      id: 'prio-idle-cash',
      severity: 'medium',
      urgencyLabel: 'Perlu Perhatian',
      categoryLabel: 'Optimalisasi Aset',
      title: 'Alokasikan Kas Menganggur',
      metricSummary: `Kas ${formatCurrency(liquidCash)} · Inv. ${formatCurrency(totalInvestments)}`,
      description: `Porsi dana likuid cukup besar dibanding portofolio investasi. Pertimbangkan mengalihkan sekitar ${formatCurrency(suggestedAlloc)} ke instrumen produktif agar tidak tergerus inflasi.`,
      actionLabel: 'Kelola Portofolio',
      targetTab: 'investments',
      urgencyScore: 60,
    });
  }

  // 7. Positive / maintenance fallbacks so there are always 3 well-grounded priorities
  if (thisWeekExpense <= prevWeekExpense) {
    const savedVsPrev = Math.max(0, prevWeekExpense - thisWeekExpense);
    candidates.push({
      id: 'prio-weekly-disciplined',
      severity: 'positive',
      urgencyLabel: 'Terkendali',
      categoryLabel: 'Tren Transaksi 7 Hari',
      title:
        thisWeekTxCount === 0
          ? 'Catat Transaksi Rutin Minggu Ini'
          : 'Pertahankan Efisiensi Mingguan',
      metricSummary:
        thisWeekTxCount === 0
          ? '0 transaksi 7 hari terakhir'
          : savedVsPrev > 0
          ? `Hemat ${formatCurrency(savedVsPrev)} vs minggu lalu`
          : `${formatCurrency(thisWeekExpense)} (Stabil)`,
      description:
        thisWeekTxCount === 0
          ? 'Belum ada transaksi tercatat dalam 7 hari terakhir. Pastikan seluruh mutasi harian dicatat agar proyeksi arus kas tetap akurat.'
          : `Total pengeluaran 7 hari terakhir (${formatCurrency(thisWeekExpense)}) lebih terkendali dibanding minggu sebelumnya (${formatCurrency(prevWeekExpense)}).`,
      actionLabel: 'Lihat Transaksi',
      targetTab: 'transactions',
      urgencyScore: 48,
    });
  }

  const monthSurplus = monthOperatingIncome - monthOperatingExpense - monthlyDebtService;
  if (monthSurplus > 0) {
    const allocTarget = Math.round(monthSurplus * 0.3);
    candidates.push({
      id: 'prio-surplus-invest',
      severity: 'positive',
      urgencyLabel: 'Terkendali',
      categoryLabel: 'Alokasi Surplus',
      title: 'Kunci Surplus Bulan Ini ke Investasi',
      metricSummary: `Surplus ${formatCurrency(monthSurplus)}`,
      description: `Arus kas operasional setelah cicilan bulan ini mencatat surplus bersih ${formatCurrency(monthSurplus)}. Sisihkan sekitar ${formatCurrency(allocTarget)} sebelum terpakai konsumsi.`,
      actionLabel: 'Tambah Investasi',
      targetTab: 'investments',
      urgencyScore: 44,
    });
  }

  candidates.push({
    id: 'prio-review-reports',
    severity: 'positive',
    urgencyLabel: 'Terkendali',
    categoryLabel: 'Evaluasi Berkala',
    title: 'Tinjau Neraca & Laba-Rugi Bulanan',
    metricSummary: `${thisWeekTxCount} transaksi minggu ini`,
    description: topCategoryThisWeek
      ? `Pos pengeluaran terbesar minggu ini adalah ${topCategoryThisWeek} (${formatCurrency(topCategoryAmount)}). Pastikan pencatatan pos dan saldo akun sudah rekonsiliasi rapi.`
      : 'Lakukan peninjauan rutin pada laporan neraca dan laba-rugi untuk memastikan seluruh saldo rekening serta aset tetap sinkron.',
    actionLabel: 'Buka Laporan',
    targetTab: 'reports',
    urgencyScore: 35,
  });

  // Deduplicate by id & sort descending by urgencyScore, pick top 3
  const uniqueMap = new Map<string, CandidatePriority>();
  for (const c of candidates) {
    if (!uniqueMap.has(c.id)) uniqueMap.set(c.id, c);
  }

  const sortedTop3 = Array.from(uniqueMap.values())
    .sort((a, b) => b.urgencyScore - a.urgencyScore)
    .slice(0, 3)
    .map((item, idx) => ({
      ...item,
      rank: (idx + 1) as 1 | 2 | 3,
    }));

  const highCount = sortedTop3.filter((p) => p.severity === 'high').length;
  const mediumCount = sortedTop3.filter((p) => p.severity === 'medium').length;

  let weeklyTrendLabel: 'Terkendali' | 'Perlu Penyesuaian' | 'Waspada Lonjakan' = 'Terkendali';
  let weeklyTrendSeverity: WeeklyPrioritySeverity = 'positive';
  let weeklyTrendScore = 'Disiplin & Terkendali';

  if (highCount >= 2 || (highCount === 1 && weekDeltaPct >= 25 && weekDeltaAmount >= 250000)) {
    weeklyTrendLabel = 'Waspada Lonjakan';
    weeklyTrendSeverity = 'high';
    weeklyTrendScore = 'Butuh Tindakan Segera';
  } else if (highCount === 1 || mediumCount >= 2) {
    weeklyTrendLabel = 'Perlu Penyesuaian';
    weeklyTrendSeverity = 'medium';
    weeklyTrendScore = 'Perlu Pengendalian';
  }

  return {
    priorities: sortedTop3,
    thisWeekExpense,
    prevWeekExpense,
    weekDeltaAmount,
    weekDeltaPct,
    thisWeekIncome,
    thisWeekTxCount,
    prevWeekTxCount,
    topCategoryThisWeek,
    topCategoryAmount,
    anomalyCount,
    weekRangeLabel,
    weeklyTrendLabel,
    weeklyTrendSeverity,
    weeklyTrendScore,
  };
}
