import { and, eq, notInArray, sql } from 'drizzle-orm';
import {
  auditPreparationItems,
  emergencyFundConfigs,
  emergencyFundTransactions,
  monthlyClosingStatements,
  recurringTransactions,
  savingsGoals,
  sourceDocumentFilings,
  userMasterConfigs,
} from '../db/schema';
import { encryptTableRow } from './fieldEncryption';
import { safeInt, safeNumberString } from './schemaMigration';
import { asRecord, asRecordArray } from './payloadValidators';
import {
  deduplicateById,
  SYNC_BATCH_SIZE,
  type SyncTxClient,
  type UnknownRecord,
  type UserScopedIdResolver,
} from './syncPayloadUtils';

export async function syncRecurringTransactionsDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  validAccountIds: ReadonlySet<string>;
  fallbackAccountId?: string;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, validAccountIds, fallbackAccountId, ensureUserScopedId } = params;

  if (!fallbackAccountId) {
    await tx.delete(recurringTransactions).where(eq(recurringTransactions.userId, userId));
    return;
  }

  const mappedRecurring: Array<typeof recurringTransactions.$inferInsert> = asRecordArray(
    body.recurringTransactions
  ).map((r, idx) => {
    const mappedAccId = r.accountId ? ensureUserScopedId(String(r.accountId), 'acc', 0) : null;
    const finalAccId =
      mappedAccId && validAccountIds.has(mappedAccId) ? mappedAccId : fallbackAccountId;
    return {
      id: ensureUserScopedId(r.id as string | undefined, 'rec', idx),
      userId,
      title: String(r.title || 'Transaksi Rutin'),
      type: String(r.type || 'expense'),
      category: String(r.category || 'Lainnya'),
      categoryId:
        typeof r.categoryId === 'string' && r.categoryId.trim() ? r.categoryId.trim() : null,
      amount: safeNumberString(r.amount, '0'),
      accountId: finalAccId,
      frequency: String(r.frequency || 'monthly'),
      dayOfMonth: safeInt(r.dayOfMonth, 1),
      isActive: Boolean(r.isActive ?? true),
      description: r.description ? String(r.description) : null,
      lastProcessedDate: r.lastProcessedDate ? String(r.lastProcessedDate) : null,
    };
  });

  const uniqueRecurring = deduplicateById(mappedRecurring).map((row) =>
    encryptTableRow('recurring_transactions', row, userId)
  );
  const incomingRecIds = uniqueRecurring.map((r) => r.id);

  for (let i = 0; i < uniqueRecurring.length; i += SYNC_BATCH_SIZE) {
    const chunk = uniqueRecurring.slice(i, i + SYNC_BATCH_SIZE);
    await tx
      .insert(recurringTransactions)
      .values(chunk)
      .onConflictDoUpdate({
        target: recurringTransactions.id,
        set: {
          title: sql`excluded.title`,
          type: sql`excluded.type`,
          category: sql`excluded.category`,
          categoryId: sql`excluded.category_id`,
          amount: sql`excluded.amount`,
          accountId: sql`excluded.account_id`,
          frequency: sql`excluded.frequency`,
          dayOfMonth: sql`excluded.day_of_month`,
          isActive: sql`excluded.is_active`,
          description: sql`excluded.description`,
          lastProcessedDate: sql`excluded.last_processed_date`,
        },
      });
  }

  if (incomingRecIds.length === 0) {
    await tx.delete(recurringTransactions).where(eq(recurringTransactions.userId, userId));
  } else {
    await tx
      .delete(recurringTransactions)
      .where(
        and(eq(recurringTransactions.userId, userId), notInArray(recurringTransactions.id, incomingRecIds))
      );
  }
}

