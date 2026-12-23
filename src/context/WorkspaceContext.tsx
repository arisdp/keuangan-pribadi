import React, { createContext, useContext } from 'react';
import type {
  Account,
  AppUiMode,
  CategoryBudget,
  Debt,
  EmergencyFundConfig,
  EmergencyFundTransaction,
  FixedAsset,
  InvestmentAsset,
  InvestmentGoal,
  RecurringTransaction,
  SavingsGoal,
  Transaction,
  User,
  WorkspaceRole,
} from '../types';
import type { WorkspacePermissionAction } from '../utils/workspaceEntityEngine';
import type { CategoryNode } from '../categoryHierarchy';
import type { MasterReferenceCatalog } from '../utils/masterReferenceCatalog';

export type WorkspaceTabId =
  | 'dashboard'
  | 'transactions'
  | 'accounts'
  | 'budget'
  | 'emergency-fund'
  | 'debts'
  | 'investments'
  | 'master-categories'
  | 'reports'
  | 'ai-analysis';

export interface WorkspaceDataContextValue {
  currentUser: User | null;
  userRole: WorkspaceRole;
  canPerform: (action: WorkspacePermissionAction) => boolean;
  activeTab: string;
  uiMode: AppUiMode;
  accounts: Account[];
  transactions: Transaction[];
  budgets: CategoryBudget[];
  debts: Debt[];
  investments: InvestmentAsset[];
  fixedAssets: FixedAsset[];
  emergencyConfig: EmergencyFundConfig;
  emergencyTransactions: EmergencyFundTransaction[];
  recurringTransactions: RecurringTransaction[];
  savingsGoals: SavingsGoal[];
  investmentGoals: InvestmentGoal[];
  masterCategories: CategoryNode[];
  referenceCatalog: MasterReferenceCatalog;
  fxRates: Record<string, number>;
  formatterIDR: Intl.NumberFormat;
}

export interface WorkspaceActionsContextValue {
  setActiveTab: (tab: WorkspaceTabId) => void;
  openReport: (reportId: string) => void;
  openQuickAdd: () => void;
  openIntegrityModal: () => void;
  openBackupModal: () => void;
  openSecurityModal: () => void;
  changeUiMode: (mode: AppUiMode) => void;
}

export const WorkspaceDataContext = createContext<WorkspaceDataContextValue | null>(null);
export const WorkspaceActionsContext = createContext<WorkspaceActionsContextValue | null>(null);

export interface WorkspaceProviderProps {
  data: WorkspaceDataContextValue;
  actions: WorkspaceActionsContextValue;
  children?: React.ReactNode;
}

export const WorkspaceProvider: React.FC<WorkspaceProviderProps> = ({
  data,
  actions,
  children,
}) => {
  return (
    <WorkspaceDataContext.Provider value={data}>
      <WorkspaceActionsContext.Provider value={actions}>
        {children}
      </WorkspaceActionsContext.Provider>
    </WorkspaceDataContext.Provider>
  );
};

export function useOptionalWorkspaceData(): WorkspaceDataContextValue | null {
  return useContext(WorkspaceDataContext);
}

export function useOptionalWorkspaceActions(): WorkspaceActionsContextValue | null {
  return useContext(WorkspaceActionsContext);
}

export function useWorkspaceData(): WorkspaceDataContextValue {
  const ctx = useContext(WorkspaceDataContext);
  if (!ctx) {
    throw new Error('useWorkspaceData harus dipanggil di dalam WorkspaceProvider.');
  }
  return ctx;
}

export function useWorkspaceActions(): WorkspaceActionsContextValue {
  const ctx = useContext(WorkspaceActionsContext);
  if (!ctx) {
    throw new Error('useWorkspaceActions harus dipanggil di dalam WorkspaceProvider.');
  }
  return ctx;
}
