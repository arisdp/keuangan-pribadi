import { pgTable, text, timestamp, integer, bigint, decimal, boolean, jsonb } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  password: text('password').notNull(),
  passwordHash: text('password_hash'),
  email: text('email').unique(),
  fullName: text('full_name').notNull(),
  role: text('role').notNull().default('owner'), // 'owner' | 'finance' | 'auditor'
  recoveryCodesJson: text('recovery_codes_json'), // JSON array of scrypt-hashed one-time recovery codes
  passwordResetTokenHash: text('password_reset_token_hash'), // SHA-256 hex digest of single-use email reset token
  passwordResetExpiresAt: timestamp('password_reset_expires_at'),
  tokenVersion: integer('token_version').notNull().default(0),
  isPremium: boolean('is_premium').default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const accounts = pgTable('accounts', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  type: text('type').notNull(), 
  startingBalance: decimal('starting_balance', { precision: 15, scale: 2 }).notNull(),
  currentBalance: decimal('current_balance', { precision: 15, scale: 2 }).notNull(),
  accountNumber: text('account_number'),
  creditLimit: decimal('credit_limit', { precision: 15, scale: 2 }),
  usedLimit: decimal('used_limit', { precision: 15, scale: 2 }),
  initialDebt: decimal('initial_debt', { precision: 15, scale: 2 }),
  openingDate: text('opening_date'),
  openingBalanceEntryId: text('opening_balance_entry_id'),
  dueDay: integer('due_day'),
  interestRate: decimal('interest_rate', { precision: 5, scale: 2 }),
  minPayment: decimal('min_payment', { precision: 15, scale: 2 }),
  coaCode: text('coa_code'),
  entityId: text('entity_id').notNull().default('personal'), // 'personal' | 'business'
});

export const transactions = pgTable('transactions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  date: text('date').notNull(),
  accountId: text('account_id').references(() => accounts.id, { onDelete: 'set null' }),
  type: text('type').notNull(), // 'income' | 'expense' | 'saving' | 'investment'
  receiptType: text('receipt_type'), // 'operating_income' | 'receivable_collection' | 'customer_advance' | 'loan_proceeds' | 'capital_injection'
  category: text('category').notNull(),
  categoryId: text('category_id'),
  financialImpact: text('financial_impact'), // 'income' | 'expense' | 'asset' | 'liability' | 'equity' | 'neutral'
  description: text('description').notNull(),
  amount: decimal('amount', { precision: 15, scale: 2 }).notNull(),
  linkedDebtId: text('linked_debt_id'),
  linkedDebtAction: text('linked_debt_action'),
  linkedInvestmentId: text('linked_investment_id'),
  linkedInvestmentAction: text('linked_investment_action'),
  investmentCostBasis: decimal('investment_cost_basis', { precision: 15, scale: 2 }),
  investmentFeeOrTax: decimal('investment_fee_or_tax', { precision: 15, scale: 2 }),
  investmentTaxTreatment: text('investment_tax_treatment'),
  investmentCostBasisReference: text('investment_cost_basis_reference'),
  investmentCostBasisConfirmedAt: text('investment_cost_basis_confirmed_at'),
  linkedFixedAssetId: text('linked_fixed_asset_id'),
  linkedFixedAssetAction: text('linked_fixed_asset_action'),
  linkedEmergencyTxId: text('linked_emergency_tx_id'),
  unitPrice: decimal('unit_price', { precision: 15, scale: 2 }),
  units: decimal('units', { precision: 15, scale: 4 }),
  unitName: text('unit_name'),
  isAdjustment: boolean('is_adjustment').default(false),
  adjustmentType: text('adjustment_type'),
  reversalOfTxId: text('reversal_of_tx_id'),
  reconciliationEvidenceReference: text('reconciliation_evidence_reference'),
  reconciliationEvidenceConfirmedAt: text('reconciliation_evidence_confirmed_at'),
  reconciliationActualBalance: decimal('reconciliation_actual_balance', { precision: 15, scale: 2 }),
  reconciliationRecordedBalance: decimal('reconciliation_recorded_balance', { precision: 15, scale: 2 }),
  adjustmentPeriodKey: text('adjustment_period_key'),
  adjustmentRatePct: decimal('adjustment_rate_pct', { precision: 6, scale: 2 }),
  adjustmentDurationDays: integer('adjustment_duration_days'),
  linkedFixedAssetAdjustmentId: text('linked_fixed_asset_adjustment_id'),
  previousRateEffectiveDate: text('previous_rate_effective_date'),
  coaDebitCode: text('coa_debit_code'),
  coaCreditCode: text('coa_credit_code'),
  linkedKprBreakdown: jsonb('linked_kpr_breakdown'),
  linkedAccountId: text('linked_account_id'),
  debtDisbursementMode: text('debt_disbursement_mode'),
  debtDisbursementCoaCode: text('debt_disbursement_coa_code'),
  entityId: text('entity_id').notNull().default('personal'), // 'personal' | 'business'
  receiptStorageKey: text('receipt_storage_key'),
  receiptStorageProvider: text('receipt_storage_provider'),
});

