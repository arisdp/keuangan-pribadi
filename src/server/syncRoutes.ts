import express from 'express';
import { db } from '../db';
import { eq } from 'drizzle-orm';
import {
  accounts,
  monthlyClosingStatements,
  transactions,
  userMasterConfigs,
  users,
} from '../db/schema';
import { formatSafeServerError } from '../utils/dbLogger';
import {
  buildClearSessionCookieHeader,
  ensureStrictUserScopedId,
  isSecureRequest,
  validateLockedPeriodIntegrity,
} from './security';
import { ensureTablesExist, withDbRetry } from './schemaMigration';
import { createRequireWorkspacePermission } from './rbacMiddleware';
import { planSelectiveSyncDomains } from './syncDomainPlanner';
import { asRecordArray, getErrorCode } from './payloadValidators';
import {
  createBodyValidationMiddleware,
  parseSchemaOrRespond400,
  syncPostBodySchema,
} from './requestSchemas';
import { canRolePerformAction } from '../utils/workspaceEntityEngine';
import type { WorkspaceRole } from '../types';
import { handleGetSync, handleGetSyncRevision } from './syncReadHydration';
import {
  assertBalancedLegacyJournalPayload,
  syncLegacyJournalTables,
} from './syncLegacyJournalWriter';
import {
  syncAccountsDomain,
  syncBudgetsDomain,
  syncDebtsDomain,
  syncFixedAssetsDomain,
  syncInvestmentsDomain,
  syncTransactionsDomain,
} from './syncCoreLedgerWriters';
import {
  syncAuditPreparationDomain,
  syncEmergencyConfigDomain,
  syncEmergencyTransactionsDomain,
  syncMonthlyClosingsDomain,
  syncRecurringTransactionsDomain,
  syncSavingsGoalsDomain,
  syncSourceDocumentsDomain,
  syncUserMasterConfigAndRevision,
} from './syncMasterAndAuditWriters';
import type { UnknownRecord } from './syncPayloadUtils';

export {
  DEFAULT_INITIAL_SYNC_TX_LIMIT,
  MAX_SYNC_TX_LIMIT,
  MIN_SYNC_TX_LIMIT,
  parseWindowedSyncQuery,
  planRemovedIds,
  planWindowSafeRemovals,
  resolveSyncTransactionAccountId,
  sliceTransactionsForWindowedSync,
} from './syncPayloadUtils';
export type {
  ParsedWindowedSyncParams,
  WindowedSyncQueryOptions,
  WindowedSyncSliceResult,
} from './syncPayloadUtils';

export const syncRouter = express.Router();

interface AuthenticatedSyncRequest extends express.Request {
  userId?: string;
  workspaceRole?: WorkspaceRole;
}

syncRouter.get('/sync-revision', (req, res) => {
  void handleGetSyncRevision(req as AuthenticatedSyncRequest, res);
});

syncRouter.get('/sync', (req, res) => {
  void handleGetSync(req as AuthenticatedSyncRequest, res);
});

