export const VALID_APP_TABS = [
  'dashboard',
  'transactions',
  'accounts',
  'budget',
  'emergency-fund',
  'investments',
  'debts',
  'reports',
  'ai-analysis',
  'master-categories',
] as const;

export type AppTabId = (typeof VALID_APP_TABS)[number];

export const VALID_REPORT_IDS = [
  'pivot-tree',
  'income-statement',
  'cashflow',
  'balance-sheet',
  'adjusting-entries',
  'monthly-closing',
  'budget-realization',
  'tax-calculator',
  'advanced-analytics',
  'sankey-flow',
  'financial-ratios',
  'ai-reconciliation',
  'integrity-report',
] as const;

export type ReportTabId = (typeof VALID_REPORT_IDS)[number];

const APP_TAB_SET: ReadonlySet<string> = new Set(VALID_APP_TABS);
const REPORT_ID_SET: ReadonlySet<string> = new Set(VALID_REPORT_IDS);

export interface ParsedAppRoute {
  tab: AppTabId;
  reportId: ReportTabId | null;
}

export function isValidAppTab(value: string | null | undefined): value is AppTabId {
  return typeof value === 'string' && APP_TAB_SET.has(value);
}

export function isValidReportId(value: string | null | undefined): value is ReportTabId {
  return typeof value === 'string' && REPORT_ID_SET.has(value);
}

export function parseAppHashRoute(rawHash: string | null | undefined): ParsedAppRoute {
  if (!rawHash || typeof rawHash !== 'string') {
    return { tab: 'dashboard', reportId: null };
  }
  const cleaned = rawHash.replace(/^#\/?/, '').trim().toLowerCase();
  if (!cleaned) {
    return { tab: 'dashboard', reportId: null };
  }
  const [segment0, segment1] = cleaned.split('/').filter(Boolean);
  if (!isValidAppTab(segment0)) {
    return { tab: 'dashboard', reportId: null };
  }
  if (segment0 === 'reports' && isValidReportId(segment1)) {
    return { tab: 'reports', reportId: segment1 };
  }
  return { tab: segment0, reportId: null };
}

export function buildAppHashRoute(tab: string, reportId?: string | null): string {
  const safeTab: AppTabId = isValidAppTab(tab) ? tab : 'dashboard';
  if (safeTab === 'reports' && isValidReportId(reportId)) {
    return `#/reports/${reportId}`;
  }
  return `#/${safeTab}`;
}