export const journalEntries = pgTable('journal_entries', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  transactionId: text('transaction_id'),
  date: text('date').notNull(),
  description: text('description').notNull(),
  sourceType: text('source_type').notNull(),
  evidenceReference: text('evidence_reference'),
  evidenceConfirmedAt: text('evidence_confirmed_at'),
  reconciliationActualBalance: decimal('reconciliation_actual_balance', { precision: 15, scale: 2 }),
});

export const journalLines = pgTable('journal_lines', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  journalEntryId: text('journal_entry_id').notNull().references(() => journalEntries.id, { onDelete: 'cascade' }),
  lineNumber: integer('line_number').notNull(),
  coaCode: text('coa_code').notNull(),
  debit: decimal('debit', { precision: 15, scale: 2 }).notNull().default('0'),
  credit: decimal('credit', { precision: 15, scale: 2 }).notNull().default('0'),
});

export const recurringTransactions = pgTable('recurring_transactions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  type: text('type').notNull(),
  category: text('category').notNull(),
  categoryId: text('category_id'),
  amount: decimal('amount', { precision: 15, scale: 2 }).notNull(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  frequency: text('frequency').notNull(),
  dayOfMonth: integer('day_of_month').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  description: text('description'),
  lastProcessedDate: text('last_processed_date'),
});

export const investments = pgTable('investments', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  category: text('category').notNull(),
  balance: decimal('balance', { precision: 15, scale: 2 }).notNull(),
  dateAdded: text('date_added').notNull(),
  initialCapital: decimal('initial_capital', { precision: 15, scale: 2 }),
  quantity: decimal('quantity', { precision: 15, scale: 4 }),
  unitPrice: decimal('unit_price', { precision: 15, scale: 2 }),
  units: decimal('units', { precision: 15, scale: 4 }),
  unitName: text('unit_name'),
  purchaseUnitPrice: decimal('purchase_unit_price', { precision: 15, scale: 2 }),
  currentUnitPrice: decimal('current_unit_price', { precision: 15, scale: 2 }),
  marketBuyPrice: decimal('market_buy_price', { precision: 15, scale: 2 }),
  dividendsOrInterest: decimal('dividends_or_interest', { precision: 15, scale: 2 }),
});

export const investmentPriceHistory = pgTable('investment_price_history', {
  id: text('id').primaryKey(),
  assetId: text('asset_id').notNull().references(() => investments.id, { onDelete: 'cascade' }),
  assetName: text('asset_name').notNull(),
  date: text('date').notNull(),
  unitPrice: decimal('unit_price', { precision: 15, scale: 2 }).notNull(),
  buyUnitPrice: decimal('buy_unit_price', { precision: 15, scale: 2 }),
  previousUnitPrice: decimal('previous_unit_price', { precision: 15, scale: 2 }),
  changePercentage: decimal('change_percentage', { precision: 8, scale: 4 }),
  note: text('note'),
});

export const budgets = pgTable('budgets', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  category: text('category').notNull(),
  categoryId: text('category_id'),
  type: text('type').notNull(), // 'expense' | 'saving' | 'investment'
  limitAmount: decimal('limit_amount', { precision: 15, scale: 2 }).notNull(),
});

export const debts = pgTable('debts', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  balance: decimal('balance', { precision: 15, scale: 2 }).notNull(),
  interestRate: decimal('interest_rate', { precision: 5, scale: 2 }).notNull(),
  minPayment: decimal('min_payment', { precision: 15, scale: 2 }).notNull(),
  purpose: text('purpose').notNull(),
  category: text('category').notNull(),
  dueDay: integer('due_day'),
  dueDate: text('due_date'),
  startDate: text('start_date'),
  kprScheme: text('kpr_scheme'),
  kprAnnuityMethod: text('kpr_annuity_method'),
  kprPresetId: text('kpr_preset_id'),
  propertyPrice: decimal('property_price', { precision: 15, scale: 2 }),
  downPayment: decimal('down_payment', { precision: 15, scale: 2 }),
  tenorMonths: integer('tenor_months'),
  fixedRate: decimal('fixed_rate', { precision: 5, scale: 2 }),
  fixedYears: integer('fixed_years'),
  floatingRate: decimal('floating_rate', { precision: 5, scale: 2 }),
  kprFeesSummary: jsonb('kpr_fees_summary'),
  kprCoaSnapshot: jsonb('kpr_coa_snapshot'),
});

