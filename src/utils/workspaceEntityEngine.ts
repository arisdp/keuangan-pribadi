import { Account, Transaction, WorkspaceEntityId, WorkspaceRole } from '../types';

export type WorkspacePermissionAction =
  | 'read'
  | 'write_transaction'
  | 'manage_master'
  | 'close_period'
  | 'reopen_period'
  | 'export_audit'
  | 'delete_account';

const ROLE_PERMISSION_MATRIX: Record<WorkspaceRole, ReadonlySet<WorkspacePermissionAction>> = {
  owner: new Set<WorkspacePermissionAction>([
    'read',
    'write_transaction',
    'manage_master',
    'close_period',
    'reopen_period',
    'export_audit',
    'delete_account',
  ]),
  finance: new Set<WorkspacePermissionAction>([
    'read',
    'write_transaction',
    'manage_master',
    'close_period',
    'export_audit',
  ]),
  auditor: new Set<WorkspacePermissionAction>(['read', 'export_audit']),
};

export function canRolePerformAction(
  role: WorkspaceRole | undefined,
  action: WorkspacePermissionAction
): boolean {
  const effectiveRole: WorkspaceRole = role || 'owner';
  return ROLE_PERMISSION_MATRIX[effectiveRole]?.has(action) ?? false;
}

export function resolveRecordEntityId(record?: { entityId?: WorkspaceEntityId }): WorkspaceEntityId {
  return record?.entityId === 'business' ? 'business' : 'personal';
}

export function filterRecordsByEntity<T extends { entityId?: WorkspaceEntityId }>(
  records: T[],
  entityId: WorkspaceEntityId
): T[] {
  return (records || []).filter((item) => resolveRecordEntityId(item) === entityId);
}

export interface CrossEntityLeakageIssue {
  transactionId: string;
  transactionEntityId: WorkspaceEntityId;
  accountId: string;
  accountEntityId: WorkspaceEntityId;
  reason: string;
}

/**
 * PSAK Economic Entity Guard: detects transactions whose entityId (personal vs business)
 * does not match the entityId of the account they post into.
 */
export function auditCrossEntityLeakage(
  transactions: Transaction[],
  accounts: Array<Account & { entityId?: WorkspaceEntityId }>
): CrossEntityLeakageIssue[] {
  const accMap = new Map(accounts.map((a) => [a.id, resolveRecordEntityId(a)]));
  const issues: CrossEntityLeakageIssue[] = [];

  for (const tx of transactions || []) {
    const accEntity = accMap.get(tx.accountId);
    if (!accEntity) continue;
    const txEntity = resolveRecordEntityId(tx);
    if (txEntity !== accEntity) {
      issues.push({
        transactionId: tx.id,
        transactionEntityId: txEntity,
        accountId: tx.accountId,
        accountEntityId: accEntity,
        reason: `Transaksi entitas "${txEntity}" tercatat pada rekening entitas "${accEntity}". Pisahkan pencatatan agar Neraca Pribadi dan Usaha tidak tercampur.`,
      });
    }
  }

  return issues;
}
