import { and, eq, gte, inArray, notInArray, sql } from 'drizzle-orm';
import { journalEntries, journalLines } from '../db/schema';
import { validateBalancedJournalPayload } from './security';
import { encryptTableRow } from './fieldEncryption';
import { safeInt, safeNullableNumberString, safeNumberString } from './schemaMigration';
import { asRecordArray } from './payloadValidators';
import {
  deduplicateById,
  type SyncTxClient,
  type UnknownRecord,
  type UserScopedIdResolver,
} from './syncPayloadUtils';

/**
 * Passive backward-compatibility validator for optional legacy journal payloads.
 * Kept isolated here so core Category Single Reference sync remains clean without
 * dropping existing PostgreSQL tables.
 */
export function assertBalancedLegacyJournalPayload(body: UnknownRecord): void {
  const validation = validateBalancedJournalPayload(
    asRecordArray(body.journalEntries) as unknown as Parameters<
      typeof validateBalancedJournalPayload
    >[0],
    asRecordArray(body.journalLines) as unknown as Parameters<
      typeof validateBalancedJournalPayload
    >[1]
  );
  if (!validation.valid) {
    throw Object.assign(new Error('JOURNAL_VALIDATION_FAILED'), {
      isJournalValidation: true,
      validationErrors: validation.errors,
    });
  }
}

export async function syncLegacyJournalTables(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, ensureUserScopedId } = params;

  const mappedEntries: Array<typeof journalEntries.$inferInsert> = deduplicateById(
    asRecordArray(body.journalEntries).map((entry, idx) =>
      encryptTableRow(
        'journal_entries',
        {
          id: ensureUserScopedId(
            typeof entry.id === 'string' ? entry.id : undefined,
            'journal',
            idx
          ),
          userId,
          transactionId:
            typeof entry.transactionId === 'string' && entry.transactionId
              ? ensureUserScopedId(entry.transactionId, 'tx', 0)
              : null,
          date: String(entry.date || ''),
          description: String(entry.description || ''),
          sourceType: String(entry.sourceType || 'transaction'),
          evidenceReference: entry.evidenceReference ? String(entry.evidenceReference) : null,
          evidenceConfirmedAt: entry.evidenceConfirmedAt
            ? String(entry.evidenceConfirmedAt)
            : null,
          reconciliationActualBalance: safeNullableNumberString(
            entry.reconciliationActualBalance
          ),
        },
        userId
      )
    )
  );

  const entryIds = new Set(mappedEntries.map((entry) => entry.id));
  const mappedLines: Array<typeof journalLines.$inferInsert> = deduplicateById(
    asRecordArray(body.journalLines).map((line, idx) => ({
      id: ensureUserScopedId(
        typeof line.id === 'string' ? line.id : undefined,
        'journal-line',
        idx
      ),
      userId,
      journalEntryId: ensureUserScopedId(
        typeof line.journalEntryId === 'string' ? line.journalEntryId : undefined,
        'journal',
        0
      ),
      lineNumber: safeInt(line.lineNumber, 0),
      coaCode: String(line.coaCode || ''),
      debit: safeNumberString(line.debit, '0'),
      credit: safeNumberString(line.credit, '0'),
    }))
  ).filter((line) => entryIds.has(line.journalEntryId));

  const incomingEntryIds = mappedEntries.map((e) => e.id);
  const incomingLineIds = mappedLines.map((l) => l.id);

  const JE_BATCH_SIZE = 150;
  for (let i = 0; i < mappedEntries.length; i += JE_BATCH_SIZE) {
    const chunk = mappedEntries.slice(i, i + JE_BATCH_SIZE);
    await tx
      .insert(journalEntries)
      .values(chunk)
      .onConflictDoUpdate({
        target: journalEntries.id,
        set: {
          transactionId: sql`excluded.transaction_id`,
          date: sql`excluded.date`,
          description: sql`excluded.description`,
          sourceType: sql`excluded.source_type`,
          evidenceReference: sql`excluded.evidence_reference`,
          evidenceConfirmedAt: sql`excluded.evidence_confirmed_at`,
          reconciliationActualBalance: sql`excluded.reconciliation_actual_balance`,
        },
      });
  }

  const journalWindowSinceDate =
    typeof body.syncWindowSinceDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(body.syncWindowSinceDate.trim())
      ? body.syncWindowSinceDate.trim()
      : null;

  if (incomingEntryIds.length === 0) {
    if (journalWindowSinceDate) {
      await tx
        .delete(journalEntries)
        .where(
          and(
            eq(journalEntries.userId, userId),
            gte(journalEntries.date, journalWindowSinceDate)
          )
        );
    } else {
      await tx.delete(journalEntries).where(eq(journalEntries.userId, userId));
    }
  } else if (journalWindowSinceDate) {
    await tx
      .delete(journalEntries)
      .where(
        and(
          eq(journalEntries.userId, userId),
          gte(journalEntries.date, journalWindowSinceDate),
          notInArray(journalEntries.id, incomingEntryIds)
        )
      );
  } else {
    await tx
      .delete(journalEntries)
      .where(
        and(eq(journalEntries.userId, userId), notInArray(journalEntries.id, incomingEntryIds))
      );
  }

  if (incomingLineIds.length === 0) {
    if (!journalWindowSinceDate) {
      await tx.delete(journalLines).where(eq(journalLines.userId, userId));
    }
  } else if (journalWindowSinceDate) {
    if (incomingEntryIds.length > 0) {
      await tx
        .delete(journalLines)
        .where(
          and(
            eq(journalLines.userId, userId),
            inArray(journalLines.journalEntryId, incomingEntryIds),
            notInArray(journalLines.id, incomingLineIds)
          )
        );
    }
  } else {
    await tx
      .delete(journalLines)
      .where(and(eq(journalLines.userId, userId), notInArray(journalLines.id, incomingLineIds)));
  }

  const JL_BATCH_SIZE = 200;
  for (let i = 0; i < mappedLines.length; i += JL_BATCH_SIZE) {
    const chunk = mappedLines.slice(i, i + JL_BATCH_SIZE);
    await tx
      .insert(journalLines)
      .values(chunk)
      .onConflictDoUpdate({
        target: journalLines.id,
        set: {
          journalEntryId: sql`excluded.journal_entry_id`,
          lineNumber: sql`excluded.line_number`,
          coaCode: sql`excluded.coa_code`,
          debit: sql`excluded.debit`,
          credit: sql`excluded.credit`,
        },
      });
  }
}