export const fixedAssets = pgTable('fixed_assets', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  category: text('category').notNull(),
  purchasePrice: decimal('purchase_price', { precision: 15, scale: 2 }).notNull(),
  acquisitionDate: text('acquisition_date').notNull(),
  annualRatePct: decimal('annual_rate_pct', { precision: 6, scale: 2 }).notNull().default('0'),
  rateEffectiveDate: text('rate_effective_date'),
  fundingMode: text('funding_mode').notNull().default('direct_record'),
  linkedAccountId: text('linked_account_id'),
  linkedTransactionId: text('linked_transaction_id'),
  linkedDebtId: text('linked_debt_id'),
  isKprLinked: boolean('is_kpr_linked').default(false),
  kprPaidPrincipalLock: decimal('kpr_paid_principal_lock', { precision: 15, scale: 2 }),
  kprIsPaidOff: boolean('kpr_is_paid_off').default(false),
  manualAdjustments: jsonb('manual_adjustments'),
  notes: text('notes'),
});

export const debtPayments = pgTable('debt_payments', {
  id: text('id').primaryKey(),
  debtId: text('debt_id').notNull().references(() => debts.id, { onDelete: 'cascade' }),
  date: text('date').notNull(),
  amountPaid: decimal('amount_paid', { precision: 15, scale: 2 }).notNull(),
});

export const emergencyFundConfigs = pgTable('emergency_fund_configs', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  jobStability: text('job_stability').notNull(),
  dependents: integer('dependents').notNull(),
  monthlyExpense: decimal('monthly_expense', { precision: 15, scale: 2 }).notNull(),
});

export const emergencyFundTransactions = pgTable('emergency_fund_transactions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  date: text('date').notNull(),
  type: text('type').notNull(),
  amount: decimal('amount', { precision: 15, scale: 2 }).notNull(),
  location: text('location').notNull(),
  description: text('description').notNull(),
});

export const savingsGoals = pgTable('savings_goals', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  targetAmount: decimal('target_amount', { precision: 15, scale: 2 }).notNull(),
  currentAmount: decimal('current_amount', { precision: 15, scale: 2 }).notNull(),
  targetDate: text('target_date').notNull(),
  category: text('category'),
  categoryId: text('category_id'),
  notes: text('notes'),
});

export const userMasterConfigs = pgTable('user_master_configs', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  coaList: jsonb('coa_list'),
  masterCategories: jsonb('master_categories'),
  kprPresets: jsonb('kpr_presets'),
  kprCoaMapping: jsonb('kpr_coa_mapping'),
  masterChangeLogs: jsonb('master_change_logs'),
  investmentGoals: jsonb('investment_goals'),
  referenceCatalog: jsonb('reference_catalog'),
  categorizationRules: jsonb('categorization_rules'),
  fxRates: jsonb('fx_rates'),
  uiMode: text('ui_mode'),
  categoryMigrationVersion: integer('category_migration_version').notNull().default(0),
  netWorthSnapshots: jsonb('net_worth_snapshots'),
  quickAddPresets: jsonb('quick_add_presets'),
  syncRevision: integer('sync_revision').notNull().default(1),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const monthlyClosingStatements = pgTable('monthly_closing_statements', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  closingNumber: text('closing_number').notNull(),
  periodKey: text('period_key').notNull(),
  periodStart: text('period_start').notNull(),
  periodEnd: text('period_end').notNull(),
  entriesCompleted: text('entries_completed').notNull().default('Incomplete'),
  cashReconciled: text('cash_reconciled').notNull().default('Pending'),
  bankReconciled: text('bank_reconciled').notNull().default('Pending'),
  partyLedgersReconciled: text('party_ledgers_reconciled').notNull().default('Pending'),
  inventoryReconciled: text('inventory_reconciled').notNull().default('Pending'),
  tdsReconciled: text('tds_reconciled').notNull().default('Pending'),
  otherStatutoryLiabilitiesReconciled: text('other_statutory_liabilities_reconciled').notNull().default('Pending'),
  receivablesReviewed: text('receivables_reviewed').notNull().default('Pending'),
  payablesReviewed: text('payables_reviewed').notNull().default('Pending'),
  depreciationRecorded: decimal('depreciation_recorded', { precision: 15, scale: 2 }).default('0'),
  accrualsPrepaymentsReviewed: text('accruals_prepayments_reviewed').notNull().default('Pending'),
  vatTaxAccountReviewed: text('vat_tax_account_reviewed').notNull().default('Pending'),
  trialBalancePrepared: text('trial_balance_prepared').notNull().default('Pending'),
  financialStatementsPrepared: text('financial_statements_prepared').notNull().default('Pending'),
  revenue: decimal('revenue', { precision: 15, scale: 2 }).notNull().default('0'),
  grossProfit: decimal('gross_profit', { precision: 15, scale: 2 }).notNull().default('0'),
  netProfitLoss: decimal('net_profit_loss', { precision: 15, scale: 2 }).notNull().default('0'),
  receivablesOutstanding: decimal('receivables_outstanding', { precision: 15, scale: 2 }).default('0'),
  payablesOutstanding: decimal('payables_outstanding', { precision: 15, scale: 2 }).default('0'),
  workingCapital: decimal('working_capital', { precision: 15, scale: 2 }).default('0'),
  cashFlowPosition: decimal('cash_flow_position', { precision: 15, scale: 2 }).default('0'),
  financialPosition: text('financial_position').notNull().default(''),
  openAdjustments: integer('open_adjustments').notNull().default(0),
  closingDate: text('closing_date'),
  preparedBy: text('prepared_by').notNull().default(''),
  reviewedBy: text('reviewed_by').notNull().default(''),
  status: text('status').notNull().default('In progress'),
  isPeriodLocked: boolean('is_period_locked').notNull().default(false),
  reopenedReason: text('reopened_reason'),
  notes: text('notes').notNull().default(''),
  updatedAt: text('updated_at'),
});

