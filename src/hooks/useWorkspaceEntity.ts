import { useMemo, useState } from 'react';
import { Account, Transaction, WorkspaceEntityId, WorkspaceRole } from '../types';
import {
  auditCrossEntityLeakage,
  canRolePerformAction,
  filterRecordsByEntity,
  WorkspacePermissionAction,
} from '../utils/workspaceEntityEngine';
import { auditInlineBase64ReceiptBloat } from '../utils/receiptStorageAdapter';

export type EntityFilterScope = 'all' | WorkspaceEntityId;

const ENTITY_STORAGE_KEY = 'nw_active_entity_scope';

export function useWorkspaceEntity(params: {
  transactions: Transaction[];
  accounts: Account[];
  role?: WorkspaceRole;
}) {
  const { transactions, accounts, role = 'owner' } = params;

  const [entityScope, setEntityScopeState] = useState<EntityFilterScope>(() => {
    try {
      const saved = window.localStorage.getItem(ENTITY_STORAGE_KEY);
      if (saved === 'personal' || saved === 'business' || saved === 'all') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'all';
  });

  const setEntityScope = (next: EntityFilterScope) => {
    setEntityScopeState(next);
    try {
      window.localStorage.setItem(ENTITY_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  };

  const scopedTransactions = useMemo(
    () =>
      entityScope === 'all'
        ? transactions
        : filterRecordsByEntity(transactions, entityScope),
    [transactions, entityScope]
  );

  const scopedAccounts = useMemo(
    () =>
      entityScope === 'all'
        ? accounts
        : filterRecordsByEntity(accounts as Array<Account & { entityId?: WorkspaceEntityId }>, entityScope),
    [accounts, entityScope]
  );

  const crossEntityLeakageIssues = useMemo(
    () =>
      auditCrossEntityLeakage(
        transactions,
        accounts as Array<Account & { entityId?: WorkspaceEntityId }>
      ),
    [transactions, accounts]
  );

  const receiptBloatReport = useMemo(
    () => auditInlineBase64ReceiptBloat(transactions),
    [transactions]
  );

  const canPerform = (action: WorkspacePermissionAction) => canRolePerformAction(role, action);

  return {
    entityScope,
    setEntityScope,
    scopedTransactions,
    scopedAccounts,
    crossEntityLeakageIssues,
    receiptBloatReport,
    canPerform,
    role,
  };
}
