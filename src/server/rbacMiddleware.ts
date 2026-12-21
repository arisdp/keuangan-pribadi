import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { users } from '../db/schema';
import type { WorkspaceRole } from '../types';
import {
  canRolePerformAction,
  WorkspacePermissionAction,
} from '../utils/workspaceEntityEngine';

export function normalizeWorkspaceRole(raw: unknown): WorkspaceRole {
  if (raw === 'auditor' || raw === 'finance' || raw === 'owner') {
    return raw;
  }
  return 'owner';
}

export function isSchemaMigrationEndpointAllowed(): boolean {
  return process.env.ALLOW_SCHEMA_MIGRATION_ENDPOINT === 'true';
}

/**
 * Resolves the authoritative workspace role from PostgreSQL `users.role`
 * (never trusts client-supplied role fields in request body/headers).
 */
export async function resolveUserWorkspaceRole(userId: string): Promise<WorkspaceRole> {
  const rows = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return normalizeWorkspaceRole(rows[0]?.role);
}

export interface WorkspaceAuthenticatedRequest extends Request {
  userId?: string;
  workspaceRole?: WorkspaceRole;
}

/**
 * Factory for Express RBAC middleware enforcing server-side role permissions.
 * Accepts an optional `roleResolver` for dependency injection in HTTP integration tests.
 */
export function createRequireWorkspacePermission(
  action: WorkspacePermissionAction,
  roleResolver: (userId: string) => Promise<WorkspaceRole> = resolveUserWorkspaceRole
) {
  return async (req: WorkspaceAuthenticatedRequest, res: Response, next: NextFunction) => {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({
        error: 'Sesi login Anda diperlukan untuk mengakses fitur ini.',
        code: 'AUTH_SESSION_REQUIRED',
      });
    }

    try {
      const role = await roleResolver(userId);
      req.workspaceRole = role;

      if (!canRolePerformAction(role, action)) {
        return res.status(403).json({
          error:
            role === 'auditor'
              ? 'Akses ditolak: akun Anda berstatus Auditor (hanya-baca) dan tidak diizinkan mengubah atau menghapus data.'
              : `Akses ditolak: peran "${role}" tidak memiliki izin untuk aksi "${action}".`,
          code: 'FORBIDDEN_ROLE',
          role,
          requiredAction: action,
        });
      }

      return next();
    } catch {
      return res.status(500).json({
        error: 'Gagal memverifikasi hak akses ruang kerja.',
        code: 'RBAC_CHECK_FAILED',
      });
    }
  };
}
