export type AppUiMode = 'personal' | 'advanced';

export type WorkspaceEntityId = 'personal' | 'business';

export type WorkspaceRole = 'owner' | 'finance' | 'auditor';

export type CurrencyCode = 'IDR' | 'USD' | 'SGD' | 'EUR' | 'AUD' | 'JPY' | 'MYR';

export type TransactionType = 'income' | 'expense' | 'saving' | 'investment';

export type TransactionFinancialImpact =
  | 'income'
  | 'expense'
  | 'income_reversal'
  | 'expense_reversal'
  | 'asset'
  | 'liability'
  | 'equity'
  | 'neutral';

export type ReceiptType =
  | 'operating_income'
  | 'receivable_collection'
  | 'customer_advance'
  | 'loan_proceeds'
  | 'capital_injection';

export type CategorizationRuleMatchMode = 'contains' | 'starts_with' | 'exact';

export interface CategorizationRule {
  id: string;
  name: string;
  /** Keyword or pipe/comma-separated keywords, e.g. "PLN|TOKEN LISTRIK" */
  pattern: string;
  matchMode: CategorizationRuleMatchMode;
  applyToType: TransactionType | 'all';
  targetCategory: string;
  targetCategoryId?: string;
  targetAccountId?: string;
  targetCoaDebitCode?: string;
  targetCoaCreditCode?: string;
  isReimbursableDefault?: boolean;
  reimbursableCounterpartyDefault?: string;
  isActive: boolean;
  priority: number;
  createdAt: string;
  updatedAt?: string;
}

export interface Transaction {
  id: string;
  date: string;
  accountId: string;
  type: TransactionType;
  receiptType?: ReceiptType;
  category: string;
  categoryId?: string;
  financialImpact?: TransactionFinancialImpact;
  description: string;
  amount: number;
  // Optional linked properties for unified inputs
  linkedDebtId?: string;
  linkedDebtAction?: 'create' | 'pay';
  linkedInvestmentId?: string;
  linkedInvestmentAction?: 'buy' | 'sell';
  linkedFixedAssetId?: string;
  linkedFixedAssetAction?: 'buy';
  linkedEmergencyTxId?: string;
  linkedAccountId?: string;
  debtDisbursementMode?: 'cash' | 'direct_asset' | 'direct_expense';
  debtDisbursementCoaCode?: string;
  // Investment unit detail properties
  unitPrice?: number;
  units?: number;
  unitName?: string;
  investmentCostBasis?: number;
  investmentFeeOrTax?: number; // Biaya broker & PPh Final saat transaksi beli/jual investasi
  investmentTaxTreatment?: 'final' | 'exempt' | 'progressive';
  investmentCostBasisReference?: string;
  investmentCostBasisConfirmedAt?: string;
  // Non-cash Adjusting Entries properties
  isAdjustment?: boolean;
  adjustmentType?:
    | 'investment_depreciation'
    | 'debt_interest_accrual'
    | 'fixed_asset_depreciation'
    | 'reconciliation'
    | 'year_end_closing'
    | 'reversal'
    | 'subledger_posting';
  reversalOfTxId?: string;
  reconciliationEvidenceReference?: string;
  reconciliationEvidenceConfirmedAt?: string;
  reconciliationActualBalance?: number;
  reconciliationRecordedBalance?: number;
  adjustmentPeriodKey?: string; // e.g., YYYY-MM
  adjustmentRatePct?: number;
  adjustmentDurationDays?: number;
  linkedFixedAssetAdjustmentId?: string;
  previousRateEffectiveDate?: string;
  coaDebitCode?: string;
  coaCreditCode?: string;
  categoryHistory?: TransactionCategoryHistoryEntry[];
  linkedKprBreakdown?: {
    principalPart?: number;
    interestPart?: number;
    principalCategoryId?: string;
    interestCategoryId?: string;
    principalCoaCode?: string;
    interestCoaCode?: string;
    interestCategory?: string;
  };
  // Reimbursable / Talangan / Split-Bill tracking (posts Dr 1150 Piutang instead of inflating Expense)
  isReimbursable?: boolean;
  reimbursementStatus?: 'pending' | 'reimbursed';
  reimbursementCounterparty?: string;
  reimbursedTransactionId?: string;
  reimbursedAt?: string;
  linkedReimbursementSourceTxId?: string;
  // Digital Receipt / Bukti Struk / Nota attachment for audit evidence
  receiptImageDataUrl?: string;
  receiptStorageKey?: string;
  receiptStorageProvider?: 'inline_base64' | 'server_blob' | 'r2' | 's3' | 'local_encrypted';
  receiptFileName?: string;
  receiptAttachedAt?: string;
  receiptNote?: string;
  // Optional legacy entity marker (defaults to personal)
  entityId?: WorkspaceEntityId;
  // Multi-currency (Valas) original amount & exchange rate snapshot
  originalCurrency?: CurrencyCode;
  originalAmount?: number;
  fxRateToIdr?: number;
  // Auto-categorization rule metadata
  matchedRuleId?: string;
}

