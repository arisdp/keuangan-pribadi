import { formatterIDR } from './formatters';

export type PriorityActionKind =
  | 'upcoming_payment'
  | 'budget_alert'
  | 'velocity_7d'
  | 'spending_anomaly';

export type PriorityActionSeverity = 'critical' | 'warning' | 'info';

export interface UpcomingPaymentSummaryInput {
  id: string;
  name: string;
  type: string;
  amount: number;
  daysLeft: number;
}

export interface BudgetAlertSummaryInput {
  category: string;
  limit: number;
  spent: number;
  percentage: number;
}

export interface VelocityAlertSummaryInput {
  category: string;
  recent7dCount: number;
  historicalWeeklyAvgCount: number;
  recent7dTotalAmount: number;
  frequencyMultiplier: number;
}

export interface SpendingAnomalySummaryInput {
  category: string;
  currentMonthAmount: number;
  historicalAverage: number;
  deviationPercent: number;
}

export interface DashboardPriorityAction {
  id: string;
  kind: PriorityActionKind;
  severity: PriorityActionSeverity;
  title: string;
  detail: string;
  amountLabel?: string;
  actionLabel: string;
  targetTab: 'debts' | 'budget' | 'ai-analysis';
  category?: string;
  dismissGroup?: 'velocity_7d' | 'spending_anomaly';
}

export interface BuildDashboardPriorityActionsInput {
  upcomingPayments: UpcomingPaymentSummaryInput[];
  budgetAlerts: BudgetAlertSummaryInput[];
  velocityAlerts?: VelocityAlertSummaryInput[];
  spendingAnomalies?: SpendingAnomalySummaryInput[];
  formatAmount?: (value: number) => string;
}

const SEVERITY_RANK: Record<PriorityActionSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const KIND_RANK: Record<PriorityActionKind, number> = {
  upcoming_payment: 0,
  budget_alert: 1,
  velocity_7d: 2,
  spending_anomaly: 3,
};

export function buildDashboardPriorityActions(
  input: BuildDashboardPriorityActionsInput
): DashboardPriorityAction[] {
  const fmt = input.formatAmount || ((v: number) => formatterIDR.format(v));
  const items: Array<DashboardPriorityAction & { _sortWeight: number }> = [];

  for (const payment of input.upcomingPayments) {
    const isCritical = payment.daysLeft <= 1;
    const duePhrase =
      payment.daysLeft < 0
        ? `Terlewat ${Math.abs(payment.daysLeft)} hari`
        : payment.daysLeft === 0
          ? 'Jatuh tempo hari ini'
          : `Jatuh tempo ${payment.daysLeft} hari lagi`;

    items.push({
      id: `pay-${payment.type}-${payment.id}`,
      kind: 'upcoming_payment',
      severity: isCritical ? 'critical' : 'warning',
      title: `Tagihan ${payment.name}`,
      detail: `${duePhrase} · ${fmt(payment.amount)}`,
      amountLabel: fmt(payment.amount),
      actionLabel: 'Bayar',
      targetTab: 'debts',
      _sortWeight: -payment.daysLeft * 100000 + payment.amount,
    });
  }

  for (const alert of input.budgetAlerts) {
    const isOver = alert.percentage >= 100;
    const delta = alert.limit - alert.spent;
    const detail = isOver
      ? `Terpakai ${alert.percentage}% · Melebihi ${fmt(Math.abs(delta))}`
      : `Terpakai ${alert.percentage}% · Sisa ${fmt(Math.max(0, delta))}`;

    items.push({
      id: `budget-${alert.category}`,
      kind: 'budget_alert',
      severity: isOver ? 'critical' : 'warning',
      title: `Anggaran ${alert.category}`,
      detail,
      amountLabel: `${alert.percentage}%`,
      actionLabel: 'Atur Anggaran',
      targetTab: 'budget',
      category: alert.category,
      _sortWeight: alert.percentage * 1000,
    });
  }

  for (const vel of input.velocityAlerts || []) {
    items.push({
      id: `vel-${vel.category}`,
      kind: 'velocity_7d',
      severity: vel.frequencyMultiplier >= 2.5 ? 'warning' : 'info',
      title: `Frekuensi ${vel.category} melonjak`,
      detail: `${vel.recent7dCount}x dalam 7 hari (${vel.frequencyMultiplier.toFixed(1)}x biasa) · ${fmt(vel.recent7dTotalAmount)}`,
      amountLabel: `${vel.recent7dCount}x/7hr`,
      actionLabel: 'Cek Transaksi',
      targetTab: 'ai-analysis',
      category: vel.category,
      dismissGroup: 'velocity_7d',
      _sortWeight: vel.recent7dTotalAmount,
    });
  }

  for (const anomaly of input.spendingAnomalies || []) {
    items.push({
      id: `anom-${anomaly.category}`,
      kind: 'spending_anomaly',
      severity: anomaly.deviationPercent >= 60 ? 'warning' : 'info',
      title: `Pengeluaran ${anomaly.category} di atas pola 3 bulan`,
      detail: `+${Math.round(anomaly.deviationPercent)}% vs rata-rata ${fmt(anomaly.historicalAverage)} · Bulan ini ${fmt(anomaly.currentMonthAmount)}`,
      amountLabel: `+${Math.round(anomaly.deviationPercent)}%`,
      actionLabel: 'Tinjau',
      targetTab: 'ai-analysis',
      category: anomaly.category,
      dismissGroup: 'spending_anomaly',
      _sortWeight: anomaly.deviationPercent * 1000,
    });
  }

  return items
    .sort((a, b) => {
      const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
      if (sevDiff !== 0) return sevDiff;
      const kindDiff = KIND_RANK[a.kind] - KIND_RANK[b.kind];
      if (kindDiff !== 0) return kindDiff;
      return b._sortWeight - a._sortWeight;
    })
    .map(({ _sortWeight: _ignored, ...rest }) => rest);
}