export const sourceDocumentFilings = pgTable('source_document_filings', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  documentReference: text('document_reference').notNull(),
  documentType: text('document_type').notNull(),
  documentNumber: text('document_number').notNull().default(''),
  documentDate: text('document_date').notNull(),
  partyName: text('party_name').notNull().default(''),
  partyTaxId: text('party_tax_id'),
  amount: decimal('amount', { precision: 15, scale: 2 }).notNull().default('0'),
  currency: text('currency').notNull().default('IDR'),
  taxAmount: decimal('tax_amount', { precision: 15, scale: 2 }).default('0'),
  tdsAmount: decimal('tds_amount', { precision: 15, scale: 2 }).default('0'),
  sourceDepartment: text('source_department').notNull().default('Finance'),
  indexKey: text('index_key').notNull().default(''),
  storageLocation: text('storage_location').notNull().default(''),
  retentionPeriod: text('retention_period').notNull().default('10 tahun'),
  linkedVoucher: text('linked_voucher'),
  linkedTransactionId: text('linked_transaction_id'),
  documentAvailability: text('document_availability').notNull().default('Original on file'),
  verificationStatus: text('verification_status').notNull().default('Not started'),
  verifiedBy: text('verified_by'),
  verifiedDate: text('verified_date'),
  notes: text('notes'),
  updatedAt: text('updated_at'),
});

export const auditPreparationItems = pgTable('audit_preparation_items', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  auditItem: text('audit_item').notNull(),
  section: text('section').notNull(),
  documentRequired: text('document_required').notNull().default(''),
  referenceLocation: text('reference_location').notNull().default(''),
  periodCovered: text('period_covered').notNull().default(''),
  requestedDate: text('requested_date').notNull(),
  receivedDate: text('received_date'),
  daysPending: integer('days_pending').default(0),
  preparedBy: text('prepared_by').notNull().default(''),
  reviewedBy: text('reviewed_by').notNull().default(''),
  queryRaised: text('query_raised').notNull().default('No'),
  queryDetail: text('query_detail'),
  auditorNote: text('auditor_note'),
  adjustmentRequired: text('adjustment_required').notNull().default('No'),
  adjustmentReference: text('adjustment_reference'),
  adjusted: text('adjusted').notNull().default('Not Required'),
  status: text('status').notNull().default('Not started'),
  notes: text('notes'),
  updatedAt: text('updated_at'),
});

// 20. Receipt Attachments Table (Out-of-band binary-validated receipt storage for cross-device sync)
export const receiptAttachments = pgTable('receipt_attachments', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  transactionId: text('transaction_id'),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  dataBase64: text('data_base64').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// 21. Shared Rate-Limit Buckets Table (PostgreSQL-backed multi-instance rate limiting)
export const rateLimitBuckets = pgTable('rate_limit_buckets', {
  bucketKey: text('bucket_key').primaryKey(),
  windowStartMs: bigint('window_start_ms', { mode: 'number' }).notNull(),
  requestCount: integer('request_count').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow(),
});