export interface TransactionCategoryHistoryEntry {
  fromCategory: string;
  toCategory: string;
  changedAt: string;
  source?: string;
}

export interface RecurringTransaction {
  id: string;
  title: string;
  type: TransactionType;
  category: string;
  categoryId?: string;
  amount: number;
  accountId: string;
  frequency: 'monthly';
  dayOfMonth: number; // 1 to 31
  isActive: boolean;
  description?: string;
  lastProcessedDate?: string; // e.g. YYYY-MM-DD
}

export interface InvestmentPriceHistory {
  id: string;
  assetId: string;
  assetName: string;
  date: string;
  unitPrice: number; // Harga Jual / Buyback (untuk Emas) atau Harga Pasar Satuan
  buyUnitPrice?: number; // Opsional: Harga Beli Pasar (khusus Emas / Logam Mulia)
  previousUnitPrice?: number;
  changePercentage?: number;
  note?: string;
}

export type RiskProfile = 'konservatif' | 'moderat' | 'agresif';

export interface AIDiversificationResult {
  riskProfile: RiskProfile;
  alignmentScore: number; // 0 - 100
  overallSummary: string;
  currentBreakdown: Array<{
    category: string;
    value: number;
    percentage: number;
  }>;
  recommendedBreakdown: Array<{
    category: string;
    recommendedPercentage: number;
    targetValue: number;
    action: 'Beli' | 'Jual' | 'Pertahankan';
    adjustmentAmount: number;
  }>;
  riskAssessment: string;
  tacticalSteps: string[];
}

export interface InvestmentAsset {
  id: string;
  name: string;
  category: string;
  balance: number;
  dateAdded: string;
  initialCapital?: number;
  quantity?: number; // Total kuantitas unit
  unitPrice?: number; // Harga Jual / Buyback (Emas) atau Harga Pasar Satuan
  units?: number; // Total kuantitas unit (misal: 10 gram, 500 lembar, 1250 unit)
  unitName?: string; // Nama satuan (misal: 'Gram', 'Lot', 'Lembar', 'Unit', 'Keping')
  purchaseUnitPrice?: number; // Harga Beli Rata-rata per unit (Average Buy Price dari Harga Beli)
  currentUnitPrice?: number; // Harga Jual / Buyback Hari Ini (Emas) atau Harga Satuan Hari Ini
  marketBuyPrice?: number; // Khusus Emas: Harga Beli Pasar Hari Ini (untuk hitung spread & referensi DCA)
  priceHistory?: InvestmentPriceHistory[];
  dividendsOrInterest?: number; // Akumulasi Hasil Pasif Dividen / Bunga / Kupon (Rp)
  currency?: CurrencyCode; // Opsional: mata uang asal aset (misal USD untuk saham AS/ETF)
  foreignUnitPrice?: number;
  fxRateToIdr?: number;
}