export async function syncSavingsGoalsDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, ensureUserScopedId } = params;
  const mappedSavingsGoals: Array<typeof savingsGoals.$inferInsert> = asRecordArray(
    body.savingsGoals
  ).map((sg, idx) => ({
    id: ensureUserScopedId(sg.id as string | undefined, 'sg', idx),
    userId,
    title: String(sg.title || 'Target'),
    targetAmount: safeNumberString(sg.targetAmount, '0'),
    currentAmount: safeNumberString(sg.currentAmount, '0'),
    targetDate: String(sg.targetDate || new Date().toISOString().split('T')[0]),
    category: sg.category ? String(sg.category) : null,
    categoryId:
      typeof sg.categoryId === 'string' && sg.categoryId.trim() ? sg.categoryId.trim() : null,
    notes: sg.notes ? String(sg.notes) : null,
  }));
  const uniqueSavingsGoals = deduplicateById(mappedSavingsGoals).map((row) =>
    encryptTableRow('savings_goals', row, userId)
  );
  const incomingSgIds = uniqueSavingsGoals.map((sg) => sg.id);

  for (let i = 0; i < uniqueSavingsGoals.length; i += SYNC_BATCH_SIZE) {
    const chunk = uniqueSavingsGoals.slice(i, i + SYNC_BATCH_SIZE);
    await tx
      .insert(savingsGoals)
      .values(chunk)
      .onConflictDoUpdate({
        target: savingsGoals.id,
        set: {
          title: sql`excluded.title`,
          targetAmount: sql`excluded.target_amount`,
          currentAmount: sql`excluded.current_amount`,
          targetDate: sql`excluded.target_date`,
          category: sql`excluded.category`,
          categoryId: sql`excluded.category_id`,
          notes: sql`excluded.notes`,
        },
      });
  }

  if (incomingSgIds.length === 0) {
    await tx.delete(savingsGoals).where(eq(savingsGoals.userId, userId));
  } else {
    await tx
      .delete(savingsGoals)
      .where(and(eq(savingsGoals.userId, userId), notInArray(savingsGoals.id, incomingSgIds)));
  }
}

export async function syncEmergencyConfigDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
}): Promise<void> {
  const { tx, userId, body } = params;
  const emergencyConfigRec = asRecord(body.emergencyConfig);
  if (!emergencyConfigRec) return;

  await tx
    .insert(emergencyFundConfigs)
    .values({
      userId,
      jobStability: String(emergencyConfigRec.jobStability || 'medium'),
      dependents: safeInt(emergencyConfigRec.dependents, 0),
      monthlyExpense: safeNumberString(emergencyConfigRec.monthlyExpense, '0'),
    })
    .onConflictDoUpdate({
      target: emergencyFundConfigs.userId,
      set: {
        jobStability: sql`excluded.job_stability`,
        dependents: sql`excluded.dependents`,
        monthlyExpense: sql`excluded.monthly_expense`,
      },
    });
}

export async function syncEmergencyTransactionsDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, ensureUserScopedId } = params;
  const mappedEfTxs: Array<typeof emergencyFundTransactions.$inferInsert> = asRecordArray(
    body.emergencyTransactions
  ).map((et, idx) => ({
    id: ensureUserScopedId(et.id as string | undefined, 'etx', idx),
    userId,
    date: String(et.date || new Date().toISOString().split('T')[0]),
    type: String(et.type || 'addition'),
    amount: safeNumberString(et.amount, '0'),
    location: String(et.location || 'Bank'),
    description: String(et.description || ''),
  }));
  const uniqueEfTxs = deduplicateById(mappedEfTxs).map((row) =>
    encryptTableRow('emergency_fund_transactions', row, userId)
  );
  const incomingEfIds = uniqueEfTxs.map((et) => et.id);

  for (let i = 0; i < uniqueEfTxs.length; i += SYNC_BATCH_SIZE) {
    const chunk = uniqueEfTxs.slice(i, i + SYNC_BATCH_SIZE);
    await tx
      .insert(emergencyFundTransactions)
      .values(chunk)
      .onConflictDoUpdate({
        target: emergencyFundTransactions.id,
        set: {
          date: sql`excluded.date`,
          type: sql`excluded.type`,
          amount: sql`excluded.amount`,
          location: sql`excluded.location`,
          description: sql`excluded.description`,
        },
      });
  }

  if (incomingEfIds.length === 0) {
    await tx.delete(emergencyFundTransactions).where(eq(emergencyFundTransactions.userId, userId));
  } else {
    await tx
      .delete(emergencyFundTransactions)
      .where(
        and(
          eq(emergencyFundTransactions.userId, userId),
          notInArray(emergencyFundTransactions.id, incomingEfIds)
        )
      );
  }
}

