import { DEFAULT_CATEGORY_HIERARCHY } from '../categoryHierarchy';
import { syncKprDebtsToFixedAssets } from './accountingEngine';
import { DEFAULT_KPR_COA_MAPPING, DEFAULT_KPR_PRESETS } from './kprPresets';
import { DEFAULT_MASTER_REFERENCE_CATALOG } from './masterReferenceCatalog';
import {
  DEFAULT_INVESTMENT_GOALS,
  getDefaultCleanStarterData,
} from './starterWorkspaceDefaults';

/**
 * Lazily constructs starter data for brand-new accounts.
 * Sample fixtures (`initialData.ts`) are dynamically imported only when requested so
 * regular authenticated sessions never download sample datasets in the main bundle.
 */
export async function buildStarterWorkspacePackage(
  pendingSeed: 'sample' | 'empty'
): Promise<Record<string, unknown>> {
  if (pendingSeed === 'sample') {
    const sample = await import('../initialData');
    return {
      transactions: sample.INITIAL_TRANSACTIONS,
      accounts: sample.INITIAL_ACCOUNTS,
      budgets: sample.INITIAL_BUDGETS,
      debts: sample.INITIAL_DEBTS,
      investments: sample.INITIAL_INVESTMENTS,
      fixedAssets: syncKprDebtsToFixedAssets([], sample.INITIAL_DEBTS),
      recurringTransactions: sample.INITIAL_RECURRING_TRANSACTIONS,
      savingsGoals: [
        {
          id: 'goal-1',
          title: 'Dana Liburan Akhir Tahun',
          targetAmount: 15000000,
          currentAmount: 6500000,
          targetDate: '2026-12-25',
          category: 'Liburan',
          notes: 'Target menabung bulanan Rp 1.500.000',
        },
        {
          id: 'goal-2',
          title: 'DP Rumah Impian',
          targetAmount: 100000000,
          currentAmount: 42000000,
          targetDate: '2028-06-01',
          category: 'Rumah',
          notes: 'Alokasi dari bonus tahunan & simpanan rutin',
        },
      ],
      emergencyConfig: sample.INITIAL_EMERGENCY_CONFIG,
      emergencyTransactions: sample.INITIAL_EMERGENCY_TXS,
      masterCategories: DEFAULT_CATEGORY_HIERARCHY,
      kprPresets: DEFAULT_KPR_PRESETS,
      kprCoaMapping: DEFAULT_KPR_COA_MAPPING,
      masterChangeLogs: [],
      investmentGoals: DEFAULT_INVESTMENT_GOALS,
      referenceCatalog: DEFAULT_MASTER_REFERENCE_CATALOG,
    };
  }

  const { cleanAccounts, cleanBudgets, cleanEmergencyConfig } = getDefaultCleanStarterData();
  return {
    transactions: [],
    accounts: cleanAccounts,
    budgets: cleanBudgets,
    debts: [],
    investments: [],
    fixedAssets: [],
    recurringTransactions: [],
    savingsGoals: [],
    emergencyConfig: cleanEmergencyConfig,
    emergencyTransactions: [],
    masterCategories: DEFAULT_CATEGORY_HIERARCHY,
    kprPresets: DEFAULT_KPR_PRESETS,
    kprCoaMapping: DEFAULT_KPR_COA_MAPPING,
    masterChangeLogs: [],
    investmentGoals: [],
    referenceCatalog: DEFAULT_MASTER_REFERENCE_CATALOG,
  };
}