export type FixedAssetCategory =
  | 'Properti & Tanah'
  | 'Kendaraan'
  | 'Elektronik & Perangkat'
  | 'Mesin & Usaha'
  | 'Barang Berharga & Koleksi'
  | 'Lainnya'
  | (string & {});

export interface FixedAssetAdjustment {
  id: string;
  date: string; // YYYY-MM-DD
  type: 'appreciation' | 'depreciation'; // appreciation = penambahan nilai, depreciation = penyusutan manual
  amount: number;
  note: string;
  isAutoYearEnd?: boolean;
  periodKey?: string; // e.g. YYYY-12
}

export interface FixedAsset {
  id: string;
  name: string;
  category: FixedAssetCategory;
  purchasePrice: number; // Harga perolehan penuh atau harga properti KPR
  acquisitionDate: string; // YYYY-MM-DD
  annualRatePct: number; // + untuk apresiasi tahunan %, - untuk penyusutan tahunan %
  rateEffectiveDate?: string; // Tanggal acuan mulai perhitungan laju tahunan
  fundingMode: 'account_deduction' | 'direct_record' | 'kpr_linked';
  linkedAccountId?: string;
  linkedTransactionId?: string;
  linkedDebtId?: string;
  isKprLinked?: boolean;
  kprPaidPrincipalLock?: number;
  kprIsPaidOff?: boolean;
  manualAdjustments?: FixedAssetAdjustment[];
  notes?: string;
}

export type AccountType = 'cash' | 'bank' | 'e-wallet' | 'credit-card' | 'paylater';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  startingBalance: number;
  currentBalance: number;
  accountNumber?: string;
  creditLimit?: number;
  usedLimit?: number;
  initialDebt?: number;
  openingDate?: string;
  openingBalanceEntryId?: string;
  dueDay?: number; // Hari jatuh tempo bulanan (1-31)
  interestRate?: number; // Suku bunga tahunan % (APR) untuk CC/PayLater
  minPayment?: number; // Cicilan/pembayaran minimum bulanan (Rp) untuk CC/PayLater
  coaCode?: string; // Explicit mapped Master COA Code (e.g. '1200', '1100')
  iconKey?: string; // Optional custom brand/icon key override
  currency?: CurrencyCode; // Mata uang dompet (default 'IDR')
  foreignBalance?: number; // Saldo dalam mata uang asing bila currency !== 'IDR'
  fxRateToIdr?: number; // Kurs konversi terakhir ke IDR
  entityId?: WorkspaceEntityId; // Pemisahan entitas PSAK ('personal' | 'business')
}

export interface JournalEntry {
  id: string;
  date: string;
  description: string;
  transactionId?: string;
  sourceType: 'transaction' | 'opening_balance' | 'adjustment';
  evidenceReference?: string;
  evidenceConfirmedAt?: string;
  reconciliationActualBalance?: number;
}

export interface JournalLine {
  id: string;
  journalEntryId: string;
  lineNumber: number;
  coaCode: string;
  debit: number;
  credit: number;
  transactionId?: string;
}

export interface CategoryBudget {
  category: string;
  categoryId?: string;
  type: 'expense' | 'saving' | 'investment';
  limit: number;
}

export interface KprCoaMappingConfig {
  propertyAssetCode: string; // e.g. '1600'
  principalLiabilityCode: string; // e.g. '2310'
  interestExpenseCode: string; // e.g. '5810'
  accruedInterestCode: string; // e.g. '2390'
  provisiAdminLegalCode: string; // e.g. '5820'
  taxInsuranceCode: string; // e.g. '5830'
  disbursementIncomeCategory: string; // e.g. 'Pencairan KPR'
  principalPaymentCategory: string; // e.g. 'Cicilan KPR'
  interestExpenseCategory: string; // e.g. 'Beban Bunga KPR'
}