syncRouter.post(
  '/sync',
  createBodyValidationMiddleware(syncPostBodySchema, 'Payload sinkronisasi tidak valid.'),
  createRequireWorkspacePermission('write_transaction'),
  async (req: AuthenticatedSyncRequest, res) => {
    try {
      const userId = String(req.userId || '');
      const userRole: WorkspaceRole = req.workspaceRole || 'owner';
      const validatedBody = parseSchemaOrRespond400(
        syncPostBodySchema,
        req.body,
        res,
        'Payload sinkronisasi tidak valid.'
      );
      if (!validatedBody) return;
      const body = validatedBody as UnknownRecord;

      const hasJournalPayload =
        Array.isArray(body.journalEntries) && Array.isArray(body.journalLines);

      let nextRevision = 1;
      let revisionConflict: { currentRevision: number } | null = null;
      let periodLockViolations: string[] | null = null;
      let rbacError: string | null = null;
      let missingOwner = false;
      let appliedDomains: string[] = [];
      let isSelective = false;

      await withDbRetry(async () => {
        await ensureTablesExist();

        const ownerCheck = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        if (ownerCheck.length === 0) {
          missingOwner = true;
          return;
        }

        await db.transaction(async (tx) => {
          await tx
            .insert(userMasterConfigs)
            .values({ userId, syncRevision: 0, updatedAt: new Date() })
            .onConflictDoNothing({ target: userMasterConfigs.userId });

          const existingCfg = await tx
            .select({ syncRevision: userMasterConfigs.syncRevision })
            .from(userMasterConfigs)
            .where(eq(userMasterConfigs.userId, userId))
            .for('update')
            .limit(1);
          const currentRev = Number(existingCfg[0]?.syncRevision ?? 0);
          const expectedRev =
            typeof body.expectedRevision === 'number' && Number.isFinite(body.expectedRevision)
              ? body.expectedRevision
              : null;

          if (
            expectedRev !== null &&
            currentRev > 0 &&
            expectedRev < currentRev &&
            !body.forceOverwrite
          ) {
            revisionConflict = { currentRevision: currentRev };
            return;
          }

          const plan = planSelectiveSyncDomains({
            dirtyDomains: body.dirtyDomains,
            forceFullSync: Boolean(body.forceFullSync || body.allowLockedPeriodReset),
            isFirstRevision: currentRev === 0,
          });
          appliedDomains = plan.appliedDomains;
          isSelective = plan.isSelective;

          const shouldSync = (group: Parameters<typeof plan.groups.has>[0]) =>
            plan.groups.has(group);

          if (shouldSync('journal') && hasJournalPayload) {
            assertBalancedLegacyJournalPayload(body);
          }

          if (shouldSync('transactions') || shouldSync('monthlyClosings')) {
            const existingClosings = await tx
              .select()
              .from(monthlyClosingStatements)
              .where(eq(monthlyClosingStatements.userId, userId));

            if (shouldSync('monthlyClosings') && Array.isArray(body.monthlyClosings)) {
              const incomingClosings = asRecordArray(body.monthlyClosings);
              const incomingByKey = new Map<string, UnknownRecord>(
                incomingClosings.map((c) => [String(c.periodKey || ''), c])
              );
              const attemptedReopen = existingClosings.some((ex) => {
                if (ex.status !== 'Done' || ex.isPeriodLocked === false) return false;
                const inc = incomingByKey.get(String(ex.periodKey));
                return !inc || inc.status !== 'Done' || inc.isPeriodLocked === false;
              });
              if (attemptedReopen && !canRolePerformAction(userRole, 'reopen_period')) {
                rbacError =
                  'Hanya pemilik (owner) yang diizinkan membuka kembali periode tutup buku yang sudah dikunci.';
                return;
              }
            }

            if (shouldSync('transactions')) {
              const existingTxs = await tx
                .select()
                .from(transactions)
                .where(eq(transactions.userId, userId));
              const lockCheck = validateLockedPeriodIntegrity({
                userId,
                existingTransactions: existingTxs,
                incomingTransactions: Array.isArray(body.transactions) ? body.transactions : [],
                existingClosings,
                incomingClosings: Array.isArray(body.monthlyClosings)
                  ? body.monthlyClosings
                  : null,
                allowLockedPeriodReset: Boolean(body.allowLockedPeriodReset),
              });
              if (!lockCheck.valid) {
                periodLockViolations = lockCheck.violations;
                return;
              }
            }
          }

          nextRevision = currentRev + 1;
          const ensureUserScopedId = (id: string | undefined | null, prefix = 'item', idx = 0) =>
            ensureStrictUserScopedId(id, userId, prefix, idx);

          let validAccountIds = new Set<string>();
          let fallbackAccountId: string | undefined;

          if (shouldSync('accounts')) {
            const accScope = await syncAccountsDomain({ tx, userId, body, ensureUserScopedId });
            validAccountIds = accScope.validAccountIds;
            fallbackAccountId = accScope.fallbackAccountId;
          } else if (shouldSync('transactions') || shouldSync('recurringTransactions')) {
            const existingAccRows = await tx
              .select({ id: accounts.id })
              .from(accounts)
              .where(eq(accounts.userId, userId));
            validAccountIds = new Set(existingAccRows.map((a) => a.id));
            fallbackAccountId = existingAccRows[0]?.id;
          }

          if (shouldSync('transactions')) {
            await syncTransactionsDomain({
              tx,
              userId,
              body,
              validAccountIds,
              fallbackAccountId,
              ensureUserScopedId,
            });
          }

          if (shouldSync('journal') && hasJournalPayload) {
            await syncLegacyJournalTables({ tx, userId, body, ensureUserScopedId });
          }

          if (shouldSync('budgets')) {
            await syncBudgetsDomain({ tx, userId, body, ensureUserScopedId });
          }

          if (shouldSync('debts')) {
            await syncDebtsDomain({ tx, userId, body, ensureUserScopedId });
          }

          if (shouldSync('investments')) {
            await syncInvestmentsDomain({ tx, userId, body, ensureUserScopedId });
          }

          if (shouldSync('fixedAssets')) {
            await syncFixedAssetsDomain({ tx, userId, body, ensureUserScopedId });
          }

          if (shouldSync('recurringTransactions')) {
            await syncRecurringTransactionsDomain({
              tx,
              userId,
              body,
              validAccountIds,
              fallbackAccountId,
              ensureUserScopedId,
            });
          }

          if (shouldSync('savingsGoals')) {
            await syncSavingsGoalsDomain({ tx, userId, body, ensureUserScopedId });
          }

          if (shouldSync('emergencyConfig')) {
            await syncEmergencyConfigDomain({ tx, userId, body });
          }

          if (shouldSync('emergencyTransactions')) {
            await syncEmergencyTransactionsDomain({ tx, userId, body, ensureUserScopedId });
          }

          if (shouldSync('monthlyClosings')) {
            await syncMonthlyClosingsDomain({ tx, userId, body, ensureUserScopedId });
          }

          if (shouldSync('sourceDocuments')) {
            await syncSourceDocumentsDomain({ tx, userId, body, ensureUserScopedId });
          }

          if (shouldSync('auditPreparationItems')) {
            await syncAuditPreparationDomain({ tx, userId, body, ensureUserScopedId });
          }

          await syncUserMasterConfigAndRevision({
            tx,
            userId,
            body,
            syncMasterFields: shouldSync('masterConfig'),
            nextRevision,
            ensureUserScopedId,
          });
        });
      });

      if (missingOwner) {
        res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
        return res.status(401).json({ error: 'Akun sesi tidak ditemukan. Silakan login kembali.' });
      }
      if (rbacError) {
        return res.status(403).json({ error: rbacError, code: 'FORBIDDEN_ROLE' });
      }
      if (revisionConflict) {
        return res.status(409).json({
          error:
            'Data telah diperbarui dari sesi/tab lain. Muat ulang data terbaru agar tidak menimpa perubahan.',
          code: 'SYNC_REVISION_CONFLICT',
          currentRevision: (revisionConflict as { currentRevision: number }).currentRevision,
        });
      }
      if (periodLockViolations) {
        return res.status(422).json({
          error:
            'Periode tutup buku terkunci tidak boleh dimodifikasi tanpa membuka kembali periode terlebih dahulu.',
          code: 'PERIOD_LOCK_VIOLATION',
          details: (periodLockViolations as string[]).join(' | '),
          violations: periodLockViolations,
        });
      }

      return res.json({
        success: true,
        syncRevision: nextRevision,
        selective: isSelective,
        appliedDomains,
      });
    } catch (error: unknown) {
      const errorObj =
        error && typeof error === 'object' ? (error as Record<string, unknown>) : null;
      if (errorObj?.isJournalValidation) {
        const validationErrors = Array.isArray(errorObj.validationErrors)
          ? errorObj.validationErrors.map((v) => String(v))
          : [];
        return res.status(422).json({
          error:
            'Validasi jurnal double-entry gagal: entri tidak seimbang atau baris jurnal yatim.',
          code: 'JOURNAL_VALIDATION_FAILED',
          details: validationErrors.slice(0, 5).join(' | '),
          validationErrors,
        });
      }
      const safeErr = formatSafeServerError(error);
      console.error('POST /sync Error:', safeErr);
      const pgCode = getErrorCode(error) || '500';
      return res.status(500).json({
        error: 'Failed to save data',
        details: 'Gagal menyimpan data ke database server. Silakan coba kembali.',
        code: pgCode,
        sqlState: pgCode,
      });
    }
  }
);