export async function syncMonthlyClosingsDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, ensureUserScopedId } = params;
  if (!Array.isArray(body.monthlyClosings)) return;

  const mappedClosings: Array<typeof monthlyClosingStatements.$inferInsert> = deduplicateById(
    asRecordArray(body.monthlyClosings).map((mc, idx) => ({
      id: ensureUserScopedId(mc.id as string | undefined, 'mc', idx),
      userId,
      closingNumber: String(mc.closingNumber || `CL-${String(mc.periodKey || idx)}`),
      periodKey: String(mc.periodKey || ''),
      periodStart: String(mc.periodStart || ''),
      periodEnd: String(mc.periodEnd || ''),
      entriesCompleted: String(mc.entriesCompleted || 'Incomplete'),
      cashReconciled: String(mc.cashReconciled || 'Pending'),
      bankReconciled: String(mc.bankReconciled || 'Pending'),
      partyLedgersReconciled: String(mc.partyLedgersReconciled || 'Pending'),
      inventoryReconciled: String(mc.inventoryReconciled || 'Pending'),
      tdsReconciled: String(mc.tdsReconciled || 'Pending'),
      otherStatutoryLiabilitiesReconciled: String(
        mc.otherStatutoryLiabilitiesReconciled || 'Pending'
      ),
      receivablesReviewed: String(mc.receivablesReviewed || 'Pending'),
      payablesReviewed: String(mc.payablesReviewed || 'Pending'),
      depreciationRecorded: safeNumberString(mc.depreciationRecorded, '0'),
      accrualsPrepaymentsReviewed: String(mc.accrualsPrepaymentsReviewed || 'Pending'),
      vatTaxAccountReviewed: String(mc.vatTaxAccountReviewed || 'Pending'),
      trialBalancePrepared: String(mc.trialBalancePrepared || 'Pending'),
      financialStatementsPrepared: String(mc.financialStatementsPrepared || 'Pending'),
      revenue: safeNumberString(mc.revenue, '0'),
      grossProfit: safeNumberString(mc.grossProfit, '0'),
      netProfitLoss: safeNumberString(mc.netProfitLoss, '0'),
      receivablesOutstanding: safeNumberString(mc.receivablesOutstanding, '0'),
      payablesOutstanding: safeNumberString(mc.payablesOutstanding, '0'),
      workingCapital: safeNumberString(mc.workingCapital, '0'),
      cashFlowPosition: safeNumberString(mc.cashFlowPosition, '0'),
      financialPosition: String(mc.financialPosition || ''),
      openAdjustments: safeInt(mc.openAdjustments, 0),
      closingDate: mc.closingDate ? String(mc.closingDate) : null,
      preparedBy: String(mc.preparedBy || ''),
      reviewedBy: String(mc.reviewedBy || ''),
      status: String(mc.status || 'In progress'),
      isPeriodLocked: Boolean(mc.isPeriodLocked),
      reopenedReason: mc.reopenedReason ? String(mc.reopenedReason) : null,
      notes: String(mc.notes || ''),
      updatedAt: mc.updatedAt ? String(mc.updatedAt) : new Date().toISOString(),
    }))
  ).map((row) => encryptTableRow('monthly_closing_statements', row, userId));
  const incomingClosingIds = mappedClosings.map((mc) => mc.id);

  for (let i = 0; i < mappedClosings.length; i += SYNC_BATCH_SIZE) {
    const chunk = mappedClosings.slice(i, i + SYNC_BATCH_SIZE);
    await tx
      .insert(monthlyClosingStatements)
      .values(chunk)
      .onConflictDoUpdate({
        target: monthlyClosingStatements.id,
        set: {
          closingNumber: sql`excluded.closing_number`,
          periodKey: sql`excluded.period_key`,
          periodStart: sql`excluded.period_start`,
          periodEnd: sql`excluded.period_end`,
          entriesCompleted: sql`excluded.entries_completed`,
          cashReconciled: sql`excluded.cash_reconciled`,
          bankReconciled: sql`excluded.bank_reconciled`,
          partyLedgersReconciled: sql`excluded.party_ledgers_reconciled`,
          inventoryReconciled: sql`excluded.inventory_reconciled`,
          tdsReconciled: sql`excluded.tds_reconciled`,
          otherStatutoryLiabilitiesReconciled: sql`excluded.other_statutory_liabilities_reconciled`,
          receivablesReviewed: sql`excluded.receivables_reviewed`,
          payablesReviewed: sql`excluded.payables_reviewed`,
          depreciationRecorded: sql`excluded.depreciation_recorded`,
          accrualsPrepaymentsReviewed: sql`excluded.accruals_prepayments_reviewed`,
          vatTaxAccountReviewed: sql`excluded.vat_tax_account_reviewed`,
          trialBalancePrepared: sql`excluded.trial_balance_prepared`,
          financialStatementsPrepared: sql`excluded.financial_statements_prepared`,
          revenue: sql`excluded.revenue`,
          grossProfit: sql`excluded.gross_profit`,
          netProfitLoss: sql`excluded.net_profit_loss`,
          receivablesOutstanding: sql`excluded.receivables_outstanding`,
          payablesOutstanding: sql`excluded.payables_outstanding`,
          workingCapital: sql`excluded.working_capital`,
          cashFlowPosition: sql`excluded.cash_flow_position`,
          financialPosition: sql`excluded.financial_position`,
          openAdjustments: sql`excluded.open_adjustments`,
          closingDate: sql`excluded.closing_date`,
          preparedBy: sql`excluded.prepared_by`,
          reviewedBy: sql`excluded.reviewed_by`,
          status: sql`excluded.status`,
          isPeriodLocked: sql`excluded.is_period_locked`,
          reopenedReason: sql`excluded.reopened_reason`,
          notes: sql`excluded.notes`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  if (incomingClosingIds.length === 0) {
    await tx.delete(monthlyClosingStatements).where(eq(monthlyClosingStatements.userId, userId));
  } else {
    await tx
      .delete(monthlyClosingStatements)
      .where(
        and(
          eq(monthlyClosingStatements.userId, userId),
          notInArray(monthlyClosingStatements.id, incomingClosingIds)
        )
      );
  }
}

export async function syncSourceDocumentsDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, ensureUserScopedId } = params;
  if (!Array.isArray(body.sourceDocuments)) return;

  const mappedDocs: Array<typeof sourceDocumentFilings.$inferInsert> = deduplicateById(
    asRecordArray(body.sourceDocuments).map((doc, idx) => ({
      id: ensureUserScopedId(doc.id as string | undefined, 'doc', idx),
      userId,
      documentReference: String(doc.documentReference || `DOC-${idx + 1}`),
      documentType: String(doc.documentType || 'Other'),
      documentNumber: String(doc.documentNumber || ''),
      documentDate: String(doc.documentDate || new Date().toISOString().split('T')[0]),
      partyName: String(doc.partyName || ''),
      partyTaxId: doc.partyTaxId ? String(doc.partyTaxId) : null,
      amount: safeNumberString(doc.amount, '0'),
      currency: String(doc.currency || 'IDR'),
      taxAmount: safeNumberString(doc.taxAmount, '0'),
      tdsAmount: safeNumberString(doc.tdsAmount, '0'),
      sourceDepartment: String(doc.sourceDepartment || 'Finance'),
      indexKey: String(doc.indexKey || ''),
      storageLocation: String(doc.storageLocation || ''),
      retentionPeriod: String(doc.retentionPeriod || '10 tahun'),
      linkedVoucher: doc.linkedVoucher ? String(doc.linkedVoucher) : null,
      linkedTransactionId: doc.linkedTransactionId
        ? ensureUserScopedId(String(doc.linkedTransactionId), 'tx', 0)
        : null,
      documentAvailability: String(doc.documentAvailability || 'Original on file'),
      verificationStatus: String(doc.verificationStatus || 'Not started'),
      verifiedBy: doc.verifiedBy ? String(doc.verifiedBy) : null,
      verifiedDate: doc.verifiedDate ? String(doc.verifiedDate) : null,
      notes: doc.notes ? String(doc.notes) : null,
      updatedAt: doc.updatedAt ? String(doc.updatedAt) : new Date().toISOString(),
    }))
  ).map((row) => encryptTableRow('source_document_filings', row, userId));
  const incomingDocIds = mappedDocs.map((doc) => doc.id);

  for (let i = 0; i < mappedDocs.length; i += SYNC_BATCH_SIZE) {
    const chunk = mappedDocs.slice(i, i + SYNC_BATCH_SIZE);
    await tx
      .insert(sourceDocumentFilings)
      .values(chunk)
      .onConflictDoUpdate({
        target: sourceDocumentFilings.id,
        set: {
          documentReference: sql`excluded.document_reference`,
          documentType: sql`excluded.document_type`,
          documentNumber: sql`excluded.document_number`,
          documentDate: sql`excluded.document_date`,
          partyName: sql`excluded.party_name`,
          partyTaxId: sql`excluded.party_tax_id`,
          amount: sql`excluded.amount`,
          currency: sql`excluded.currency`,
          taxAmount: sql`excluded.tax_amount`,
          tdsAmount: sql`excluded.tds_amount`,
          sourceDepartment: sql`excluded.source_department`,
          indexKey: sql`excluded.index_key`,
          storageLocation: sql`excluded.storage_location`,
          retentionPeriod: sql`excluded.retention_period`,
          linkedVoucher: sql`excluded.linked_voucher`,
          linkedTransactionId: sql`excluded.linked_transaction_id`,
          documentAvailability: sql`excluded.document_availability`,
          verificationStatus: sql`excluded.verification_status`,
          verifiedBy: sql`excluded.verified_by`,
          verifiedDate: sql`excluded.verified_date`,
          notes: sql`excluded.notes`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  if (incomingDocIds.length === 0) {
    await tx.delete(sourceDocumentFilings).where(eq(sourceDocumentFilings.userId, userId));
  } else {
    await tx
      .delete(sourceDocumentFilings)
      .where(
        and(
          eq(sourceDocumentFilings.userId, userId),
          notInArray(sourceDocumentFilings.id, incomingDocIds)
        )
      );
  }
}

export async function syncAuditPreparationDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, ensureUserScopedId } = params;
  if (!Array.isArray(body.auditPreparationItems)) return;

  const mappedAuditItems: Array<typeof auditPreparationItems.$inferInsert> = deduplicateById(
    asRecordArray(body.auditPreparationItems).map((item, idx) => ({
      id: ensureUserScopedId(item.id as string | undefined, 'aud', idx),
      userId,
      auditItem: String(item.auditItem || 'Audit Item'),
      section: String(item.section || 'Financial Information'),
      documentRequired: String(item.documentRequired || ''),
      referenceLocation: String(item.referenceLocation || ''),
      periodCovered: String(item.periodCovered || ''),
      requestedDate: String(item.requestedDate || new Date().toISOString().split('T')[0]),
      receivedDate: item.receivedDate ? String(item.receivedDate) : null,
      daysPending: safeInt(item.daysPending, 0),
      preparedBy: String(item.preparedBy || ''),
      reviewedBy: String(item.reviewedBy || ''),
      queryRaised: String(item.queryRaised || 'No'),
      queryDetail: item.queryDetail ? String(item.queryDetail) : null,
      auditorNote: item.auditorNote ? String(item.auditorNote) : null,
      adjustmentRequired: String(item.adjustmentRequired || 'No'),
      adjustmentReference: item.adjustmentReference ? String(item.adjustmentReference) : null,
      adjusted: String(item.adjusted || 'Not Required'),
      status: String(item.status || 'Not started'),
      notes: item.notes ? String(item.notes) : null,
      updatedAt: item.updatedAt ? String(item.updatedAt) : new Date().toISOString(),
    }))
  ).map((row) => encryptTableRow('audit_preparation_items', row, userId));
  const incomingAuditIds = mappedAuditItems.map((item) => item.id);

  for (let i = 0; i < mappedAuditItems.length; i += SYNC_BATCH_SIZE) {
    const chunk = mappedAuditItems.slice(i, i + SYNC_BATCH_SIZE);
    await tx
      .insert(auditPreparationItems)
      .values(chunk)
      .onConflictDoUpdate({
        target: auditPreparationItems.id,
        set: {
          auditItem: sql`excluded.audit_item`,
          section: sql`excluded.section`,
          documentRequired: sql`excluded.document_required`,
          referenceLocation: sql`excluded.reference_location`,
          periodCovered: sql`excluded.period_covered`,
          requestedDate: sql`excluded.requested_date`,
          receivedDate: sql`excluded.received_date`,
          daysPending: sql`excluded.days_pending`,
          preparedBy: sql`excluded.prepared_by`,
          reviewedBy: sql`excluded.reviewed_by`,
          queryRaised: sql`excluded.query_raised`,
          queryDetail: sql`excluded.query_detail`,
          auditorNote: sql`excluded.auditor_note`,
          adjustmentRequired: sql`excluded.adjustment_required`,
          adjustmentReference: sql`excluded.adjustment_reference`,
          adjusted: sql`excluded.adjusted`,
          status: sql`excluded.status`,
          notes: sql`excluded.notes`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  if (incomingAuditIds.length === 0) {
    await tx.delete(auditPreparationItems).where(eq(auditPreparationItems.userId, userId));
  } else {
    await tx
      .delete(auditPreparationItems)
      .where(
        and(
          eq(auditPreparationItems.userId, userId),
          notInArray(auditPreparationItems.id, incomingAuditIds)
        )
      );
  }
}

export async function syncUserMasterConfigAndRevision(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  syncMasterFields: boolean;
  nextRevision: number;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, syncMasterFields, nextRevision, ensureUserScopedId } = params;

  if (!syncMasterFields) {
    await tx
      .insert(userMasterConfigs)
      .values({ userId, syncRevision: nextRevision, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: userMasterConfigs.userId,
        set: { syncRevision: nextRevision, updatedAt: new Date() },
      });
    return;
  }

  const scopedInvestmentGoals = Array.isArray(body.investmentGoals)
    ? asRecordArray(body.investmentGoals).map((g) => ({
        ...g,
        linkedAssetId:
          typeof g.linkedAssetId === 'string' && g.linkedAssetId
            ? ensureUserScopedId(g.linkedAssetId, 'inv', 0)
            : undefined,
      }))
    : null;

  const normalizedUiMode =
    body.uiMode === 'personal' || body.uiMode === 'advanced' ? body.uiMode : null;
  const incomingMigrationVersion =
    typeof body.categoryMigrationVersion === 'number' &&
    Number.isInteger(body.categoryMigrationVersion) &&
    body.categoryMigrationVersion >= 0
      ? body.categoryMigrationVersion
      : null;

  await tx
    .insert(userMasterConfigs)
    .values({
      userId,
      coaList: Array.isArray(body.coaList) ? body.coaList : null,
      masterCategories: Array.isArray(body.masterCategories) ? body.masterCategories : null,
      kprPresets: Array.isArray(body.kprPresets) ? body.kprPresets : null,
      kprCoaMapping:
        body.kprCoaMapping && typeof body.kprCoaMapping === 'object' ? body.kprCoaMapping : null,
      masterChangeLogs: Array.isArray(body.masterChangeLogs)
        ? body.masterChangeLogs.slice(0, 100)
        : null,
      investmentGoals: scopedInvestmentGoals,
      referenceCatalog:
        body.referenceCatalog && typeof body.referenceCatalog === 'object'
          ? body.referenceCatalog
          : null,
      categorizationRules: Array.isArray(body.categorizationRules)
        ? body.categorizationRules
        : null,
      fxRates: body.fxRates && typeof body.fxRates === 'object' ? body.fxRates : null,
      uiMode: normalizedUiMode,
      categoryMigrationVersion: incomingMigrationVersion ?? 0,
      netWorthSnapshots: Array.isArray(body.netWorthSnapshots)
        ? body.netWorthSnapshots.slice(-500)
        : null,
      quickAddPresets: Array.isArray(body.quickAddPresets)
        ? body.quickAddPresets.slice(0, 100)
        : null,
      syncRevision: nextRevision,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: userMasterConfigs.userId,
      set: {
        coaList: Array.isArray(body.coaList) ? body.coaList : sql`${userMasterConfigs.coaList}`,
        masterCategories: Array.isArray(body.masterCategories)
          ? body.masterCategories
          : sql`${userMasterConfigs.masterCategories}`,
        kprPresets: Array.isArray(body.kprPresets)
          ? body.kprPresets
          : sql`${userMasterConfigs.kprPresets}`,
        kprCoaMapping:
          body.kprCoaMapping && typeof body.kprCoaMapping === 'object'
            ? body.kprCoaMapping
            : sql`${userMasterConfigs.kprCoaMapping}`,
        masterChangeLogs: Array.isArray(body.masterChangeLogs)
          ? body.masterChangeLogs.slice(0, 100)
          : sql`${userMasterConfigs.masterChangeLogs}`,
        investmentGoals: Array.isArray(body.investmentGoals)
          ? scopedInvestmentGoals
          : sql`${userMasterConfigs.investmentGoals}`,
        referenceCatalog:
          body.referenceCatalog && typeof body.referenceCatalog === 'object'
            ? body.referenceCatalog
            : sql`${userMasterConfigs.referenceCatalog}`,
        categorizationRules: Array.isArray(body.categorizationRules)
          ? body.categorizationRules
          : sql`${userMasterConfigs.categorizationRules}`,
        fxRates:
          body.fxRates && typeof body.fxRates === 'object'
            ? body.fxRates
            : sql`${userMasterConfigs.fxRates}`,
        uiMode: normalizedUiMode ?? sql`${userMasterConfigs.uiMode}`,
        categoryMigrationVersion:
          incomingMigrationVersion !== null
            ? incomingMigrationVersion
            : sql`${userMasterConfigs.categoryMigrationVersion}`,
        netWorthSnapshots: Array.isArray(body.netWorthSnapshots)
          ? body.netWorthSnapshots.slice(-500)
          : sql`${userMasterConfigs.netWorthSnapshots}`,
        quickAddPresets: Array.isArray(body.quickAddPresets)
          ? body.quickAddPresets.slice(0, 100)
          : sql`${userMasterConfigs.quickAddPresets}`,
        syncRevision: nextRevision,
        updatedAt: new Date(),
      },
    });
}