export interface Debt {
  id: string;
  name: string;
  balance: number;
  interestRate: number; // Annual % (APR)
  minPayment: number;
  purpose: 'productive' | 'consumptive';
  category: string;
  dueDay?: number; // Hari jatuh tempo bulanan (1-31)
  dueDate?: string; // Tanggal Jatuh Tempo spesifik (YYYY-MM-DD)
  startDate?: string; // Tanggal mulai pinjaman (YYYY-MM-DD) untuk akrual bunga
  // Optional KPR (Kredit Pemilikan Rumah) metadata
  kprScheme?: 'annuity' | 'tiered' | 'flat';
  kprAnnuityMethod?: 'monthly' | 'annual';
  kprPresetId?: string;
  propertyPrice?: number;
  downPayment?: number;
  tenorMonths?: number;
  fixedRate?: number;
  fixedYears?: number;
  floatingRate?: number;
  kprFeesSummary?: {
    provisiFee: number;
    adminFee: number;
    appraisalFee?: number;
    notaryAjbFee: number;
    bphtbTax: number;
    insuranceFee: number;
    totalClosingCosts: number;
  };
  kprCoaSnapshot?: Partial<KprCoaMappingConfig>;
  // Optional preset loan provider metadata (SPinjam, SPayLater, GoPay Pinjam, Kredivo, KTA Bank, or custom DB preset)
  loanProviderId?: 'spinjam' | 'spaylater' | 'gopay-pinjam' | 'kredivo' | 'kta-bank' | 'custom' | (string & {});
  loanPrincipal?: number;
  monthlyFlatRatePct?: number;
  adminFeePct?: number;
  adminFeeAmount?: number;
  netDisbursedAmount?: number;
}

export interface DebtPayment {
  id: string;
  debtId: string;
  date: string;
  amountPaid: number;
}

export interface EmergencyFundConfig {
  jobStability: 'high' | 'medium' | 'low';
  dependents: number;
  monthlyExpense: number;
}

export interface EmergencyFundTransaction {
  id: string;
  date: string;
  type: 'addition' | 'reduction';
  amount: number;
  location: string;
  description: string;
  linkedTransactionId?: string;
}

export interface AIAnalysisResult {
  summary: string;
  analysis: Array<{
    category: string;
    percentageOfTotal: number;
    status: string;
    insight: string;
  }>;
  budgetSuggestions: Array<{
    category: string;
    currentBudget: number;
    recommendedBudget: number;
    reason: string;
  }>;
  debtAdvice: string;
  emergencyFundAdvice: string;
  investmentAdvice?: string;
  disciplineTips: string[];
}

export interface AIMonthlyComparisonResult {
  currentMonthName: string;
  previousMonthName: string;
  totalCurrentMonthExpense: number;
  totalPreviousMonthExpense: number;
  differenceAmount: number;
  percentageChange: number;
  trendStatus: 'Meningkat' | 'Penghematan' | 'Stabil';
  overallSummary: string;
  categoryComparisons: Array<{
    category: string;
    previousMonthAmount: number;
    currentMonthAmount: number;
    differenceAmount: number;
    percentageChange: number;
    trend: 'Naik' | 'Turun' | 'Sama';
    insight: string;
  }>;
  topIncreaseCategory?: {
    category: string;
    increaseAmount: number;
    reason: string;
  };
  topSavingsCategory?: {
    category: string;
    savingsAmount: number;
    reason: string;
  };
  actionableRecommendations: string[];
}

export interface CategoryConsolidationSource {
  name: string;
  txCount: number;
  totalAmount: number;
  sampleDescriptions: string[];
}

export interface CategoryConsolidationGroup {
  id: string;
  targetMasterCategory: string;
  transactionType: TransactionType;
  sourceCategories: CategoryConsolidationSource[];
  affectedTxCount: number;
  affectedTotalAmount: number;
  confidence: 'high' | 'medium';
  reason: string;
}

export interface AICategoryConsolidationResult {
  totalUniqueCategories: number;
  totalTransactionsScanned: number;
  recommendedMasterCountAfterMerge: number;
  efficiencyGainPercent: number;
  overallSummary: string;
  consolidationGroups: CategoryConsolidationGroup[];
  isFallback?: boolean;
}

