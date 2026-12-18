import { WorkspaceRole } from '../types';

export type WorkspacePermissionAction =
  | 'read'
  | 'write_transaction'
  | 'manage_master'
  | 'close_period'
  | 'reopen_period'
  | 'export_audit'
  | 'delete_account';

/**
 * Permission matrix for Personal Finance access roles:
 * - owner: Pemilik utama pembukuan pribadi (akses penuh)
 * - finance: Pengelola keuangan keluarga / pasangan (dapat mencatat & tutup buku, tidak dapat membuka ulang periode atau hapus akun)
 * - auditor: Peninjau / perencana keuangan / konsultan pajak pribadi (hanya-baca & ekspor)
 */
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
