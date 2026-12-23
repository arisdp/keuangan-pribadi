import type {
  Account,
  CategoryBudget,
  EmergencyFundConfig,
  InvestmentGoal,
} from '../types';

export const DEFAULT_INVESTMENT_GOALS: InvestmentGoal[] = [
  {
    id: 'inv-goal-1',
    title: 'Beli Emas Antam 100 Gram',
    targetAmount: 140000000,
    currentAmount: 95000000,
    targetDate: '2026-12-31',
    category: 'Logam Mulia (Emas)',
    notes: 'Untuk akumulasi portofolio lindung nilai jangka panjang keluarga',
    monthlyContribution: 2500000,
    annualReturnRate: 8,
  },
  {
    id: 'inv-goal-2',
    title: 'Dana Pensiun Mandiri 2030',
    targetAmount: 500000000,
    currentAmount: 220000000,
    targetDate: '2030-08-17',
    category: 'Reksadana',
    notes: 'Target akumulasi Reksadana Saham & Obligasi untuk masa tua',
    monthlyContribution: 3500000,
    annualReturnRate: 11,
  },
  {
    id: 'inv-goal-3',
    title: 'DP Rumah & Properti Pertama',
    targetAmount: 150000000,
    currentAmount: 135000000,
    targetDate: '2026-10-15',
    category: 'Saham',
    notes: 'Alokasi keuntungan deviden saham & capital gain',
    monthlyContribution: 2000000,
    annualReturnRate: 10,
  },
];

export function getDefaultCleanStarterData(): {
  cleanAccounts: Account[];
  cleanBudgets: CategoryBudget[];
  cleanEmergencyConfig: EmergencyFundConfig;
} {
  const cleanAccounts: Account[] = [
    { id: 'acc-1', name: 'Dompet Tunai', type: 'cash', startingBalance: 0, currentBalance: 0 },
    { id: 'acc-2', name: 'Rekening Bank', type: 'bank', startingBalance: 0, currentBalance: 0 },
    {
      id: 'acc-3',
      name: 'Gopay / E-Wallet',
      type: 'e-wallet',
      startingBalance: 0,
      currentBalance: 0,
    },
  ];
  const cleanBudgets: CategoryBudget[] = [
    { category: 'Makanan', type: 'expense', limit: 0 },
    { category: 'Transportasi', type: 'expense', limit: 0 },
    { category: 'Hiburan', type: 'expense', limit: 0 },
    { category: 'Utilitas & Tagihan', type: 'expense', limit: 0 },
    { category: 'Belanja Bulanan', type: 'expense', limit: 0 },
    { category: 'Tabungan Darurat', type: 'saving', limit: 0 },
    { category: 'Investasi Saham', type: 'investment', limit: 0 },
  ];
  const cleanEmergencyConfig: EmergencyFundConfig = {
    jobStability: 'medium',
    dependents: 0,
    monthlyExpense: 0,
  };
  return { cleanAccounts, cleanBudgets, cleanEmergencyConfig };
}