export interface User {
  username: string;
  fullName: string;
  password?: string;
  isPremium?: boolean;
  uid?: string;
  id?: string;
  role?: WorkspaceRole;
}

export interface SavingsGoal {
  id: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: string; // YYYY-MM-DD
  category?: string;
  categoryId?: string;
  notes?: string;
}

export interface InvestmentGoal {
  id: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: string; // YYYY-MM-DD
  category?: string;
  linkedAssetId?: string;
  notes?: string;
  monthlyContribution?: number; // Routine top-up per month (Rp)
  annualReturnRate?: number; // Expected annual return % (e.g., 8, 10)
}

export interface KprPreset {
  id: string;
  name: string;
  description: string;
  scheme: 'annuity' | 'tiered' | 'flat';
  tenorYears: number;
  dpPercent: number;
  annualRate: number;
  fixedRate: number;
  fixedYears: number;
  floatingRate: number;
  floatingCapRate?: number;
  earlyRepaymentPenaltyPct?: number;
  provisiPct: number;
  adminFee: number;
  appraisalFee?: number;
  notaryAjbPct: number;
  bphtbPct: number;
  insurancePct: number;
  coaMappingOverrides?: Partial<
    Pick<
      KprCoaMappingConfig,
      'propertyAssetCode' | 'principalLiabilityCode' | 'interestExpenseCode' | 'provisiAdminLegalCode' | 'taxInsuranceCode'
    >
  >;
  isDefault?: boolean;
}

export type YesNoFlag = 'Yes' | 'No';
export type ClosingGateStatus = 'Yes' | 'No' | 'Pending';
export type EntriesCompletedStatus = 'Complete' | 'Incomplete' | 'Blocked';
export type AuditWorkflowStatus = 'Not started' | 'In progress' | 'Blocked' | 'Done' | 'Cancelled';
export type DocumentAvailabilityStatus =
  | 'Original on file'
  | 'Copy on file'
  | 'Awaiting from party'
  | 'Not available'
  | 'Duplicate';

export interface MonthlyClosingStatement {
  id: string;
  closingNumber: string; // e.g. CL-2026-11
  periodKey: string; // YYYY-MM
  periodStart: string; // YYYY-MM-01
  periodEnd: string; // YYYY-MM-30/31
  entriesCompleted: EntriesCompletedStatus;
  cashReconciled: ClosingGateStatus;
  bankReconciled: ClosingGateStatus;
  partyLedgersReconciled: ClosingGateStatus;
  inventoryReconciled: ClosingGateStatus;
  tdsReconciled: ClosingGateStatus;
  otherStatutoryLiabilitiesReconciled: ClosingGateStatus;
  receivablesReviewed: ClosingGateStatus;
  payablesReviewed: ClosingGateStatus;
  depreciationRecorded: number;
  accrualsPrepaymentsReviewed: ClosingGateStatus;
  vatTaxAccountReviewed: ClosingGateStatus;
  trialBalancePrepared: ClosingGateStatus;
  financialStatementsPrepared: ClosingGateStatus;
  revenue: number;
  grossProfit: number;
  netProfitLoss: number;
  receivablesOutstanding: number;
  payablesOutstanding: number;
  workingCapital: number;
  cashFlowPosition: number;
  financialPosition: string;
  openAdjustments: number;
  closingDate?: string;
  preparedBy: string;
  reviewedBy: string;
  status: AuditWorkflowStatus;
  isPeriodLocked?: boolean;
  reopenedReason?: string;
  notes: string;
  updatedAt?: string;
}

export interface SourceDocumentRecord {
  id: string;
  documentReference: string; // e.g. DOC-2026-0001
  documentType: string;
  documentNumber: string;
  documentDate: string; // YYYY-MM-DD
  partyName: string;
  partyTaxId?: string; // NPWP / NIK / PAN-VAT
  amount: number;
  currency: string;
  taxAmount?: number;
  tdsAmount?: number;
  sourceDepartment: string;
  indexKey: string; // e.g. 2026/11/BANK_BCA
  storageLocation: string;
  retentionPeriod: string;
  linkedVoucher?: string;
  linkedTransactionId?: string;
  documentAvailability: DocumentAvailabilityStatus;
  verificationStatus: AuditWorkflowStatus;
  verifiedBy?: string;
  verifiedDate?: string;
  notes?: string;
  updatedAt?: string;
}

export interface AuditPreparationItem {
  id: string;
  auditItem: string;
  section: string;
  documentRequired: string;
  referenceLocation: string;
  periodCovered: string;
  requestedDate: string; // YYYY-MM-DD
  receivedDate?: string; // YYYY-MM-DD
  daysPending?: number;
  preparedBy: string;
  reviewedBy: string;
  queryRaised: 'Yes' | 'No';
  queryDetail?: string;
  auditorNote?: string;
  adjustmentRequired: 'Yes' | 'No';
  adjustmentReference?: string;
  adjusted: 'Yes' | 'No' | 'Not Required';
  status: AuditWorkflowStatus;
  notes?: string;
  updatedAt?: string;
}

export type DayBookRowType = 'Movement' | 'Day Summary';
export type DayBookSection = 'Cash Book' | 'Bank Book' | 'Digital Payments Book' | 'All Books';
export type DayBookDuplicateCheck =
  | 'Not Checked'
  | 'Checked - Clear'
  | 'Checked - Duplicate Found';
export type DayBookReconciliationStatus =
  | 'Reconciled'
  | 'Needs Review'
  | 'Unreconciled'
  | 'Unknown';

export interface DayBookEntry {
  id: string;
  entryNumber: string; // e.g. DB-20261115-SUM
  entryDate: string; // YYYY-MM-DD
  rowType: DayBookRowType;
  bookSection: DayBookSection;
  transactionReference?: string;
  voucherNumber?: string;
  party?: string;
  narration?: string;
  mode?: string;
  cashIn: number;
  cashOut: number;
  openingCashBalance: number;
  cashClosingBalance: number;
  bankIn: number;
  bankOut: number;
  openingBankBalance: number;
  bankClosingBalance: number;
  digitalIn: number;
  digitalOut: number;
  openingDigitalBalance: number;
  digitalClosingBalance: number;
  /** Physical/statement counted closing figures (null/undefined = not counted -> Unknown, NEVER 0) */
  countedCashBalance?: number | null;
  countedBankBalance?: number | null;
  countedDigitalBalance?: number | null;
  debitCreditPresentation: string;
  sourceDocuments?: string;
  duplicateCheck: DayBookDuplicateCheck;
  /** Signed total unexplained difference across counted books; null when uncounted */
  balanceDifference?: number | null;
  reconciliationStatus: DayBookReconciliationStatus;
  preparedBy?: string;
  reviewedBy?: string;
  entryVerified: AuditWorkflowStatus;
  notes?: string;
  updatedAt?: string;
}

export type TdsReconciliationStatus = 'Reconciled' | 'Variance' | 'Pending';
export type TdsReconciliationFrequency = 'Monthly' | 'Quarterly';

export interface TdsBookingRecord {
  id: string;
  tdsRecordNumber: string; // e.g. TDS-2026-0001
  taxPeriod: string; // YYYY-MM
  natureOfPayment: string;
  payeeName: string;
  payeePan?: string; // NPWP / NIK / PAN
  transactionReference?: string;
  linkedTransactionId?: string;
  paymentDate: string; // YYYY-MM-DD
  grossPaymentBase: number;
  tdsRatePct: number;
  tdsDeducted: number;
  deductedOn?: string; // YYYY-MM-DD
  tdsPayableLedger: string;
  depositDate?: string; // YYYY-MM-DD
  challanBankReference?: string; // NTPN / Kode Billing / Bank Ref
  amountDeposited: number;
  returnFiledDate?: string; // YYYY-MM-DD
  returnReference?: string; // Nomor BPE / SPT Masa
  ledgerReconciliation: TdsReconciliationStatus;
  varianceAmount: number;
  reconciliationFrequency: TdsReconciliationFrequency;
  preparedBy?: string;
  reviewedBy?: string;
  status: AuditWorkflowStatus;
  notes?: string;
  updatedAt?: string;
}

export type PartyConfirmationStatus = 'Not Sent' | 'Pending' | 'Confirmed' | 'Disputed';
export type PartyReconciliationFrequency = 'Monthly' | 'Quarterly' | 'Yearly' | 'On Demand';

export interface PartyLedgerReconciliationRecord {
  id: string;
  reconciliationNumber: string; // e.g., PLR-2026-03-001
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  partyType: string; // Customer/Debtor, Supplier/Creditor, Employee, Bank, Other (from master catalog)
  partyName: string;
  partyPanVat?: string;
  ledgerBalance: number;
  statementBalance: number;
  difference: number; // ledgerBalance - statementBalance
  missingInvoices?: string;
  missingReceiptsPayments?: string;
  duplicateEntries?: string;
  creditDebitNotes?: string;
  unadjustedAdvances?: string;
  confirmationSent: YesNoFlag;
  confirmationDate?: string; // YYYY-MM-DD
  confirmationStatus: PartyConfirmationStatus;
  differenceReason?: string;
  adjustmentRequired: YesNoFlag;
  adjustmentEntry?: string;
  adjustmentDate?: string; // YYYY-MM-DD
  adjustedBy?: string;
  reconciliationFrequency: PartyReconciliationFrequency;
  reviewedBy?: string;
  status: AuditWorkflowStatus;
  notes?: string;
  updatedAt?: string;
}

export type PettyCashEntryType = 'Payment' | 'Replenishment' | 'Receipt' | 'Count';
export type PettyCashVarianceStatus =
  | 'Not counted'
  | 'Matched'
  | 'Short'
  | 'Over'
  | 'Under Investigation';

export interface PettyCashEntryRecord {
  id: string;
  entryNumber: string; // e.g., PC-2026-03-001
  entryDate: string; // YYYY-MM-DD
  entryType: PettyCashEntryType;
  payee: string;
  purpose: string;
  cashOut: number;
  cashIn: number;
  runningCashBalance: number;
  cashLimit: number;
  withinLimit: YesNoFlag;
  custodian: string;
  supportingDocument?: string; // Bill/Invoice, Receipt Note, Wage Sheet, Rent Record, Payment Voucher, Other
  documentReference?: string;
  voucherNumber?: string;
  approvedBy?: string;
  physicalCountDate?: string; // YYYY-MM-DD
  physicalCount: number | null; // null = Not counted (NEVER invent 0)
  countVariance: number | null; // runningCashBalance - physicalCount, null when not counted
  varianceStatus: PettyCashVarianceStatus;
  investigationNotes?: string;
  ledgerAccount: string; // e.g., '1110 - Kas Kecil'
  entryVerified: YesNoFlag;
  notes?: string;
  updatedAt?: string;
}

export interface UserFinancialData {
  transactions: Transaction[];
  accounts: Account[];
  budgets: CategoryBudget[];
  debts: Debt[];
  emergencyFund: EmergencyFundConfig;
  emergencyTransactions: EmergencyFundTransaction[];
  investments: InvestmentAsset[];
  fixedAssets?: FixedAsset[];
  recurringTransactions?: RecurringTransaction[];
  savingsGoals?: SavingsGoal[];
  investmentGoals?: InvestmentGoal[];
  monthlyClosings?: MonthlyClosingStatement[];
  sourceDocuments?: SourceDocumentRecord[];
  auditPreparationItems?: AuditPreparationItem[];
  dayBookEntries?: DayBookEntry[];
  tdsBookingPayments?: TdsBookingRecord[];
  partyReconciliations?: PartyLedgerReconciliationRecord[];
  pettyCashEntries?: PettyCashEntryRecord[];
  categorizationRules?: CategorizationRule[];
  fxRates?: Record<string, number>;
}
