import express from 'express';
import crypto from 'crypto';
import { db, pool, publicDbConnectionMetadata, isDatabaseConfigured } from '../db';
import { and, desc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import {
  users, accounts, transactions, investments,
  budgets, debts, fixedAssets, recurringTransactions, savingsGoals,
  emergencyFundConfigs, emergencyFundTransactions, investmentPriceHistory, debtPayments,
  userMasterConfigs, journalEntries, journalLines,
  monthlyClosingStatements, sourceDocumentFilings, auditPreparationItems,
  dayBookEntries, tdsBookingPayments,
  partyLedgerReconciliations, pettyCashEntries
} from '../db/schema';
import { dbLogger, formatSafeServerError } from '../utils/dbLogger';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSlidingWindowRateLimiter,
  ensureStrictUserScopedId,
  extractSessionFromRequest,
  getClientIp,
  hashPasswordAsync,
  isCsrfRequestValid,
  isSecureRequest,
  isValidUserId,
  signSessionToken,
  validateBalancedJournalPayload,
  validateLockedPeriodIntegrity,
  verifyPasswordAsync,
} from './security';
import {
  decryptTableRow,
  encryptTableRow,
  isDedicatedEncryptionKeyConfigured,
} from './fieldEncryption';

export const apiRouter = express.Router();

const authRateLimiter = createSlidingWindowRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 12,
});

function enforceAuthRateLimit(req: express.Request, res: express.Response, scope: string): boolean {
  const key = `${scope}:${getClientIp(req)}`;
  const decision = authRateLimiter.check(key);
  if (!decision.allowed) {
    res.setHeader('Retry-After', String(decision.retryAfterSeconds));
    res.status(429).json({
      error: 'Terlalu banyak percobaan autentikasi. Silakan tunggu beberapa menit lalu coba lagi.',
      retryAfterSeconds: decision.retryAfterSeconds,
    });
    return false;
  }
  return true;
}

let ensureTablesPromise: Promise<boolean> | null = null;
let fkConstraintsFixed = false;

// Health / diagnostic check
export async function ensureTablesExist(): Promise<boolean> {
  if (!isDatabaseConfigured) {
    return false;
  }

  if (ensureTablesPromise) {
    return ensureTablesPromise;
  }

  ensureTablesPromise = (async () => {
    try {
      const tableQueries = [
        `CREATE TABLE IF NOT EXISTS users (
          id text PRIMARY KEY,
          username text NOT NULL UNIQUE,
          password text NOT NULL,
          password_hash text,
          email text UNIQUE,
          full_name text NOT NULL,
          is_premium boolean DEFAULT false,
          created_at timestamp DEFAULT NOW() NOT NULL
        )`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS password text DEFAULT '***'`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS email text`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name text DEFAULT 'Pengguna'`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS role text DEFAULT 'owner'`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS is_premium boolean DEFAULT false`,
        `CREATE TABLE IF NOT EXISTS accounts (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name text NOT NULL,
          type text NOT NULL,
          starting_balance numeric(15, 2) NOT NULL,
          current_balance numeric(15, 2) NOT NULL,
          account_number text,
          credit_limit numeric(15, 2),
          used_limit numeric(15, 2),
          initial_debt numeric(15, 2),
          due_day integer,
          interest_rate numeric(5, 2),
          min_payment numeric(15, 2)
        )`,
        `ALTER TABLE accounts ADD COLUMN IF NOT EXISTS coa_code text`,
        `ALTER TABLE accounts ADD COLUMN IF NOT EXISTS opening_date text`,
        `ALTER TABLE accounts ADD COLUMN IF NOT EXISTS opening_balance_entry_id text`,
        `ALTER TABLE accounts ADD COLUMN IF NOT EXISTS entity_id text DEFAULT 'personal'`,
        `CREATE TABLE IF NOT EXISTS transactions (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          date text NOT NULL,
          account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
          type text NOT NULL,
          category text NOT NULL,
          description text NOT NULL,
          amount numeric(15, 2) NOT NULL,
          linked_debt_id text,
          linked_debt_action text,
          linked_investment_id text,
          linked_investment_action text,
          investment_cost_basis numeric(15, 2),
          investment_cost_basis_reference text,
          investment_cost_basis_confirmed_at text,
          linked_fixed_asset_id text,
          linked_fixed_asset_action text,
          linked_emergency_tx_id text,
          unit_price numeric(15, 2),
          units numeric(15, 4),
          unit_name text,
          is_adjustment boolean DEFAULT false,
          adjustment_type text,
          adjustment_period_key text,
          adjustment_rate_pct numeric(6, 2),
          adjustment_duration_days integer,
          linked_fixed_asset_adjustment_id text,
          previous_rate_effective_date text,
          coa_debit_code text,
          coa_credit_code text,
          linked_kpr_breakdown jsonb
        )`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS linked_fixed_asset_id text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS investment_cost_basis numeric(15, 2)`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS investment_cost_basis_reference text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS investment_cost_basis_confirmed_at text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS linked_fixed_asset_action text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS linked_emergency_tx_id text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS unit_price numeric(15, 2)`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS units numeric(15, 4)`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS unit_name text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS is_adjustment boolean DEFAULT false`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS adjustment_type text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS entity_id text DEFAULT 'personal'`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS receipt_storage_key text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS receipt_storage_provider text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS adjustment_period_key text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS adjustment_rate_pct numeric(6, 2)`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS adjustment_duration_days integer`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS linked_fixed_asset_adjustment_id text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS previous_rate_effective_date text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS coa_debit_code text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS coa_credit_code text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS linked_kpr_breakdown jsonb`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS linked_account_id text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS debt_disbursement_mode text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS debt_disbursement_coa_code text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS reconciliation_evidence_reference text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS reconciliation_evidence_confirmed_at text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS reconciliation_actual_balance numeric(15, 2)`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS reconciliation_recorded_balance numeric(15, 2)`,
        `CREATE TABLE IF NOT EXISTS journal_entries (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          transaction_id text,
          date text NOT NULL,
          description text NOT NULL,
          source_type text NOT NULL,
          evidence_reference text,
          evidence_confirmed_at text,
          reconciliation_actual_balance numeric(15, 2)
        )`,
        `ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS reconciliation_actual_balance numeric(15, 2)`,
        `CREATE INDEX IF NOT EXISTS journal_entries_user_date_idx ON journal_entries(user_id, date)`,
        `CREATE INDEX IF NOT EXISTS journal_entries_transaction_idx ON journal_entries(user_id, transaction_id)`,
        `CREATE TABLE IF NOT EXISTS journal_lines (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          journal_entry_id text NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
          line_number integer NOT NULL,
          coa_code text NOT NULL,
          debit numeric(15, 2) NOT NULL DEFAULT 0,
          credit numeric(15, 2) NOT NULL DEFAULT 0,
          CONSTRAINT journal_lines_one_side_only CHECK (
            debit >= 0 AND credit >= 0 AND ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0) OR (debit = 0 AND credit = 0))
          ),
          CONSTRAINT journal_lines_entry_line_unique UNIQUE (journal_entry_id, line_number)
        )`,
        `CREATE INDEX IF NOT EXISTS journal_lines_user_coa_idx ON journal_lines(user_id, coa_code)`,
        `CREATE TABLE IF NOT EXISTS recurring_transactions (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title text NOT NULL,
          type text NOT NULL,
          category text NOT NULL,
          amount numeric(15, 2) NOT NULL,
          account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
          frequency text NOT NULL,
          day_of_month integer NOT NULL,
          is_active boolean DEFAULT true NOT NULL,
          description text,
          last_processed_date text
        )`,
        `CREATE TABLE IF NOT EXISTS investments (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name text NOT NULL,
          category text NOT NULL,
          balance numeric(15, 2) NOT NULL,
          date_added text NOT NULL,
          initial_capital numeric(15, 2),
          quantity numeric(15, 4),
          unit_price numeric(15, 2),
          units numeric(15, 4),
          unit_name text,
          purchase_unit_price numeric(15, 2),
          current_unit_price numeric(15, 2),
          market_buy_price numeric(15, 2),
          dividends_or_interest numeric(15, 2)
        )`,
        `CREATE TABLE IF NOT EXISTS investment_price_history (
          id text PRIMARY KEY,
          asset_id text NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
          asset_name text NOT NULL,
          date text NOT NULL,
          unit_price numeric(15, 2) NOT NULL,
          buy_unit_price numeric(15, 2),
          previous_unit_price numeric(15, 2),
          change_percentage numeric(8, 4),
          note text
        )`,
        `CREATE TABLE IF NOT EXISTS budgets (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          category text NOT NULL,
          type text NOT NULL,
          limit_amount numeric(15, 2) NOT NULL
        )`,
        `CREATE TABLE IF NOT EXISTS debts (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name text NOT NULL,
          balance numeric(15, 2) NOT NULL,
          interest_rate numeric(5, 2) NOT NULL,
          min_payment numeric(15, 2) NOT NULL,
          purpose text NOT NULL,
          category text NOT NULL,
          due_day integer,
          due_date text,
          start_date text,
          kpr_scheme text,
          kpr_preset_id text,
          property_price numeric(15, 2),
          down_payment numeric(15, 2),
          tenor_months integer,
          fixed_rate numeric(5, 2),
          fixed_years integer,
          floating_rate numeric(5, 2),
          kpr_fees_summary jsonb,
          kpr_coa_snapshot jsonb
        )`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS due_date text`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS start_date text`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS kpr_scheme text`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS kpr_preset_id text`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS property_price numeric(15, 2)`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS down_payment numeric(15, 2)`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS tenor_months integer`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS fixed_rate numeric(5, 2)`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS fixed_years integer`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS floating_rate numeric(5, 2)`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS kpr_fees_summary jsonb`,
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS kpr_coa_snapshot jsonb`,
        `CREATE TABLE IF NOT EXISTS fixed_assets (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name text NOT NULL,
          category text NOT NULL,
          purchase_price numeric(15, 2) NOT NULL,
          acquisition_date text NOT NULL,
          annual_rate_pct numeric(6, 2) NOT NULL DEFAULT 0,
          rate_effective_date text,
          funding_mode text NOT NULL DEFAULT 'direct_record',
          linked_account_id text,
          linked_transaction_id text,
          linked_debt_id text,
          is_kpr_linked boolean DEFAULT false,
          kpr_paid_principal_lock numeric(15, 2),
          kpr_is_paid_off boolean DEFAULT false,
          manual_adjustments jsonb,
          notes text
        )`,
        `CREATE TABLE IF NOT EXISTS debt_payments (
          id text PRIMARY KEY,
          debt_id text NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
          date text NOT NULL,
          amount_paid numeric(15, 2) NOT NULL
        )`,
        `CREATE TABLE IF NOT EXISTS emergency_fund_configs (
          user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          job_stability text NOT NULL,
          dependents integer NOT NULL,
          monthly_expense numeric(15, 2) NOT NULL
        )`,
        `CREATE TABLE IF NOT EXISTS emergency_fund_transactions (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          date text NOT NULL,
          type text NOT NULL,
          amount numeric(15, 2) NOT NULL,
          location text NOT NULL,
          description text NOT NULL
        )`,
        `CREATE TABLE IF NOT EXISTS savings_goals (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title text NOT NULL,
          target_amount numeric(15, 2) NOT NULL,
          current_amount numeric(15, 2) NOT NULL,
          target_date text NOT NULL,
          category text,
          notes text
        )`,
        `CREATE TABLE IF NOT EXISTS user_master_configs (
          user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          coa_list jsonb,
          master_categories jsonb,
          kpr_presets jsonb,
          kpr_coa_mapping jsonb,
          master_change_logs jsonb,
          investment_goals jsonb,
          reference_catalog jsonb,
          sync_revision integer NOT NULL DEFAULT 1,
          updated_at timestamp DEFAULT NOW() NOT NULL
        )`,
        `ALTER TABLE user_master_configs ADD COLUMN IF NOT EXISTS sync_revision integer NOT NULL DEFAULT 1`,
        `ALTER TABLE user_master_configs ADD COLUMN IF NOT EXISTS reference_catalog jsonb`,
        `CREATE TABLE IF NOT EXISTS monthly_closing_statements (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          closing_number text NOT NULL,
          period_key text NOT NULL,
          period_start text NOT NULL,
          period_end text NOT NULL,
          entries_completed text NOT NULL DEFAULT 'Incomplete',
          cash_reconciled text NOT NULL DEFAULT 'Pending',
          bank_reconciled text NOT NULL DEFAULT 'Pending',
          party_ledgers_reconciled text NOT NULL DEFAULT 'Pending',
          inventory_reconciled text NOT NULL DEFAULT 'Pending',
          tds_reconciled text NOT NULL DEFAULT 'Pending',
          other_statutory_liabilities_reconciled text NOT NULL DEFAULT 'Pending',
          receivables_reviewed text NOT NULL DEFAULT 'Pending',
          payables_reviewed text NOT NULL DEFAULT 'Pending',
          depreciation_recorded numeric(15, 2) DEFAULT 0,
          accruals_prepayments_reviewed text NOT NULL DEFAULT 'Pending',
          vat_tax_account_reviewed text NOT NULL DEFAULT 'Pending',
          trial_balance_prepared text NOT NULL DEFAULT 'Pending',
          financial_statements_prepared text NOT NULL DEFAULT 'Pending',
          revenue numeric(15, 2) NOT NULL DEFAULT 0,
          gross_profit numeric(15, 2) NOT NULL DEFAULT 0,
          net_profit_loss numeric(15, 2) NOT NULL DEFAULT 0,
          receivables_outstanding numeric(15, 2) DEFAULT 0,
          payables_outstanding numeric(15, 2) DEFAULT 0,
          working_capital numeric(15, 2) DEFAULT 0,
          cash_flow_position numeric(15, 2) DEFAULT 0,
          financial_position text NOT NULL DEFAULT '',
          open_adjustments integer NOT NULL DEFAULT 0,
          closing_date text,
          prepared_by text NOT NULL DEFAULT '',
          reviewed_by text NOT NULL DEFAULT '',
          status text NOT NULL DEFAULT 'In progress',
          is_period_locked boolean NOT NULL DEFAULT false,
          reopened_reason text,
          notes text NOT NULL DEFAULT '',
          updated_at text
        )`,
        `CREATE INDEX IF NOT EXISTS monthly_closing_user_period_idx ON monthly_closing_statements(user_id, period_key)`,
        `CREATE TABLE IF NOT EXISTS source_document_filings (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          document_reference text NOT NULL,
          document_type text NOT NULL,
          document_number text NOT NULL DEFAULT '',
          document_date text NOT NULL,
          party_name text NOT NULL DEFAULT '',
          party_tax_id text,
          amount numeric(15, 2) NOT NULL DEFAULT 0,
          currency text NOT NULL DEFAULT 'IDR',
          tax_amount numeric(15, 2) DEFAULT 0,
          tds_amount numeric(15, 2) DEFAULT 0,
          source_department text NOT NULL DEFAULT 'Finance',
          index_key text NOT NULL DEFAULT '',
          storage_location text NOT NULL DEFAULT '',
          retention_period text NOT NULL DEFAULT '10 tahun',
          linked_voucher text,
          linked_transaction_id text,
          document_availability text NOT NULL DEFAULT 'Original on file',
          verification_status text NOT NULL DEFAULT 'Not started',
          verified_by text,
          verified_date text,
          notes text,
          updated_at text
        )`,
        `CREATE INDEX IF NOT EXISTS source_document_user_date_idx ON source_document_filings(user_id, document_date)`,
        `CREATE TABLE IF NOT EXISTS audit_preparation_items (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          audit_item text NOT NULL,
          section text NOT NULL,
          document_required text NOT NULL DEFAULT '',
          reference_location text NOT NULL DEFAULT '',
          period_covered text NOT NULL DEFAULT '',
          requested_date text NOT NULL,
          received_date text,
          days_pending integer DEFAULT 0,
          prepared_by text NOT NULL DEFAULT '',
          reviewed_by text NOT NULL DEFAULT '',
          query_raised text NOT NULL DEFAULT 'No',
          query_detail text,
          auditor_note text,
          adjustment_required text NOT NULL DEFAULT 'No',
          adjustment_reference text,
          adjusted text NOT NULL DEFAULT 'Not Required',
          status text NOT NULL DEFAULT 'Not started',
          notes text,
          updated_at text
        )`,
        `CREATE INDEX IF NOT EXISTS audit_prep_user_status_idx ON audit_preparation_items(user_id, status)`,
        `CREATE TABLE IF NOT EXISTS day_book_entries (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          entry_number text NOT NULL,
          entry_date text NOT NULL,
          row_type text NOT NULL DEFAULT 'Day Summary',
          book_section text NOT NULL DEFAULT 'All Books',
          transaction_reference text,
          voucher_number text,
          party text,
          narration text,
          mode text,
          cash_in numeric(15, 2) NOT NULL DEFAULT 0,
          cash_out numeric(15, 2) NOT NULL DEFAULT 0,
          opening_cash_balance numeric(15, 2) NOT NULL DEFAULT 0,
          cash_closing_balance numeric(15, 2) NOT NULL DEFAULT 0,
          bank_in numeric(15, 2) NOT NULL DEFAULT 0,
          bank_out numeric(15, 2) NOT NULL DEFAULT 0,
          opening_bank_balance numeric(15, 2) NOT NULL DEFAULT 0,
          bank_closing_balance numeric(15, 2) NOT NULL DEFAULT 0,
          digital_in numeric(15, 2) NOT NULL DEFAULT 0,
          digital_out numeric(15, 2) NOT NULL DEFAULT 0,
          opening_digital_balance numeric(15, 2) NOT NULL DEFAULT 0,
          digital_closing_balance numeric(15, 2) NOT NULL DEFAULT 0,
          counted_cash_balance numeric(15, 2),
          counted_bank_balance numeric(15, 2),
          counted_digital_balance numeric(15, 2),
          debit_credit_presentation text NOT NULL DEFAULT '',
          source_documents text,
          duplicate_check text NOT NULL DEFAULT 'Not Checked',
          balance_difference numeric(15, 2),
          reconciliation_status text NOT NULL DEFAULT 'Unknown',
          prepared_by text,
          reviewed_by text,
          entry_verified text NOT NULL DEFAULT 'Not started',
          notes text,
          updated_at text
        )`,
        `CREATE INDEX IF NOT EXISTS day_book_user_date_idx ON day_book_entries(user_id, entry_date)`,
        `CREATE TABLE IF NOT EXISTS tds_booking_payments (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          tds_record_number text NOT NULL,
          tax_period text NOT NULL,
          nature_of_payment text NOT NULL,
          payee_name text NOT NULL DEFAULT '',
          payee_pan text,
          transaction_reference text,
          linked_transaction_id text,
          payment_date text NOT NULL,
          gross_payment_base numeric(15, 2) NOT NULL DEFAULT 0,
          tds_rate_pct numeric(8, 4) NOT NULL DEFAULT 0,
          tds_deducted numeric(15, 2) NOT NULL DEFAULT 0,
          deducted_on text,
          tds_payable_ledger text NOT NULL DEFAULT 'Utang Pajak / PPh',
          deposit_date text,
          challan_bank_reference text,
          amount_deposited numeric(15, 2) NOT NULL DEFAULT 0,
          return_filed_date text,
          return_reference text,
          ledger_reconciliation text NOT NULL DEFAULT 'Pending',
          variance_amount numeric(15, 2) NOT NULL DEFAULT 0,
          reconciliation_frequency text NOT NULL DEFAULT 'Monthly',
          prepared_by text,
          reviewed_by text,
          status text NOT NULL DEFAULT 'Not started',
          notes text,
          updated_at text
        )`,
        `CREATE INDEX IF NOT EXISTS tds_booking_user_period_idx ON tds_booking_payments(user_id, tax_period)`,
        `CREATE TABLE IF NOT EXISTS party_ledger_reconciliations (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          reconciliation_number text NOT NULL,
          period_start text NOT NULL,
          period_end text NOT NULL,
          party_type text NOT NULL DEFAULT 'Bank',
          party_name text NOT NULL,
          party_pan_vat text,
          ledger_balance numeric(15, 2) NOT NULL DEFAULT 0,
          statement_balance numeric(15, 2) NOT NULL DEFAULT 0,
          difference numeric(15, 2) NOT NULL DEFAULT 0,
          missing_invoices text,
          missing_receipts_payments text,
          duplicate_entries text,
          credit_debit_notes text,
          unadjusted_advances text,
          confirmation_sent text NOT NULL DEFAULT 'No',
          confirmation_date text,
          confirmation_status text NOT NULL DEFAULT 'Not Sent',
          difference_reason text,
          adjustment_required text NOT NULL DEFAULT 'No',
          adjustment_entry text,
          adjustment_date text,
          adjusted_by text,
          reconciliation_frequency text NOT NULL DEFAULT 'Monthly',
          reviewed_by text,
          status text NOT NULL DEFAULT 'Not started',
          notes text,
          updated_at text
        )`,
        `CREATE INDEX IF NOT EXISTS party_recon_user_period_idx ON party_ledger_reconciliations(user_id, period_end)`,
        `CREATE TABLE IF NOT EXISTS petty_cash_entries (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          entry_number text NOT NULL,
          entry_date text NOT NULL,
          entry_type text NOT NULL DEFAULT 'Payment',
          payee text NOT NULL DEFAULT '',
          purpose text NOT NULL DEFAULT '',
          cash_out numeric(15, 2) NOT NULL DEFAULT 0,
          cash_in numeric(15, 2) NOT NULL DEFAULT 0,
          running_cash_balance numeric(15, 2) NOT NULL DEFAULT 0,
          cash_limit numeric(15, 2) NOT NULL DEFAULT 0,
          within_limit text NOT NULL DEFAULT 'Yes',
          custodian text NOT NULL DEFAULT '',
          supporting_document text,
          document_reference text,
          voucher_number text,
          approved_by text,
          physical_count_date text,
          physical_count numeric(15, 2),
          count_variance numeric(15, 2),
          variance_status text NOT NULL DEFAULT 'Not counted',
          investigation_notes text,
          ledger_account text NOT NULL DEFAULT '1110 - Kas Kecil',
          entry_verified text NOT NULL DEFAULT 'No',
          notes text,
          updated_at text
        )`,
        `CREATE INDEX IF NOT EXISTS petty_cash_user_date_idx ON petty_cash_entries(user_id, entry_date)`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS receipt_type text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS reversal_of_tx_id text`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS investment_fee_or_tax numeric(15, 2)`,
        `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS investment_tax_treatment text`,
        `ALTER TABLE investments ADD COLUMN IF NOT EXISTS market_buy_price numeric(15, 2)`,
        `ALTER TABLE investment_price_history ADD COLUMN IF NOT EXISTS buy_unit_price numeric(15, 2)`
      ];

      for (const q of tableQueries) {
        try {
          await pool.query(q);
        } catch (singleErr: any) {
          dbLogger.warn('Table initialization sub-query skipped', {
            action: 'ensureTablesExist',
            statusCode: singleErr?.code ? Number(singleErr.code) || 0 : 0,
          });
        }
      }

      // S3 Hardening: seed demo user ONLY in non-production or when explicitly enabled via SEED_DEMO_USER=true
      if (process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_USER === 'true') {
        try {
          const demoPassword = (process.env.DEMO_USER_PASSWORD || '123456').trim();
          const defaultDemoHash = await hashPasswordAsync(demoPassword);
          await pool.query(
            `INSERT INTO users (id, username, password, password_hash, email, full_name, is_premium)
             VALUES ($1, $2, '***', $3, $4, $5, true)
             ON CONFLICT DO NOTHING`,
            ['user-ariesd', 'ariesD', defaultDemoHash, 'ariesd@nusantara.app', 'Aries D']
          );
        } catch {
          // Ignore if seed user already exists
        }
      }

      await fixFkConstraints();

      dbLogger.info('Database tables verified successfully', { action: 'ensureTablesExist' });
      return true;
    } catch (err: any) {
      dbLogger.error('Failed to auto-create tables in PostgreSQL', err, { action: 'ensureTablesExist' });
      ensureTablesPromise = null;
      return false;
    }
  })();

  return ensureTablesPromise;
}

export async function ensureUserExists(userId: string, fullName?: string, username?: string): Promise<void> {
  if (!userId) return;
  try {
    const cleanId = String(userId).trim();
    if (!cleanId) return;

    await ensureTablesExist();

    const userCheck = await pool.query('SELECT id FROM users WHERE id = $1 LIMIT 1', [cleanId]);
    if (userCheck.rows.length === 0) {
      const displayUsername = username || (cleanId.startsWith('user-local-')
        ? cleanId.replace('user-local-', '')
        : cleanId.startsWith('user-')
          ? cleanId.replace('user-', '')
          : cleanId);

      const name = fullName || `Pengguna (${displayUsername})`;
      const email = `${cleanId}@nusantara.app`;

      dbLogger.info('Auto-provisioning missing user record in PostgreSQL', { action: 'ensureUserExists' });

      try {
        await pool.query(`
          INSERT INTO users (id, username, password, password_hash, email, full_name, is_premium)
          VALUES ($1, $2, '***', NULL, $3, $4, true)
          ON CONFLICT DO NOTHING
        `, [cleanId, cleanId, email, name]);
      } catch {
        // Fallback in case of unique constraint violation on username or email
        const uniqueSuffix = Date.now().toString(36);
        await pool.query(`
          INSERT INTO users (id, username, password, password_hash, email, full_name, is_premium)
          VALUES ($1, $2, '***', NULL, $3, $4, true)
          ON CONFLICT DO NOTHING
        `, [cleanId, `${cleanId}_${uniqueSuffix}`, `${cleanId}_${uniqueSuffix}@nusantara.app`, name]);
      }

      dbLogger.info('User record provisioned in PostgreSQL', { action: 'ensureUserExists' });
    }
  } catch (err: any) {
    dbLogger.error('Failed to provision user record in PostgreSQL', err, { action: 'ensureUserExists' });
  }
}

export async function fixFkConstraints(): Promise<void> {
  if (fkConstraintsFixed) return;
  fkConstraintsFixed = true;

  try {
    // 1. Query all foreign key constraints in public schema
    const fkRes = await pool.query(`
      SELECT 
        c.conname AS constraint_name,
        cl.relname AS table_name
      FROM pg_constraint c
      JOIN pg_class cl ON c.conrelid = cl.oid
      JOIN pg_namespace n ON cl.relnamespace = n.oid
      WHERE c.contype = 'f' 
        AND n.nspname = 'public'
    `);

    // 2. Drop all foreign key constraints
    for (const row of fkRes.rows) {
      const cName = row.constraint_name;
      const tName = row.table_name;
      if (cName && tName) {
        try {
          await pool.query(`ALTER TABLE "${tName}" DROP CONSTRAINT IF EXISTS "${cName}" CASCADE`);
        } catch (e: any) {
          const msg = e?.message || String(e);
          if (!msg.includes('must be owner')) {
            dbLogger.warn('Skipped dropping FK constraint', { action: 'fixFkConstraints', table: tName });
          }
        }
      }
    }

    // 3. Clean any orphaned rows before adding FK constraints
    await pool.query(`DELETE FROM transactions WHERE account_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM accounts WHERE accounts.id = transactions.account_id)`);
    await pool.query(`DELETE FROM recurring_transactions WHERE account_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM accounts WHERE accounts.id = recurring_transactions.account_id)`);
    await pool.query(`DELETE FROM debt_payments WHERE debt_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM debts WHERE debts.id = debt_payments.debt_id)`);
    await pool.query(`DELETE FROM investment_price_history WHERE asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM investments WHERE investments.id = investment_price_history.asset_id)`);

    // 4. Re-add foreign key constraints with ON DELETE CASCADE
    const addFks = [
      `ALTER TABLE accounts ADD CONSTRAINT accounts_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`,
      `ALTER TABLE transactions ADD CONSTRAINT transactions_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`,
      `ALTER TABLE transactions ADD CONSTRAINT transactions_account_id_fk FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE`,
      `ALTER TABLE recurring_transactions ADD CONSTRAINT recurring_transactions_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`,
      `ALTER TABLE recurring_transactions ADD CONSTRAINT recurring_transactions_account_id_fk FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE`,
      `ALTER TABLE debts ADD CONSTRAINT debts_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`,
      `ALTER TABLE debt_payments ADD CONSTRAINT debt_payments_debt_id_fk FOREIGN KEY (debt_id) REFERENCES debts(id) ON DELETE CASCADE`,
      `ALTER TABLE investments ADD CONSTRAINT investments_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`,
      `ALTER TABLE investment_price_history ADD CONSTRAINT investment_price_history_asset_id_fk FOREIGN KEY (asset_id) REFERENCES investments(id) ON DELETE CASCADE`,
      `ALTER TABLE budgets ADD CONSTRAINT budgets_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`,
      `ALTER TABLE savings_goals ADD CONSTRAINT savings_goals_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`,
      `ALTER TABLE emergency_fund_configs ADD CONSTRAINT emergency_fund_configs_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`,
      `ALTER TABLE emergency_fund_transactions ADD CONSTRAINT emergency_fund_transactions_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
    ];

    for (const addQ of addFks) {
      try {
        await pool.query(addQ);
      } catch (e: any) {
        const msg = e?.message || String(e);
        if (!msg.includes('must be owner') && !msg.includes('already exists')) {
          dbLogger.warn('Skipped re-adding FK constraint', { action: 'fixFkConstraints' });
        }
      }
    }
  } catch (err: any) {
    dbLogger.warn('Error in fixFkConstraints', { action: 'fixFkConstraints' });
  }
}

// Call ensureTablesExist immediately on startup
ensureTablesExist().catch(err => {
  console.error('[DB Startup] Error running ensureTablesExist:', formatSafeServerError(err));
});

// Guard middleware so unconfigured Neon URLs fail fast with a clear diagnostic message
apiRouter.use((req, res, next) => {
  if (req.path === '/health') {
    return next();
  }
  if (!isDatabaseConfigured) {
    return res.status(503).json({
      success: false,
      error: 'Database PostgreSQL belum dikonfigurasi',
      details: 'Silakan tambahkan konfigurasi database pada environment/Secrets server.',
      connection: publicDbConnectionMetadata,
    });
  }
  return next();
});

apiRouter.get('/health', async (req, res) => {
  const startTime = Date.now();
  if (!isDatabaseConfigured) {
    return res.status(503).json({
      status: 'error',
      database: 'disconnected',
      latencyMs: Date.now() - startTime,
      details: 'Database belum dikonfigurasi di environment server.',
      connection: publicDbConnectionMetadata,
      timestamp: new Date().toISOString()
    });
  }

  try {
    await db.execute(sql`SELECT 1 as ping`);
    const latencyMs = Date.now() - startTime;

    // Check if table users exists
    let tableReady = true;
    let tableNote = 'Koneksi database PostgreSQL berjalan normal.';
    try {
      await db.select({ id: users.id }).from(users).limit(1);
    } catch {
      tableReady = false;
      tableNote = `Koneksi database aktif (${latencyMs}ms), skema sedang disiapkan.`;
      // Attempt auto-creation in background
      ensureTablesExist();
    }

    dbLogger.info('Database health check ping successful', {
      action: 'health',
      latencyMs,
      tableReady,
      sslEnabled: publicDbConnectionMetadata.sslEnabled,
    });
    res.json({
      status: 'ok',
      database: tableReady ? 'connected' : 'table_warning',
      latencyMs,
      details: tableNote,
      connection: publicDbConnectionMetadata,
      timestamp: new Date().toISOString()
    });
  } catch (error: any) {
    const latencyMs = Date.now() - startTime;
    dbLogger.error('Database health check failed', error, { action: 'health' });
    res.status(500).json({
      status: 'error',
      database: 'disconnected',
      latencyMs,
      details: 'Gagal terhubung ke layanan database saat ini.',
      connection: publicDbConnectionMetadata,
      timestamp: new Date().toISOString()
    });
  }
});

// Endpoint to fetch sanitized recent DB operational logs (requires signed HttpOnly session)
apiRouter.get('/logs', async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ success: false, error: 'Unauthorized: sesi autentikasi diperlukan' });
  }
  try {
    const limit = Math.min(Number(req.query.limit) || 5, 20);
    const logs = dbLogger.getRecentLogs(limit, session.userId);
    res.json({ logs });
  } catch (error: any) {
    console.error('GET /logs Error:', formatSafeServerError(error));
    res.status(500).json({ error: 'Failed to retrieve operational logs' });
  }
});

const ALLOWED_SCHEMA_TABLES = new Set([
  'users',
  'accounts',
  'transactions',
  'investments',
  'budgets',
  'debts',
  'fixed_assets',
  'recurring_transactions',
  'savings_goals',
  'emergency_fund_configs',
  'emergency_fund_transactions',
  'investment_price_history',
  'debt_payments',
  'user_master_configs',
  'journal_entries',
  'journal_lines',
  'monthly_closing_statements',
  'source_document_filings',
  'audit_preparation_items',
  'day_book_entries',
  'tds_booking_payments',
  'party_ledger_reconciliations',
  'petty_cash_entries',
]);

// Endpoint to inspect table schema (requires signed HttpOnly session)
apiRouter.get('/schema', async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ success: false, error: 'Unauthorized: sesi autentikasi diperlukan' });
  }
  try {
    const tableName = String(req.query.tableName || req.query.table || 'users').trim().toLowerCase();
    if (!ALLOWED_SCHEMA_TABLES.has(tableName)) {
      return res.status(400).json({ success: false, error: 'Nama tabel tidak diizinkan untuk inspeksi skema' });
    }
    const result = await pool.query(`
      SELECT column_name, data_type, is_nullable, column_default 
      FROM information_schema.columns 
      WHERE table_name = $1
      ORDER BY ordinal_position
    `, [tableName]);

    res.json({
      success: true,
      tableName,
      columns: result.rows
    });
  } catch (error: any) {
    console.error("GET /schema Error:", formatSafeServerError(error));
    res.status(500).json({
      success: false,
      error: 'Failed to inspect table schema'
    });
  }
});

// Endpoint to inspect authenticated user record for DatabaseDiagnostics (password fields redacted)
apiRouter.get('/inspect-users', async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ success: false, error: 'Unauthorized: sesi autentikasi diperlukan' });
  }
  const authUserId = session.userId;
  try {
    const result = await pool.query(`
      SELECT 
        id, 
        username, 
        email, 
        full_name, 
        is_premium, 
        created_at,
        CASE WHEN password IS NOT NULL THEN '••••••••' ELSE NULL END AS password,
        CASE WHEN password_hash IS NOT NULL THEN '[TERLINDUNGI]' ELSE NULL END AS password_hash
      FROM users 
      WHERE id = $1
      ORDER BY created_at DESC 
      LIMIT 1
    `, [authUserId]);
    res.json({
      success: true,
      rows: result.rows,
      rowCount: result.rowCount,
      fields: result.fields ? result.fields.map((f: any) => f.name) : []
    });
  } catch (error: any) {
    console.error("GET /inspect-users Error:", formatSafeServerError(error));
    res.status(500).json({
      success: false,
      error: 'Failed to inspect users table records'
    });
  }
});

// Endpoint to auto-fix missing columns in users table if needed (requires signed HttpOnly session)
apiRouter.post('/fix-users-schema', async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ success: false, error: 'Unauthorized: sesi autentikasi diperlukan' });
  }
  try {
    await pool.query(`
      ALTER TABLE users 
      ADD COLUMN IF NOT EXISTS password_hash VARCHAR,
      ADD COLUMN IF NOT EXISTS email VARCHAR,
      ADD COLUMN IF NOT EXISTS is_premium BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS password TEXT;
    `);
    res.json({
      success: true,
      message: 'Berhasil menyelaraskan skema tabel users. Seluruh kolom pendukung telah tersedia.'
    });
  } catch (error: any) {
    console.error("POST /fix-users-schema Error:", formatSafeServerError(error));
    res.status(500).json({
      success: false,
      error: 'Gagal memperbarui skema tabel users'
    });
  }
});

// Destructive endpoint disabled by default unless ALLOW_DESTRUCTIVE_DB_REBUILD=true
apiRouter.post('/rebuild-schema', async (req, res) => {
  if (process.env.ALLOW_DESTRUCTIVE_DB_REBUILD !== 'true') {
    return res.status(403).json({
      success: false,
      error: 'Forbidden: Destructive schema rebuild dinonaktifkan demi keamanan database.'
    });
  }
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ success: false, error: 'Unauthorized: sesi autentikasi diperlukan' });
  }
  try {
    dbLogger.info('Rebuilding database schema for users table', { action: 'rebuild-schema' });
    await pool.query(`
      DROP TABLE IF EXISTS users CASCADE;
      CREATE TABLE users (
        id text PRIMARY KEY,
        username text NOT NULL UNIQUE,
        password text NOT NULL DEFAULT '***',
        password_hash text,
        email text UNIQUE,
        full_name text NOT NULL DEFAULT 'Pengguna',
        is_premium boolean DEFAULT false,
        created_at timestamp DEFAULT NOW() NOT NULL
      );
    `);

    res.json({
      success: true,
      message: 'Berhasil membuat ulang skema tabel users.'
    });
  } catch (error: any) {
    console.error("POST /rebuild-schema Error:", formatSafeServerError(error));
    res.status(500).json({
      success: false,
      error: 'Gagal membuat ulang skema database'
    });
  }
});

apiRouter.post('/auth/register', async (req, res) => {
  if (!enforceAuthRateLimit(req, res, 'register')) return;
  dbLogger.info('Registration request received', { action: 'auth_register' });

  try {
    const { username, password, fullName, email } = req.body || {};
    const cleanUsername = String(username || '').trim();
    const cleanPassword = String(password || '').trim();
    const cleanFullName = String(fullName || '').trim();
    const cleanEmail = String(email || '').trim();

    if (!cleanUsername || !cleanPassword || !cleanFullName) {
      dbLogger.info('Registration rejected: missing required fields', { action: 'auth_register' });
      return res.status(400).json({ error: 'Username, password, dan nama lengkap wajib diisi' });
    }
    if (cleanPassword.length < 6) {
      return res.status(400).json({ error: 'Password minimal 6 karakter demi keamanan akun.' });
    }

    const lowerUsername = cleanUsername.toLowerCase();
    const lowerEmail = cleanEmail.toLowerCase();
    const conditions = [sql`lower(trim(${users.username})) = ${lowerUsername}`];
    if (lowerEmail) {
      conditions.push(sql`lower(trim(${users.email})) = ${lowerEmail}`);
    }

    await ensureTablesExist();
    let existingUser: any[] = [];
    try {
      existingUser = await db.select().from(users).where(or(...conditions));
    } catch (checkErr: any) {
      dbLogger.error('Database query error while checking existing user', checkErr, { action: 'auth_register' });
    }

    if (existingUser && existingUser.length > 0) {
      dbLogger.info('Registration rejected: duplicate account identifier', { action: 'auth_register' });
      return res.status(400).json({
        error: 'Username atau Email sudah terdaftar dalam sistem',
        details: 'Akun dengan data tersebut sudah terdaftar. Silakan gunakan akun lain atau login.'
      });
    }

    const id = `user-${crypto.randomUUID()}`;
    const userEmail = cleanEmail || `${cleanUsername}@nusantara.app`;

    try {
      const hashedPassword = await hashPasswordAsync(cleanPassword);
      await db.insert(users).values({
        id,
        username: cleanUsername,
        password: '***',
        passwordHash: hashedPassword,
        email: userEmail,
        fullName: cleanFullName,
      });
      dbLogger.info('User registered successfully', { action: 'auth_register' });
    } catch (insertErr: any) {
      dbLogger.error('Database insert constraint violation on registration', insertErr, {
        action: 'auth_register',
      });
      const errStr = String(insertErr || '').toLowerCase();
      if (insertErr?.code === '23505' || errStr.includes('unique') || errStr.includes('duplicate')) {
        return res.status(400).json({
          error: 'Username atau Email sudah terdaftar dalam sistem',
          details: 'Username atau Email tersebut telah digunakan oleh akun lain.'
        });
      }
      throw insertErr;
    }

    const sessionToken = signSessionToken({
      userId: id,
      username: cleanUsername,
      fullName: cleanFullName,
      email: userEmail,
    });
    res.setHeader(
      'Set-Cookie',
      buildSessionCookieHeader(sessionToken, { isSecureContext: isSecureRequest(req) })
    );
    res.json({
      success: true,
      user: { id, username: cleanUsername, fullName: cleanFullName, email: userEmail },
      sessionToken,
    });
  } catch (error: any) {
    dbLogger.error('Database registration error', error, { action: 'auth_register' });
    const errMsg = error?.message || '';
    if (errMsg.toLowerCase().includes('failed query') || errMsg.toLowerCase().includes('unique') || errMsg.toLowerCase().includes('duplicate')) {
      return res.status(400).json({
        error: 'Username atau Email sudah terdaftar dalam sistem',
        details: 'Gagal mendaftar karena username atau email sudah digunakan.'
      });
    }
    res.status(500).json({
      error: 'Terjadi kendala pada server database',
      details: 'Gagal terhubung atau memproses pendaftaran. Silakan coba beberapa saat lagi.'
    });
  }
});

apiRouter.post('/auth/login', async (req, res) => {
  if (!enforceAuthRateLimit(req, res, 'login')) return;
  try {
    const { username, email, password } = req.body || {};
    const cleanIdentifier = String(username || email || '').trim();
    const cleanPassword = String(password || '').trim();

    if (!cleanIdentifier || !cleanPassword) {
      dbLogger.info('Login rejected: missing credentials', { action: 'auth_login' });
      return res.status(400).json({ error: 'Username/Email dan Password wajib diisi' });
    }

    const lowerIdentifier = cleanIdentifier.toLowerCase();
    let foundUsers: any[] = [];
    try {
      foundUsers = await db.select().from(users).where(
        or(
          sql`lower(trim(${users.username})) = ${lowerIdentifier}`,
          sql`lower(trim(${users.email})) = ${lowerIdentifier}`
        )
      );
    } catch (queryErr: any) {
      dbLogger.error('Database query error during login; attempting table check', queryErr, { action: 'auth_login' });

      await ensureTablesExist();

      try {
        foundUsers = await db.select().from(users).where(
          or(
            sql`lower(trim(${users.username})) = ${lowerIdentifier}`,
            sql`lower(trim(${users.email})) = ${lowerIdentifier}`
          )
        );
      } catch (retryErr: any) {
        dbLogger.error('Retry login query failed', retryErr, { action: 'auth_login' });
        return res.status(500).json({
          error: 'Gagal mengeksekusi query database PostgreSQL',
          details: 'Terjadi masalah pada koneksi ke database server.'
        });
      }
    }

    if (!foundUsers || foundUsers.length === 0) {
      dbLogger.info('Login rejected: invalid credentials', { action: 'auth_login' });
      return res.status(401).json({ error: 'Username/Email atau Password tidak cocok' });
    }

    const u = foundUsers[0];
    const { valid: passwordValid, needsRehash } = await verifyPasswordAsync(cleanPassword, u.passwordHash, u.password);
    if (!passwordValid) {
      dbLogger.info('Login rejected: invalid credentials', { action: 'auth_login' });
      return res.status(401).json({ error: 'Username/Email atau Password tidak cocok' });
    }

    if (needsRehash) {
      try {
        const nextHash = await hashPasswordAsync(cleanPassword);
        await db.update(users).set({
          password: '***',
          passwordHash: nextHash,
        }).where(eq(users.id, u.id));
      } catch (rehashErr) {
        dbLogger.error('Failed to upgrade legacy password hash on login', rehashErr, { action: 'auth_login' });
      }
    }

    const sessionToken = signSessionToken({
      userId: u.id,
      username: u.username,
      fullName: u.fullName,
      email: u.email || '',
    });
    res.setHeader(
      'Set-Cookie',
      buildSessionCookieHeader(sessionToken, { isSecureContext: isSecureRequest(req) })
    );
    dbLogger.info('Login successful', { action: 'auth_login' });
    res.json({
      success: true,
      user: { id: u.id, username: u.username, fullName: u.fullName, email: u.email },
      sessionToken,
    });
  } catch (error: any) {
    dbLogger.error('Login authentication error', error, { action: 'auth_login' });
    res.status(500).json({
      error: 'Gagal melakukan otentikasi login',
      details: 'Terjadi kesalahan sistem. Silakan coba beberapa saat lagi.'
    });
  }
});

apiRouter.post('/auth/forgot-password', async (req, res) => {
  if (!enforceAuthRateLimit(req, res, 'forgot')) return;
  try {
    const { identifier } = req.body || {};
    const cleanIdentifier = String(identifier || '').trim();

    if (!cleanIdentifier) {
      dbLogger.info('Forgot password request missing identifier', { action: 'auth_forgot_password' });
      return res.status(400).json({ error: 'Username atau Email wajib diisi' });
    }

    const lowerIdentifier = cleanIdentifier.toLowerCase();
    let foundUsers: any[] = [];
    try {
      foundUsers = await db.select({ id: users.id }).from(users).where(
        or(
          sql`lower(trim(${users.username})) = ${lowerIdentifier}`,
          sql`lower(trim(${users.email})) = ${lowerIdentifier}`
        )
      );
    } catch (queryErr: any) {
      dbLogger.error('Database query error during forgot password lookup', queryErr, { action: 'auth_forgot_password' });
      return res.status(500).json({
        error: 'Gagal terhubung ke database server',
        details: 'Terjadi kendala koneksi ke database. Silakan coba beberapa saat lagi.'
      });
    }

    if (foundUsers && foundUsers.length > 0) {
      dbLogger.info('Password reset request processed', { action: 'auth_forgot_password' });
    } else {
      dbLogger.info('Password reset request completed', { action: 'auth_forgot_password' });
    }

    // Always return identical neutral response to prevent account enumeration
    res.json({
      success: true,
      message: 'Jika akun terdaftar, instruksi pemulihan password telah diproses.'
    });
  } catch (error: any) {
    dbLogger.error('Forgot password endpoint error', error, { action: 'auth_forgot_password' });
    res.status(500).json({
      error: 'Gagal memproses permintaan reset password',
      details: 'Terjadi kesalahan sistem. Silakan coba beberapa saat lagi.'
    });
  }
});

// Return current authenticated user from verified HttpOnly cookie
apiRouter.get('/auth/me', async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ authenticated: false, error: 'Sesi belum aktif atau telah kedaluwarsa.' });
  }
  try {
    await ensureTablesExist();
    const rows = await db
      .select({
        id: users.id,
        username: users.username,
        fullName: users.fullName,
        email: users.email,
      })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (rows.length === 0) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res.status(401).json({ authenticated: false, error: 'Akun sesi tidak lagi ditemukan.' });
    }
    const refreshedToken = signSessionToken({
      userId: rows[0].id,
      username: rows[0].username,
      fullName: rows[0].fullName,
      email: rows[0].email || '',
    });
    res.json({ authenticated: true, user: rows[0], sessionToken: refreshedToken });
  } catch (error: any) {
    dbLogger.error('GET /auth/me error', error, { action: 'auth_me' });
    res.status(500).json({ error: 'Gagal memeriksa sesi aktif.' });
  }
});

// Clear HttpOnly session cookie on logout
apiRouter.post('/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
  res.json({ success: true });
});

// Authenticated password change endpoint (UU PDP / account security)
apiRouter.post('/auth/change-password', async (req, res) => {
  if (!isCsrfRequestValid(req)) {
    return res.status(403).json({ error: 'Permintaan tidak valid (CSRF check gagal).' });
  }
  const session = extractSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'Unauthorized: silakan login terlebih dahulu.' });
  }
  try {
    const currentPassword = String(req.body?.currentPassword || '').trim();
    const newPassword = String(req.body?.newPassword || '').trim();
    if (!currentPassword || newPassword.length < 6) {
      return res.status(400).json({
        error: 'Password saat ini wajib diisi dan password baru minimal 6 karakter.',
      });
    }
    const found = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (found.length === 0) {
      return res.status(404).json({ error: 'Akun tidak ditemukan.' });
    }
    const { valid } = await verifyPasswordAsync(currentPassword, found[0].passwordHash, found[0].password);
    if (!valid) {
      return res.status(401).json({ error: 'Password saat ini tidak cocok.' });
    }
    const nextHash = await hashPasswordAsync(newPassword);
    await db
      .update(users)
      .set({ password: '***', passwordHash: nextHash })
      .where(eq(users.id, session.userId));
    res.json({ success: true, message: 'Password berhasil diperbarui.' });
  } catch (error: any) {
    dbLogger.error('Change password error', error, { action: 'auth_change_password', ownerUserId: session.userId });
    res.status(500).json({ error: 'Gagal memperbarui password.' });
  }
});

// UU PDP Right to Erasure: permanently delete authenticated user & cascade all 23 tables (S10)
apiRouter.delete('/me', async (req, res) => {
  if (!isCsrfRequestValid(req)) {
    return res.status(403).json({ error: 'Permintaan tidak valid (CSRF check gagal).' });
  }
  const session = extractSessionFromRequest(req);
  if (!session || !isValidUserId(session.userId)) {
    return res.status(401).json({ error: 'Unauthorized: silakan login terlebih dahulu.' });
  }
  try {
    const confirmText = String(req.body?.confirmText || '').trim().toUpperCase();
    const password = String(req.body?.password || '').trim();
    if (confirmText !== 'HAPUS AKUN') {
      return res.status(400).json({
        error: 'Ketik persis "HAPUS AKUN" untuk mengonfirmasi penghapusan akun permanen.',
      });
    }

    const found = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (found.length === 0) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res.status(404).json({ error: 'Akun tidak ditemukan.' });
    }

    const u = found[0];
    // For local password accounts (not google-oauth random hash without password), verify password if supplied or required
    const isGoogleAccount = String(u.id).startsWith('user-google-');
    if (!isGoogleAccount) {
      if (!password) {
        return res.status(400).json({ error: 'Password saat ini wajib diisi untuk menghapus akun permanen.' });
      }
      const { valid } = await verifyPasswordAsync(password, u.passwordHash, u.password);
      if (!valid) {
        return res.status(401).json({ error: 'Password tidak cocok. Penghapusan akun dibatalkan.' });
      }
    }

    await db.delete(users).where(eq(users.id, session.userId));
    res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
    dbLogger.info('Account permanently deleted by owner (UU PDP)', {
      action: 'delete_account',
      ownerUserId: session.userId,
    });
    res.json({ success: true, message: 'Akun dan seluruh data terkait telah dihapus secara permanen.' });
  } catch (error: any) {
    dbLogger.error('DELETE /me error', error, { action: 'delete_account', ownerUserId: session.userId });
    res.status(500).json({ error: 'Gagal menghapus akun saat ini. Silakan coba lagi.' });
  }
});

// Strict authentication middleware: derives userId ONLY from verified session token (Bearer or HttpOnly cookie)
apiRouter.use(async (req, res, next) => {
  if (req.path.startsWith('/auth/') || req.path === '/health') {
    return next();
  }

  if (!isCsrfRequestValid(req)) {
    return res.status(403).json({
      error: 'Permintaan lintas-asal tidak diizinkan.',
      code: 'CSRF_CHECK_FAILED',
    });
  }

  const session = extractSessionFromRequest(req);
  if (!session || !isValidUserId(session.userId)) {
    return res.status(401).json({
      error: 'Sesi login Anda telah berakhir atau tidak valid. Silakan login kembali.',
      code: 'AUTH_SESSION_REQUIRED',
    });
  }

  (req as any).userId = session.userId;
  (req as any).sessionUser = session;
  next();
});

// Full state sync GET
apiRouter.get('/sync', async (req, res) => {
  try {
    const userId = (req as any).userId;
    await withDbRetry(async () => {
      await ensureTablesExist();
    });

    const ownerCheck = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
    if (ownerCheck.length === 0) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res.status(401).json({ error: 'Akun sesi tidak valid. Silakan login ulang.' });
    }

    // Fetch all related entities scoped to userId
    const [
      allAccounts,
      allTransactions,
      allBudgets,
      allDebts,
      allInvestments,
      allFixedAssets,
      allRecurringTxs,
      allSavingsGoals,
      efConfigs,
      allEfTxs,
      masterConfigRows,
      allJournalEntries,
      allJournalLines,
      allMonthlyClosings,
      allSourceDocuments,
      allAuditPrepItems,
      allDayBookEntries,
      allTdsBookingPayments,
      allPartyReconciliations,
      allPettyCashEntries
    ] = await Promise.all([
      db.select().from(accounts).where(eq(accounts.userId, userId)),
      db.select().from(transactions).where(eq(transactions.userId, userId)),
      db.select().from(budgets).where(eq(budgets.userId, userId)),
      db.select().from(debts).where(eq(debts.userId, userId)),
      db.select().from(investments).where(eq(investments.userId, userId)),
      db.select().from(fixedAssets).where(eq(fixedAssets.userId, userId)),
      db.select().from(recurringTransactions).where(eq(recurringTransactions.userId, userId)),
      db.select().from(savingsGoals).where(eq(savingsGoals.userId, userId)),
      db.select().from(emergencyFundConfigs).where(eq(emergencyFundConfigs.userId, userId)),
      db.select().from(emergencyFundTransactions).where(eq(emergencyFundTransactions.userId, userId)),
      db.select().from(userMasterConfigs).where(eq(userMasterConfigs.userId, userId)),
      db.select().from(journalEntries).where(eq(journalEntries.userId, userId)),
      db.select().from(journalLines).where(eq(journalLines.userId, userId)),
      db.select().from(monthlyClosingStatements).where(eq(monthlyClosingStatements.userId, userId)),
      db.select().from(sourceDocumentFilings).where(eq(sourceDocumentFilings.userId, userId)),
      db.select().from(auditPreparationItems).where(eq(auditPreparationItems.userId, userId)),
      db.select().from(dayBookEntries).where(eq(dayBookEntries.userId, userId)),
      db.select().from(tdsBookingPayments).where(eq(tdsBookingPayments.userId, userId)),
      db.select().from(partyLedgerReconciliations).where(eq(partyLedgerReconciliations.userId, userId)),
      db.select().from(pettyCashEntries).where(eq(pettyCashEntries.userId, userId))
    ]);

    const userInvestmentIds = allInvestments.map(i => i.id);
    const userDebtIds = allDebts.map(d => d.id);

    const allInvestmentPriceHistories = userInvestmentIds.length > 0
      ? await db.select().from(investmentPriceHistory).where(inArray(investmentPriceHistory.assetId, userInvestmentIds))
      : [];
    const allDebtPayments = userDebtIds.length > 0
      ? await db.select().from(debtPayments).where(inArray(debtPayments.debtId, userDebtIds))
      : [];

    // Cast PostgreSQL decimal string columns back to numbers while preserving IDs/codes/dates
    const NUMERIC_KEYS = new Set([
      'startingBalance', 'currentBalance', 'creditLimit', 'usedLimit', 'initialDebt', 'investmentCostBasis',
      'investmentFeeOrTax', 'interestRate', 'minPayment', 'amount', 'unitPrice', 'buyUnitPrice', 'units', 'adjustmentRatePct',
      'balance', 'initialCapital', 'quantity', 'purchaseUnitPrice', 'currentUnitPrice', 'marketBuyPrice',
      'dividendsOrInterest', 'previousUnitPrice', 'changePercentage', 'limitAmount',
      'propertyPrice', 'downPayment', 'fixedRate', 'floatingRate', 'purchasePrice',
      'annualRatePct', 'kprPaidPrincipalLock', 'amountPaid', 'monthlyExpense',
      'targetAmount', 'currentAmount', 'debit', 'credit',
      'depreciationRecorded', 'revenue', 'grossProfit', 'netProfitLoss',
      'receivablesOutstanding', 'payablesOutstanding', 'workingCapital', 'cashFlowPosition',
      'openAdjustments', 'taxAmount', 'tdsAmount', 'daysPending',
      'cashIn', 'cashOut', 'openingCashBalance', 'cashClosingBalance',
      'bankIn', 'bankOut', 'openingBankBalance', 'bankClosingBalance',
      'digitalIn', 'digitalOut', 'openingDigitalBalance', 'digitalClosingBalance',
      'countedCashBalance', 'countedBankBalance', 'countedDigitalBalance', 'balanceDifference',
      'grossPaymentBase', 'tdsRatePct', 'tdsDeducted', 'amountDeposited', 'varianceAmount',
      'ledgerBalance', 'statementBalance', 'difference',
      'runningCashBalance', 'cashLimit', 'physicalCount', 'countVariance'
    ]);

    const mapToNum = (obj: any) => {
      const result: any = {};
      for (const key in obj) {
        const val = obj[key];
        if (val === null || val === undefined) continue;
        if (NUMERIC_KEYS.has(key) && typeof val === 'string' && val.trim() !== '' && !isNaN(Number(val))) {
          result[key] = Number(val);
        } else {
          result[key] = val;
        }
      }
      return result;
    };

    const formattedInvestments = allInvestments.map(inv => {
      const histories = allInvestmentPriceHistories
        .filter(ph => ph.assetId === inv.id)
        .map(ph => decryptTableRow('investment_price_history', mapToNum(ph), userId));
      return { ...mapToNum(inv), priceHistory: histories };
    });

    const formattedDebts = allDebts.map(debt => {
      const payments = allDebtPayments.filter(dp => dp.debtId === debt.id).map(mapToNum);
      return { ...mapToNum(debt), paymentHistory: payments };
    });

    const formattedFixedAssets = allFixedAssets.map(fa => ({
      ...decryptTableRow('fixed_assets', mapToNum(fa), userId),
      manualAdjustments: Array.isArray(fa.manualAdjustments) ? fa.manualAdjustments : [],
    }));

    const masterCfg = masterConfigRows[0];
    const hasSavedState =
      allAccounts.length > 0 ||
      allTransactions.length > 0 ||
      allBudgets.length > 0 ||
      allDebts.length > 0 ||
      allInvestments.length > 0 ||
      allFixedAssets.length > 0 ||
      allRecurringTxs.length > 0 ||
      allSavingsGoals.length > 0 ||
      allEfTxs.length > 0 ||
      efConfigs.length > 0 ||
      allMonthlyClosings.length > 0 ||
      allSourceDocuments.length > 0 ||
      allAuditPrepItems.length > 0 ||
      allDayBookEntries.length > 0 ||
      allTdsBookingPayments.length > 0 ||
      allPartyReconciliations.length > 0 ||
      allPettyCashEntries.length > 0 ||
      Boolean(masterCfg);

    res.json({
      hasSavedState,
      syncRevision: Number(masterCfg?.syncRevision ?? 1),
      fieldEncryptionActive: true,
      dedicatedEncryptionKeyConfigured: isDedicatedEncryptionKeyConfigured(),
      accounts: allAccounts.map(row => decryptTableRow('accounts', mapToNum(row), userId)),
      transactions: allTransactions.map(row => decryptTableRow('transactions', mapToNum(row), userId)),
      budgets: allBudgets.map((b: any) => {
        const mapped = mapToNum(b);
        mapped.limit = mapped.limitAmount;
        delete mapped.limitAmount;
        return mapped;
      }),
      debts: formattedDebts,
      investments: formattedInvestments,
      fixedAssets: formattedFixedAssets,
      recurringTransactions: allRecurringTxs.map(row => decryptTableRow('recurring_transactions', mapToNum(row), userId)),
      savingsGoals: allSavingsGoals.map(row => decryptTableRow('savings_goals', mapToNum(row), userId)),
      emergencyConfig: efConfigs.length > 0 ? mapToNum(efConfigs[0]) : { jobStability: 'medium', dependents: 0, monthlyExpense: 0 },
      emergencyTransactions: allEfTxs.map(row => decryptTableRow('emergency_fund_transactions', mapToNum(row), userId)),
      journalEntries: allJournalEntries.map(row => decryptTableRow('journal_entries', mapToNum(row), userId)),
      journalLines: allJournalLines.map(mapToNum),
      monthlyClosings: allMonthlyClosings.map(row => decryptTableRow('monthly_closing_statements', mapToNum(row), userId)),
      sourceDocuments: allSourceDocuments.map(row => decryptTableRow('source_document_filings', mapToNum(row), userId)),
      auditPreparationItems: allAuditPrepItems.map(row => decryptTableRow('audit_preparation_items', mapToNum(row), userId)),
      dayBookEntries: allDayBookEntries.map(row => decryptTableRow('day_book_entries', mapToNum(row), userId)),
      tdsBookingPayments: allTdsBookingPayments.map(row => decryptTableRow('tds_booking_payments', mapToNum(row), userId)),
      partyReconciliations: allPartyReconciliations.map(row => decryptTableRow('party_ledger_reconciliations', mapToNum(row), userId)),
      pettyCashEntries: allPettyCashEntries.map((row) => {
        const mapped = decryptTableRow('petty_cash_entries', mapToNum(row), userId);
        return {
          ...mapped,
          physicalCount: mapped.physicalCount !== undefined ? mapped.physicalCount : null,
          countVariance: mapped.countVariance !== undefined ? mapped.countVariance : null,
        };
      }),
      coaList: Array.isArray(masterCfg?.coaList) ? masterCfg.coaList : null,
      masterCategories: Array.isArray(masterCfg?.masterCategories) ? masterCfg.masterCategories : null,
      kprPresets: Array.isArray(masterCfg?.kprPresets) ? masterCfg.kprPresets : null,
      kprCoaMapping: masterCfg?.kprCoaMapping && typeof masterCfg.kprCoaMapping === 'object' ? masterCfg.kprCoaMapping : null,
      masterChangeLogs: Array.isArray(masterCfg?.masterChangeLogs) ? masterCfg.masterChangeLogs : null,
      investmentGoals: Array.isArray(masterCfg?.investmentGoals) ? masterCfg.investmentGoals : null,
      referenceCatalog: masterCfg?.referenceCatalog && typeof masterCfg.referenceCatalog === 'object' ? masterCfg.referenceCatalog : null,
    });
  } catch (error: any) {
    console.error("GET /sync Error:", formatSafeServerError(error));
    res.status(500).json({ error: 'Failed to sync data', details: 'Terjadi kendala saat memuat data dari server.' });
  }
});

const safeNumberString = (val: any, fallback = '0'): string => {
  if (val === null || val === undefined || val === '') return fallback;
  const num = Number(val);
  return isNaN(num) ? fallback : String(num);
};

const safeNullableNumberString = (val: any): string | null => {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return isNaN(num) ? null : String(num);
};

const safeInt = (val: any, fallback = 0): number => {
  if (val === null || val === undefined || val === '') return fallback;
  const num = parseInt(val, 10);
  return isNaN(num) ? fallback : num;
};

const safeNullableInt = (val: any): number | null => {
  if (val === null || val === undefined || val === '') return null;
  const num = parseInt(val, 10);
  return isNaN(num) ? null : num;
};

async function withDbRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err: any) {
      attempt++;
      const msg = String(err?.message || err?.cause?.message || err || '');
      const code = String(err?.code || err?.cause?.code || '');
      const isConnError =
        ['57P01', '57P02', '57P03', '08000', '08001', '08003', '08006'].includes(code) ||
        /terminated|connection|CLOSED|ECONNRESET|ETIMEDOUT|endpoint|compute/i.test(msg);
      if (isConnError && attempt <= maxRetries) {
        const safeErr = formatSafeServerError(err);
        console.warn(`[DB Retry] Retrying database operation after transient error (attempt ${attempt}/${maxRetries}, code=${safeErr.code}).`);
        ensureTablesPromise = null;
        await new Promise((r) => setTimeout(r, 400 * attempt));
        continue;
      }
      throw err;
    }
  }
}

// Full state sync POST
apiRouter.post('/sync', async (req, res) => {
  try {
    const userId = (req as any).userId as string;
    const body = req.body || {};

    // A2 Hardening: Validate double-entry journal integrity server-side BEFORE touching database
    const hasJournalPayload = Array.isArray(body.journalEntries) && Array.isArray(body.journalLines);
    if (hasJournalPayload) {
      const validation = validateBalancedJournalPayload(body.journalEntries, body.journalLines);
      if (!validation.valid) {
        return res.status(422).json({
          error: 'Validasi jurnal double-entry gagal: entri tidak seimbang atau baris jurnal yatim.',
          code: 'JOURNAL_VALIDATION_FAILED',
          details: validation.errors.slice(0, 5).join(' | '),
          validationErrors: validation.errors,
        });
      }
    }

    let nextRevision = 1;
    let revisionConflict: { currentRevision: number } | null = null;
    let periodLockViolations: string[] | null = null;
    let missingOwner = false;

    await withDbRetry(async () => {
      await ensureTablesExist();

      const ownerCheck = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
      if (ownerCheck.length === 0) {
        missingOwner = true;
        return;
      }

      // Use transaction to delete and insert (strictly tenant-isolated, zero LIKE / NOT EXISTS cross-tenant clauses — fixes S2)
      await db.transaction(async (tx) => {
        // S6 Hardening: Optimistic concurrency revision check
        const existingCfg = await tx
          .select({ syncRevision: userMasterConfigs.syncRevision })
          .from(userMasterConfigs)
          .where(eq(userMasterConfigs.userId, userId))
          .limit(1);
        const currentRev = Number(existingCfg[0]?.syncRevision ?? 0);
        const expectedRev =
          typeof body.expectedRevision === 'number' && Number.isFinite(body.expectedRevision)
            ? body.expectedRevision
            : null;
        if (expectedRev !== null && currentRev > 0 && expectedRev < currentRev) {
          revisionConflict = { currentRevision: currentRev };
          return;
        }

        // AC3 Hardening: Server-side Period Lock Immutability Check BEFORE any DELETE
        const [existingClosings, existingTxs] = await Promise.all([
          tx.select().from(monthlyClosingStatements).where(eq(monthlyClosingStatements.userId, userId)),
          tx.select().from(transactions).where(eq(transactions.userId, userId)),
        ]);
        const lockCheck = validateLockedPeriodIntegrity({
          userId,
          existingTransactions: existingTxs,
          incomingTransactions: Array.isArray(body.transactions) ? body.transactions : [],
          existingClosings,
          incomingClosings: Array.isArray(body.monthlyClosings) ? body.monthlyClosings : null,
          allowLockedPeriodReset: Boolean(body.allowLockedPeriodReset),
        });
        if (!lockCheck.valid) {
          periodLockViolations = lockCheck.violations;
          return;
        }

        nextRevision = currentRev + 1;

        // 1. Delete user's own transactions strictly scoped by user_id
        await tx.execute(sql`DELETE FROM transactions WHERE user_id = ${userId};`);

        if (hasJournalPayload) {
          await tx.delete(journalEntries).where(eq(journalEntries.userId, userId));
        }

        // 2. Delete user's own recurring transactions
        await tx.execute(sql`DELETE FROM recurring_transactions WHERE user_id = ${userId};`);

        // 3. Delete debt payments strictly owned by user's debts
        await tx.execute(sql`
          DELETE FROM debt_payments
          WHERE debt_id IN (SELECT id FROM debts WHERE user_id = ${userId});
        `);

        // 4. Delete investment price history strictly owned by user's investments
        await tx.execute(sql`
          DELETE FROM investment_price_history
          WHERE asset_id IN (SELECT id FROM investments WHERE user_id = ${userId});
        `);

        // 5. Delete simple user-scoped tables
        await tx.execute(sql`DELETE FROM emergency_fund_transactions WHERE user_id = ${userId};`);
        await tx.execute(sql`DELETE FROM budgets WHERE user_id = ${userId};`);
        await tx.execute(sql`DELETE FROM savings_goals WHERE user_id = ${userId};`);
        await tx.execute(sql`DELETE FROM emergency_fund_configs WHERE user_id = ${userId};`);
        if (Array.isArray(body.monthlyClosings)) {
          await tx.delete(monthlyClosingStatements).where(eq(monthlyClosingStatements.userId, userId));
        }
        if (Array.isArray(body.sourceDocuments)) {
          await tx.delete(sourceDocumentFilings).where(eq(sourceDocumentFilings.userId, userId));
        }
        if (Array.isArray(body.auditPreparationItems)) {
          await tx.delete(auditPreparationItems).where(eq(auditPreparationItems.userId, userId));
        }
        if (Array.isArray(body.dayBookEntries)) {
          await tx.delete(dayBookEntries).where(eq(dayBookEntries.userId, userId));
        }
        if (Array.isArray(body.tdsBookingPayments)) {
          await tx.delete(tdsBookingPayments).where(eq(tdsBookingPayments.userId, userId));
        }
        if (Array.isArray(body.partyReconciliations)) {
          await tx.delete(partyLedgerReconciliations).where(eq(partyLedgerReconciliations.userId, userId));
        }
        if (Array.isArray(body.pettyCashEntries)) {
          await tx.delete(pettyCashEntries).where(eq(pettyCashEntries.userId, userId));
        }

        // 6. Delete investments, fixed_assets & debts
        await tx.execute(sql`DELETE FROM fixed_assets WHERE user_id = ${userId};`);
        await tx.execute(sql`DELETE FROM investments WHERE user_id = ${userId};`);
        await tx.execute(sql`DELETE FROM debts WHERE user_id = ${userId};`);

        // 7. Delete accounts strictly for userId
        await tx.execute(sql`DELETE FROM accounts WHERE user_id = ${userId};`);

        // 2. Insert new records safely with strict `${userId}_` prefix scoping and deduplication
        const ensureUserScopedId = (id: string | undefined | null, prefix = 'item', idx = 0) =>
          ensureStrictUserScopedId(id, userId, prefix, idx);

        const deduplicateById = <T extends { id: string }>(arr: T[]): T[] => {
          return Array.from(new Map(arr.map(item => [item.id, item])).values());
        };

        // 2a. ACCOUNTS (accountNumber encrypted at rest with per-user AES-256-GCM)
        const mappedAccounts = (body.accounts || []).map((a: any, idx: number) =>
          encryptTableRow(
            'accounts',
            {
              id: ensureUserScopedId(a.id, 'acc', idx),
              userId,
              name: String(a.name || 'Rekening'),
              type: String(a.type || 'cash'),
              startingBalance: safeNumberString(a.startingBalance, '0'),
              currentBalance: safeNumberString(a.currentBalance, '0'),
              accountNumber:
                typeof a.accountNumber === 'string' && a.accountNumber.trim().length > 0
                  ? a.accountNumber.trim()
                  : null,
              creditLimit: safeNullableNumberString(a.creditLimit),
              usedLimit: safeNullableNumberString(a.usedLimit),
              initialDebt: safeNullableNumberString(a.initialDebt),
              openingDate: a.openingDate ? String(a.openingDate) : null,
              openingBalanceEntryId: a.openingBalanceEntryId ? String(a.openingBalanceEntryId) : null,
              dueDay: safeNullableInt(a.dueDay),
              interestRate: safeNullableNumberString(a.interestRate),
              minPayment: safeNullableNumberString(a.minPayment),
              coaCode: a.coaCode ? String(a.coaCode) : null,
            },
            userId
          )
        );

        const uniqueAccounts = deduplicateById(mappedAccounts);
        if (uniqueAccounts.length > 0) {
          await tx.insert(accounts).values(uniqueAccounts as any).onConflictDoNothing();
        }
        const validAccountIds = new Set(uniqueAccounts.map(a => a.id));
        const fallbackAccountId = uniqueAccounts[0]?.id;

        // 2b. TRANSACTIONS
        if (fallbackAccountId) {
          const mappedTransactions = (body.transactions || []).map((t: any, idx: number) => {
            const mappedAccId = t.accountId ? ensureUserScopedId(t.accountId, 'acc', 0) : null;
            const finalAccId = (mappedAccId && validAccountIds.has(mappedAccId)) ? mappedAccId : fallbackAccountId;
            let mappedLinkedDebtId: string | null = null;
            if (t.linkedDebtId && typeof t.linkedDebtId === 'string') {
              if (t.linkedDebtId.startsWith('acc-debt-')) {
                const targetAccRaw = t.linkedDebtId.slice('acc-debt-'.length);
                mappedLinkedDebtId = `acc-debt-${ensureUserScopedId(targetAccRaw, 'acc', 0)}`;
              } else {
                mappedLinkedDebtId = ensureUserScopedId(t.linkedDebtId, 'debt', 0);
              }
            }
            return {
              id: ensureUserScopedId(t.id, 'tx', idx),
              userId,
              date: String(t.date || new Date().toISOString().split('T')[0]),
              accountId: finalAccId,
              type: String(t.type || 'expense'),
              receiptType: t.receiptType ? String(t.receiptType) : null,
              category: String(t.category || 'Lainnya'),
              description: String(t.description || ''),
              amount: safeNumberString(t.amount, '0'),
              linkedDebtId: mappedLinkedDebtId,
              linkedDebtAction: t.linkedDebtAction ? String(t.linkedDebtAction) : null,
              linkedInvestmentId: t.linkedInvestmentId ? ensureUserScopedId(t.linkedInvestmentId, 'inv', 0) : null,
              linkedInvestmentAction: t.linkedInvestmentAction ? String(t.linkedInvestmentAction) : null,
              investmentCostBasis: safeNullableNumberString(t.investmentCostBasis),
              investmentFeeOrTax: safeNullableNumberString(t.investmentFeeOrTax),
              investmentTaxTreatment: t.investmentTaxTreatment ? String(t.investmentTaxTreatment) : null,
              investmentCostBasisReference: t.investmentCostBasisReference ? String(t.investmentCostBasisReference) : null,
              investmentCostBasisConfirmedAt: t.investmentCostBasisConfirmedAt ? String(t.investmentCostBasisConfirmedAt) : null,
              linkedFixedAssetId: t.linkedFixedAssetId ? ensureUserScopedId(t.linkedFixedAssetId, 'fa', 0) : null,
              linkedFixedAssetAction: t.linkedFixedAssetAction ? String(t.linkedFixedAssetAction) : null,
              linkedEmergencyTxId: t.linkedEmergencyTxId ? ensureUserScopedId(t.linkedEmergencyTxId, 'etx', 0) : null,
              unitPrice: safeNullableNumberString(t.unitPrice),
              units: safeNullableNumberString(t.units),
              unitName: t.unitName ? String(t.unitName) : null,
              isAdjustment: Boolean(t.isAdjustment),
              adjustmentType: t.adjustmentType ? String(t.adjustmentType) : null,
              reversalOfTxId: t.reversalOfTxId ? ensureUserScopedId(t.reversalOfTxId, 'tx', 0) : null,
              reconciliationEvidenceReference: t.reconciliationEvidenceReference ? String(t.reconciliationEvidenceReference) : null,
              reconciliationEvidenceConfirmedAt: t.reconciliationEvidenceConfirmedAt ? String(t.reconciliationEvidenceConfirmedAt) : null,
              reconciliationActualBalance: t.reconciliationActualBalance != null ? Number(t.reconciliationActualBalance) : null,
              reconciliationRecordedBalance:
                t.reconciliationRecordedBalance != null ? Number(t.reconciliationRecordedBalance) : null,
              adjustmentPeriodKey: t.adjustmentPeriodKey ? String(t.adjustmentPeriodKey) : null,
              adjustmentRatePct: safeNullableNumberString(t.adjustmentRatePct),
              adjustmentDurationDays: safeNullableInt(t.adjustmentDurationDays),
              linkedFixedAssetAdjustmentId: t.linkedFixedAssetAdjustmentId ? String(t.linkedFixedAssetAdjustmentId) : null,
              previousRateEffectiveDate: t.previousRateEffectiveDate ? String(t.previousRateEffectiveDate) : null,
              coaDebitCode: t.coaDebitCode ? String(t.coaDebitCode) : null,
              coaCreditCode: t.coaCreditCode ? String(t.coaCreditCode) : null,
              linkedKprBreakdown: t.linkedKprBreakdown && typeof t.linkedKprBreakdown === 'object' ? t.linkedKprBreakdown : null,
              linkedAccountId: t.linkedAccountId ? ensureUserScopedId(t.linkedAccountId, 'acc', 0) : null,
              debtDisbursementMode: t.debtDisbursementMode ? String(t.debtDisbursementMode) : null,
              debtDisbursementCoaCode: t.debtDisbursementCoaCode ? String(t.debtDisbursementCoaCode) : null,
            };
          });
          const uniqueTransactions = deduplicateById(mappedTransactions).map((row) =>
            encryptTableRow('transactions', row, userId)
          );
          if (uniqueTransactions.length > 0) {
            await tx.insert(transactions).values(uniqueTransactions as any).onConflictDoNothing();
          }

          if (hasJournalPayload) {
            const mappedEntries = deduplicateById((body.journalEntries as any[]).map((entry, idx) =>
              encryptTableRow(
                'journal_entries',
                {
                  id: ensureUserScopedId(entry.id, 'journal', idx),
                  userId,
                  transactionId: entry.transactionId ? ensureUserScopedId(entry.transactionId, 'tx', 0) : null,
                  date: String(entry.date || ''),
                  description: String(entry.description || ''),
                  sourceType: String(entry.sourceType || 'transaction'),
                  evidenceReference: entry.evidenceReference ? String(entry.evidenceReference) : null,
                  evidenceConfirmedAt: entry.evidenceConfirmedAt ? String(entry.evidenceConfirmedAt) : null,
                  reconciliationActualBalance:
                    entry.reconciliationActualBalance != null ? Number(entry.reconciliationActualBalance) : null,
                },
                userId
              )
            ));
            const entryIds = new Set(mappedEntries.map((entry) => entry.id));
            const mappedLines = deduplicateById((body.journalLines as any[]).map((line, idx) => ({
              id: ensureUserScopedId(line.id, 'journal-line', idx),
              userId,
              journalEntryId: ensureUserScopedId(line.journalEntryId, 'journal', 0),
              lineNumber: safeInt(line.lineNumber, 0),
              coaCode: String(line.coaCode || ''),
              debit: safeNumberString(line.debit, '0'),
              credit: safeNumberString(line.credit, '0'),
            }))).filter((line) => entryIds.has(line.journalEntryId));
            if (mappedEntries.length > 0) {
              await tx.insert(journalEntries).values(mappedEntries as any).onConflictDoNothing();
            }
            if (mappedLines.length > 0) {
              await tx.insert(journalLines).values(mappedLines as any).onConflictDoNothing();
            }
          }
        }

        // 2c. BUDGETS
        const mappedBudgets = (body.budgets || []).map((b: any, idx: number) => ({
          id: ensureUserScopedId(b.id, `b_${b.category || 'cat'}`, idx),
          userId,
          category: String(b.category || 'Umum'),
          type: String(b.type || 'expense'),
          limitAmount: safeNumberString(b.limitAmount ?? b.limit, '0'),
        }));
        const uniqueBudgets = deduplicateById(mappedBudgets);
        if (uniqueBudgets.length > 0) {
          await tx.insert(budgets).values(uniqueBudgets as any).onConflictDoNothing();
        }

        // 2d. DEBTS
        const mappedDebts = (body.debts || []).map((d: any, idx: number) => ({
          id: ensureUserScopedId(d.id, 'debt', idx),
          userId,
          name: String(d.name || 'Utang'),
          balance: safeNumberString(d.balance, '0'),
          interestRate: safeNumberString(d.interestRate, '0'),
          minPayment: safeNumberString(d.minPayment, '0'),
          purpose: String(d.purpose || 'Lainnya'),
          category: String(d.category || 'Utang Konsumtif'),
          dueDay: safeNullableInt(d.dueDay),
          dueDate: d.dueDate ? String(d.dueDate) : null,
          startDate: d.startDate ? String(d.startDate) : null,
          kprScheme: d.kprScheme ? String(d.kprScheme) : null,
          kprPresetId: d.kprPresetId ? String(d.kprPresetId) : null,
          propertyPrice: safeNullableNumberString(d.propertyPrice),
          downPayment: safeNullableNumberString(d.downPayment),
          tenorMonths: safeNullableInt(d.tenorMonths),
          fixedRate: safeNullableNumberString(d.fixedRate),
          fixedYears: safeNullableInt(d.fixedYears),
          floatingRate: safeNullableNumberString(d.floatingRate),
          kprFeesSummary: d.kprFeesSummary && typeof d.kprFeesSummary === 'object' ? d.kprFeesSummary : null,
          kprCoaSnapshot: d.kprCoaSnapshot && typeof d.kprCoaSnapshot === 'object' ? d.kprCoaSnapshot : null,
        }));
        const uniqueDebts = deduplicateById(mappedDebts);
        if (uniqueDebts.length > 0) {
          await tx.insert(debts).values(uniqueDebts as any).onConflictDoNothing();
        }
        const validDebtIds = new Set(uniqueDebts.map(d => d.id));

        const mappedPayments: any[] = [];
        for (const rawDebt of (body.debts || [])) {
          const parentDebtId = ensureUserScopedId(rawDebt.id, 'debt', 0);
          if (validDebtIds.has(parentDebtId) && rawDebt.paymentHistory && Array.isArray(rawDebt.paymentHistory)) {
            for (let phIdx = 0; phIdx < rawDebt.paymentHistory.length; phIdx++) {
              const ph = rawDebt.paymentHistory[phIdx];
              mappedPayments.push({
                id: ensureUserScopedId(ph.id, 'ph', phIdx),
                debtId: parentDebtId,
                date: String(ph.date || new Date().toISOString().split('T')[0]),
                amountPaid: safeNumberString(ph.amountPaid ?? ph.amount, '0'),
              });
            }
          }
        }
        const uniquePayments = deduplicateById(mappedPayments);
        if (uniquePayments.length > 0) {
          await tx.insert(debtPayments).values(uniquePayments as any).onConflictDoNothing();
        }

        // 2e. INVESTMENTS
        const mappedInvestments = (body.investments || []).map((i: any, idx: number) => ({
          id: ensureUserScopedId(i.id, 'inv', idx),
          userId,
          name: String(i.name || 'Aset'),
          category: String(i.category || 'Lainnya'),
          balance: safeNumberString(i.balance, '0'),
          dateAdded: String(i.dateAdded || new Date().toISOString().split('T')[0]),
          initialCapital: safeNullableNumberString(i.initialCapital),
          quantity: safeNullableNumberString(i.quantity),
          unitPrice: safeNullableNumberString(i.unitPrice),
          units: safeNullableNumberString(i.units),
          unitName: i.unitName ? String(i.unitName) : null,
          purchaseUnitPrice: safeNullableNumberString(i.purchaseUnitPrice),
          currentUnitPrice: safeNullableNumberString(i.currentUnitPrice),
          marketBuyPrice: safeNullableNumberString(i.marketBuyPrice),
          dividendsOrInterest: safeNullableNumberString(i.dividendsOrInterest),
        }));
        const uniqueInvestments = deduplicateById(mappedInvestments);
        if (uniqueInvestments.length > 0) {
          await tx.insert(investments).values(uniqueInvestments as any).onConflictDoNothing();
        }
        const validInvIds = new Set(uniqueInvestments.map(i => i.id));

        const mappedPriceHistories: any[] = [];
        for (const rawInv of (body.investments || [])) {
          const parentAssetId = ensureUserScopedId(rawInv.id, 'inv', 0);
          if (validInvIds.has(parentAssetId) && rawInv.priceHistory && Array.isArray(rawInv.priceHistory)) {
            for (let iphIdx = 0; iphIdx < rawInv.priceHistory.length; iphIdx++) {
              const ph = rawInv.priceHistory[iphIdx];
              mappedPriceHistories.push({
                id: ensureUserScopedId(ph.id, 'iph', iphIdx),
                assetId: parentAssetId,
                assetName: String(ph.assetName || rawInv.name || 'Aset'),
                date: String(ph.date || new Date().toISOString().split('T')[0]),
                unitPrice: safeNumberString(ph.unitPrice, '0'),
                buyUnitPrice: safeNullableNumberString(ph.buyUnitPrice),
                previousUnitPrice: safeNullableNumberString(ph.previousUnitPrice),
                changePercentage: safeNullableNumberString(ph.changePercentage),
                note: ph.note ? String(ph.note) : null,
              });
            }
          }
        }
        const uniquePriceHistories = deduplicateById(mappedPriceHistories).map((row) =>
          encryptTableRow('investment_price_history', row, userId)
        );
        if (uniquePriceHistories.length > 0) {
          await tx.insert(investmentPriceHistory).values(uniquePriceHistories as any).onConflictDoNothing();
        }

        // 2e-2. FIXED ASSETS
        const mappedFixedAssets = (body.fixedAssets || []).map((fa: any, idx: number) => ({
          id: ensureUserScopedId(fa.id, 'fa', idx),
          userId,
          name: String(fa.name || 'Aset Tetap'),
          category: String(fa.category || 'Lainnya'),
          purchasePrice: safeNumberString(fa.purchasePrice, '0'),
          acquisitionDate: String(fa.acquisitionDate || new Date().toISOString().split('T')[0]),
          annualRatePct: safeNumberString(fa.annualRatePct, '0'),
          rateEffectiveDate: fa.rateEffectiveDate ? String(fa.rateEffectiveDate) : null,
          fundingMode: String(fa.fundingMode || 'direct_record'),
          linkedAccountId: fa.linkedAccountId ? ensureUserScopedId(fa.linkedAccountId, 'acc', 0) : null,
          linkedTransactionId: fa.linkedTransactionId ? ensureUserScopedId(fa.linkedTransactionId, 'tx', 0) : null,
          linkedDebtId: fa.linkedDebtId ? ensureUserScopedId(fa.linkedDebtId, 'debt', 0) : null,
          isKprLinked: Boolean(fa.isKprLinked),
          kprPaidPrincipalLock: safeNullableNumberString(fa.kprPaidPrincipalLock),
          kprIsPaidOff: Boolean(fa.kprIsPaidOff),
          manualAdjustments: Array.isArray(fa.manualAdjustments) ? fa.manualAdjustments : [],
          notes: fa.notes ? String(fa.notes) : null,
        }));
        const uniqueFixedAssets = deduplicateById(mappedFixedAssets).map((row) =>
          encryptTableRow('fixed_assets', row, userId)
        );
        if (uniqueFixedAssets.length > 0) {
          await tx.insert(fixedAssets).values(uniqueFixedAssets as any).onConflictDoNothing();
        }

        // 2f. RECURRING TRANSACTIONS
        if (fallbackAccountId) {
          const mappedRecurring = (body.recurringTransactions || []).map((r: any, idx: number) => {
            const mappedAccId = r.accountId ? ensureUserScopedId(r.accountId, 'acc', 0) : null;
            const finalAccId = (mappedAccId && validAccountIds.has(mappedAccId)) ? mappedAccId : fallbackAccountId;
            return {
              id: ensureUserScopedId(r.id, 'rec', idx),
              userId,
              title: String(r.title || 'Transaksi Rutin'),
              type: String(r.type || 'expense'),
              category: String(r.category || 'Lainnya'),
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
          if (uniqueRecurring.length > 0) {
            await tx.insert(recurringTransactions).values(uniqueRecurring as any).onConflictDoNothing();
          }
        }

        // 2g. SAVINGS GOALS
        const mappedSavingsGoals = (body.savingsGoals || []).map((sg: any, idx: number) => ({
          id: ensureUserScopedId(sg.id, 'sg', idx),
          userId,
          title: String(sg.title || 'Target'),
          targetAmount: safeNumberString(sg.targetAmount, '0'),
          currentAmount: safeNumberString(sg.currentAmount, '0'),
          targetDate: String(sg.targetDate || new Date().toISOString().split('T')[0]),
          category: sg.category ? String(sg.category) : null,
          notes: sg.notes ? String(sg.notes) : null,
        }));
        const uniqueSavingsGoals = deduplicateById(mappedSavingsGoals).map((row) =>
          encryptTableRow('savings_goals', row, userId)
        );
        if (uniqueSavingsGoals.length > 0) {
          await tx.insert(savingsGoals).values(uniqueSavingsGoals as any).onConflictDoNothing();
        }

        // 2h. EMERGENCY FUND CONFIG
        if (body.emergencyConfig) {
          await tx.insert(emergencyFundConfigs).values({
            userId,
            jobStability: String(body.emergencyConfig.jobStability || 'medium'),
            dependents: safeInt(body.emergencyConfig.dependents, 0),
            monthlyExpense: safeNumberString(body.emergencyConfig.monthlyExpense, '0'),
          }).onConflictDoNothing();
        }

        // 2i. EMERGENCY FUND TRANSACTIONS
        const mappedEfTxs = (body.emergencyTransactions || []).map((et: any, idx: number) => ({
          id: ensureUserScopedId(et.id, 'etx', idx),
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
        if (uniqueEfTxs.length > 0) {
          await tx.insert(emergencyFundTransactions).values(uniqueEfTxs as any).onConflictDoNothing();
        }

        // 2i-2. MONTHLY CLOSING STATEMENTS
        if (Array.isArray(body.monthlyClosings) && body.monthlyClosings.length > 0) {
          const mappedClosings = deduplicateById(
            body.monthlyClosings.map((mc: any, idx: number) => ({
              id: ensureUserScopedId(mc.id, 'mc', idx),
              userId,
              closingNumber: String(mc.closingNumber || `CL-${mc.periodKey || idx}`),
              periodKey: String(mc.periodKey || ''),
              periodStart: String(mc.periodStart || ''),
              periodEnd: String(mc.periodEnd || ''),
              entriesCompleted: String(mc.entriesCompleted || 'Incomplete'),
              cashReconciled: String(mc.cashReconciled || 'Pending'),
              bankReconciled: String(mc.bankReconciled || 'Pending'),
              partyLedgersReconciled: String(mc.partyLedgersReconciled || 'Pending'),
              inventoryReconciled: String(mc.inventoryReconciled || 'Pending'),
              tdsReconciled: String(mc.tdsReconciled || 'Pending'),
              otherStatutoryLiabilitiesReconciled: String(mc.otherStatutoryLiabilitiesReconciled || 'Pending'),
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
          );
          const encryptedClosings = mappedClosings.map((row) =>
            encryptTableRow('monthly_closing_statements', row, userId)
          );
          if (encryptedClosings.length > 0) {
            await tx.insert(monthlyClosingStatements).values(encryptedClosings as any).onConflictDoNothing();
          }
        }

        // 2i-3. SOURCE DOCUMENT FILINGS
        if (Array.isArray(body.sourceDocuments) && body.sourceDocuments.length > 0) {
          const mappedDocs = deduplicateById(
            body.sourceDocuments.map((doc: any, idx: number) => ({
              id: ensureUserScopedId(doc.id, 'doc', idx),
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
                ? ensureUserScopedId(doc.linkedTransactionId, 'tx', 0)
                : null,
              documentAvailability: String(doc.documentAvailability || 'Original on file'),
              verificationStatus: String(doc.verificationStatus || 'Not started'),
              verifiedBy: doc.verifiedBy ? String(doc.verifiedBy) : null,
              verifiedDate: doc.verifiedDate ? String(doc.verifiedDate) : null,
              notes: doc.notes ? String(doc.notes) : null,
              updatedAt: doc.updatedAt ? String(doc.updatedAt) : new Date().toISOString(),
            }))
          );
          const encryptedDocs = mappedDocs.map((row) =>
            encryptTableRow('source_document_filings', row, userId)
          );
          if (encryptedDocs.length > 0) {
            await tx.insert(sourceDocumentFilings).values(encryptedDocs as any).onConflictDoNothing();
          }
        }

        // 2i-4. AUDIT PREPARATION ITEMS
        if (Array.isArray(body.auditPreparationItems) && body.auditPreparationItems.length > 0) {
          const mappedAuditItems = deduplicateById(
            body.auditPreparationItems.map((item: any, idx: number) => ({
              id: ensureUserScopedId(item.id, 'aud', idx),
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
          );
          const encryptedAuditItems = mappedAuditItems.map((row) =>
            encryptTableRow('audit_preparation_items', row, userId)
          );
          if (encryptedAuditItems.length > 0) {
            await tx.insert(auditPreparationItems).values(encryptedAuditItems as any).onConflictDoNothing();
          }
        }

        // 2i-5. DAY BOOK ENTRIES
        if (Array.isArray(body.dayBookEntries) && body.dayBookEntries.length > 0) {
          const mappedDayBook = deduplicateById(
            body.dayBookEntries.map((entry: any, idx: number) => ({
              id: ensureUserScopedId(entry.id, 'db', idx),
              userId,
              entryNumber: String(entry.entryNumber || `DB-${idx + 1}`),
              entryDate: String(entry.entryDate || new Date().toISOString().split('T')[0]),
              rowType: String(entry.rowType || 'Day Summary'),
              bookSection: String(entry.bookSection || 'All Books'),
              transactionReference: entry.transactionReference ? String(entry.transactionReference) : null,
              voucherNumber: entry.voucherNumber ? String(entry.voucherNumber) : null,
              party: entry.party ? String(entry.party) : null,
              narration: entry.narration ? String(entry.narration) : null,
              mode: entry.mode ? String(entry.mode) : null,
              cashIn: safeNumberString(entry.cashIn, '0'),
              cashOut: safeNumberString(entry.cashOut, '0'),
              openingCashBalance: safeNumberString(entry.openingCashBalance, '0'),
              cashClosingBalance: safeNumberString(entry.cashClosingBalance, '0'),
              bankIn: safeNumberString(entry.bankIn, '0'),
              bankOut: safeNumberString(entry.bankOut, '0'),
              openingBankBalance: safeNumberString(entry.openingBankBalance, '0'),
              bankClosingBalance: safeNumberString(entry.bankClosingBalance, '0'),
              digitalIn: safeNumberString(entry.digitalIn, '0'),
              digitalOut: safeNumberString(entry.digitalOut, '0'),
              openingDigitalBalance: safeNumberString(entry.openingDigitalBalance, '0'),
              digitalClosingBalance: safeNumberString(entry.digitalClosingBalance, '0'),
              countedCashBalance: safeNullableNumberString(entry.countedCashBalance),
              countedBankBalance: safeNullableNumberString(entry.countedBankBalance),
              countedDigitalBalance: safeNullableNumberString(entry.countedDigitalBalance),
              debitCreditPresentation: String(entry.debitCreditPresentation || ''),
              sourceDocuments: entry.sourceDocuments ? String(entry.sourceDocuments) : null,
              duplicateCheck: String(entry.duplicateCheck || 'Not Checked'),
              balanceDifference: safeNullableNumberString(entry.balanceDifference),
              reconciliationStatus: String(entry.reconciliationStatus || 'Unknown'),
              preparedBy: entry.preparedBy ? String(entry.preparedBy) : null,
              reviewedBy: entry.reviewedBy ? String(entry.reviewedBy) : null,
              entryVerified: String(entry.entryVerified || 'Not started'),
              notes: entry.notes ? String(entry.notes) : null,
              updatedAt: entry.updatedAt ? String(entry.updatedAt) : new Date().toISOString(),
            }))
          );
          const encryptedDayBook = mappedDayBook.map((row) =>
            encryptTableRow('day_book_entries', row, userId)
          );
          if (encryptedDayBook.length > 0) {
            await tx.insert(dayBookEntries).values(encryptedDayBook as any).onConflictDoNothing();
          }
        }

        // 2i-6. TDS BOOKING & PAYMENT REGISTER
        if (Array.isArray(body.tdsBookingPayments) && body.tdsBookingPayments.length > 0) {
          const mappedTds = deduplicateById(
            body.tdsBookingPayments.map((rec: any, idx: number) => ({
              id: ensureUserScopedId(rec.id, 'tds', idx),
              userId,
              tdsRecordNumber: String(rec.tdsRecordNumber || `TDS-${idx + 1}`),
              taxPeriod: String(rec.taxPeriod || ''),
              natureOfPayment: String(rec.natureOfPayment || 'Lainnya'),
              payeeName: String(rec.payeeName || ''),
              payeePan: rec.payeePan ? String(rec.payeePan) : null,
              transactionReference: rec.transactionReference ? String(rec.transactionReference) : null,
              linkedTransactionId: rec.linkedTransactionId
                ? ensureUserScopedId(rec.linkedTransactionId, 'tx', 0)
                : null,
              paymentDate: String(rec.paymentDate || new Date().toISOString().split('T')[0]),
              grossPaymentBase: safeNumberString(rec.grossPaymentBase, '0'),
              tdsRatePct: safeNumberString(rec.tdsRatePct, '0'),
              tdsDeducted: safeNumberString(rec.tdsDeducted, '0'),
              deductedOn: rec.deductedOn ? String(rec.deductedOn) : null,
              tdsPayableLedger: String(rec.tdsPayableLedger || 'Utang Pajak / PPh'),
              depositDate: rec.depositDate ? String(rec.depositDate) : null,
              challanBankReference: rec.challanBankReference ? String(rec.challanBankReference) : null,
              amountDeposited: safeNumberString(rec.amountDeposited, '0'),
              returnFiledDate: rec.returnFiledDate ? String(rec.returnFiledDate) : null,
              returnReference: rec.returnReference ? String(rec.returnReference) : null,
              ledgerReconciliation: String(rec.ledgerReconciliation || 'Pending'),
              varianceAmount: safeNumberString(rec.varianceAmount, '0'),
              reconciliationFrequency: String(rec.reconciliationFrequency || 'Monthly'),
              preparedBy: rec.preparedBy ? String(rec.preparedBy) : null,
              reviewedBy: rec.reviewedBy ? String(rec.reviewedBy) : null,
              status: String(rec.status || 'Not started'),
              notes: rec.notes ? String(rec.notes) : null,
              updatedAt: rec.updatedAt ? String(rec.updatedAt) : new Date().toISOString(),
            }))
          );
          const encryptedTds = mappedTds.map((row) =>
            encryptTableRow('tds_booking_payments', row, userId)
          );
          if (encryptedTds.length > 0) {
            await tx.insert(tdsBookingPayments).values(encryptedTds as any).onConflictDoNothing();
          }
        }

        // 2i-7. PARTY LEDGER RECONCILIATION REGISTER
        if (Array.isArray(body.partyReconciliations) && body.partyReconciliations.length > 0) {
          const mappedPartyRecon = deduplicateById(
            body.partyReconciliations.map((rec: any, idx: number) => ({
              id: ensureUserScopedId(rec.id, 'plr', idx),
              userId,
              reconciliationNumber: String(rec.reconciliationNumber || `PLR-${idx + 1}`),
              periodStart: String(rec.periodStart || new Date().toISOString().split('T')[0]),
              periodEnd: String(rec.periodEnd || new Date().toISOString().split('T')[0]),
              partyType: String(rec.partyType || 'Bank'),
              partyName: String(rec.partyName || 'Tanpa Nama Pihak'),
              partyPanVat: rec.partyPanVat ? String(rec.partyPanVat) : null,
              ledgerBalance: safeNumberString(rec.ledgerBalance, '0'),
              statementBalance: safeNumberString(rec.statementBalance, '0'),
              difference: safeNumberString(rec.difference, '0'),
              missingInvoices: rec.missingInvoices ? String(rec.missingInvoices) : null,
              missingReceiptsPayments: rec.missingReceiptsPayments ? String(rec.missingReceiptsPayments) : null,
              duplicateEntries: rec.duplicateEntries ? String(rec.duplicateEntries) : null,
              creditDebitNotes: rec.creditDebitNotes ? String(rec.creditDebitNotes) : null,
              unadjustedAdvances: rec.unadjustedAdvances ? String(rec.unadjustedAdvances) : null,
              confirmationSent: String(rec.confirmationSent || 'No'),
              confirmationDate: rec.confirmationDate ? String(rec.confirmationDate) : null,
              confirmationStatus: String(rec.confirmationStatus || 'Not Sent'),
              differenceReason: rec.differenceReason ? String(rec.differenceReason) : null,
              adjustmentRequired: String(rec.adjustmentRequired || 'No'),
              adjustmentEntry: rec.adjustmentEntry ? String(rec.adjustmentEntry) : null,
              adjustmentDate: rec.adjustmentDate ? String(rec.adjustmentDate) : null,
              adjustedBy: rec.adjustedBy ? String(rec.adjustedBy) : null,
              reconciliationFrequency: String(rec.reconciliationFrequency || 'Monthly'),
              reviewedBy: rec.reviewedBy ? String(rec.reviewedBy) : null,
              status: String(rec.status || 'Not started'),
              notes: rec.notes ? String(rec.notes) : null,
              updatedAt: rec.updatedAt ? String(rec.updatedAt) : new Date().toISOString(),
            }))
          );
          const encryptedPartyRecon = mappedPartyRecon.map((row) =>
            encryptTableRow('party_ledger_reconciliations', row, userId)
          );
          if (encryptedPartyRecon.length > 0) {
            await tx.insert(partyLedgerReconciliations).values(encryptedPartyRecon as any).onConflictDoNothing();
          }
        }

        // 2i-8. PETTY CASH MANAGEMENT REGISTER
        if (Array.isArray(body.pettyCashEntries) && body.pettyCashEntries.length > 0) {
          const mappedPettyCash = deduplicateById(
            body.pettyCashEntries.map((entry: any, idx: number) => ({
              id: ensureUserScopedId(entry.id, 'pc', idx),
              userId,
              entryNumber: String(entry.entryNumber || `PC-${idx + 1}`),
              entryDate: String(entry.entryDate || new Date().toISOString().split('T')[0]),
              entryType: String(entry.entryType || 'Payment'),
              payee: String(entry.payee || ''),
              purpose: String(entry.purpose || ''),
              cashOut: safeNumberString(entry.cashOut, '0'),
              cashIn: safeNumberString(entry.cashIn, '0'),
              runningCashBalance: safeNumberString(entry.runningCashBalance, '0'),
              cashLimit: safeNumberString(entry.cashLimit, '0'),
              withinLimit: String(entry.withinLimit || 'Yes'),
              custodian: String(entry.custodian || ''),
              supportingDocument: entry.supportingDocument ? String(entry.supportingDocument) : null,
              documentReference: entry.documentReference ? String(entry.documentReference) : null,
              voucherNumber: entry.voucherNumber ? String(entry.voucherNumber) : null,
              approvedBy: entry.approvedBy ? String(entry.approvedBy) : null,
              physicalCountDate: entry.physicalCountDate ? String(entry.physicalCountDate) : null,
              physicalCount:
                entry.physicalCount === null || entry.physicalCount === undefined || entry.physicalCount === ''
                  ? null
                  : safeNumberString(entry.physicalCount, '0'),
              countVariance:
                entry.countVariance === null || entry.countVariance === undefined || entry.countVariance === ''
                  ? null
                  : safeNumberString(entry.countVariance, '0'),
              varianceStatus: String(entry.varianceStatus || 'Not counted'),
              investigationNotes: entry.investigationNotes ? String(entry.investigationNotes) : null,
              ledgerAccount: String(entry.ledgerAccount || '1110 - Kas Kecil'),
              entryVerified: String(entry.entryVerified || 'No'),
              notes: entry.notes ? String(entry.notes) : null,
              updatedAt: entry.updatedAt ? String(entry.updatedAt) : new Date().toISOString(),
            }))
          );
          const encryptedPettyCash = mappedPettyCash.map((row) =>
            encryptTableRow('petty_cash_entries', row, userId)
          );
          if (encryptedPettyCash.length > 0) {
            await tx.insert(pettyCashEntries).values(encryptedPettyCash as any).onConflictDoNothing();
          }
        }

        // 2j. USER MASTER CONFIGS (COA List, Master Categories, KPR Presets, KPR COA Mapping, Change Logs, Investment Goals)
        const scopedInvestmentGoals = Array.isArray(body.investmentGoals)
          ? body.investmentGoals.map((g: any) => ({
            ...g,
            linkedAssetId: g?.linkedAssetId ? ensureUserScopedId(g.linkedAssetId, 'inv', 0) : undefined,
          }))
          : null;

        await tx
          .insert(userMasterConfigs)
          .values({
            userId,
            coaList: Array.isArray(body.coaList) ? body.coaList : null,
            masterCategories: Array.isArray(body.masterCategories) ? body.masterCategories : null,
            kprPresets: Array.isArray(body.kprPresets) ? body.kprPresets : null,
            kprCoaMapping: body.kprCoaMapping && typeof body.kprCoaMapping === 'object' ? body.kprCoaMapping : null,
            masterChangeLogs: Array.isArray(body.masterChangeLogs) ? body.masterChangeLogs.slice(0, 100) : null,
            investmentGoals: scopedInvestmentGoals,
            referenceCatalog: body.referenceCatalog && typeof body.referenceCatalog === 'object' ? body.referenceCatalog : null,
            syncRevision: nextRevision,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: userMasterConfigs.userId,
            set: {
              coaList: Array.isArray(body.coaList) ? body.coaList : sql`${userMasterConfigs.coaList}`,
              masterCategories: Array.isArray(body.masterCategories) ? body.masterCategories : sql`${userMasterConfigs.masterCategories}`,
              kprPresets: Array.isArray(body.kprPresets) ? body.kprPresets : sql`${userMasterConfigs.kprPresets}`,
              kprCoaMapping: body.kprCoaMapping && typeof body.kprCoaMapping === 'object' ? body.kprCoaMapping : sql`${userMasterConfigs.kprCoaMapping}`,
              masterChangeLogs: Array.isArray(body.masterChangeLogs) ? body.masterChangeLogs.slice(0, 100) : sql`${userMasterConfigs.masterChangeLogs}`,
              investmentGoals: Array.isArray(body.investmentGoals) ? scopedInvestmentGoals : sql`${userMasterConfigs.investmentGoals}`,
              referenceCatalog: body.referenceCatalog && typeof body.referenceCatalog === 'object' ? body.referenceCatalog : sql`${userMasterConfigs.referenceCatalog}`,
              syncRevision: nextRevision,
              updatedAt: new Date(),
            },
          });
      });
    });

    if (missingOwner) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res.status(401).json({ error: 'Akun sesi tidak ditemukan. Silakan login kembali.' });
    }
    if (revisionConflict) {
      return res.status(409).json({
        error: 'Data telah diperbarui dari sesi/tab lain. Muat ulang data terbaru agar tidak menimpa perubahan.',
        code: 'SYNC_REVISION_CONFLICT',
        currentRevision: (revisionConflict as { currentRevision: number }).currentRevision,
      });
    }
    if (periodLockViolations) {
      return res.status(422).json({
        error: 'Periode tutup buku terkunci tidak boleh dimodifikasi tanpa membuka kembali periode terlebih dahulu.',
        code: 'PERIOD_LOCK_VIOLATION',
        details: (periodLockViolations as string[]).join(' | '),
        violations: periodLockViolations,
      });
    }

    res.json({ success: true, syncRevision: nextRevision });
  } catch (error: any) {
    const safeErr = formatSafeServerError(error);
    console.error("POST /sync Error:", safeErr);
    const pgCode = typeof error?.code === 'string'
      ? error.code
      : typeof error?.cause?.code === 'string'
        ? error.cause.code
        : '500';
    res.status(500).json({
      error: 'Failed to save data',
      details: 'Gagal menyimpan data ke database server. Silakan coba kembali.',
      code: pgCode,
      sqlState: pgCode
    });
  }
});

// Server-side paginated & filtered transactions endpoint (scales cleanly beyond 10,000+ rows)
apiRouter.get('/transactions', async (req, res) => {
  try {
    const userId = (req as any).userId;
    await withDbRetry(async () => {
      await ensureTablesExist();
    });

    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const limit = Math.min(200, Math.max(1, Math.floor(Number(req.query.limit) || 50)));
    const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : '';
    const categoryFilter = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const accountIdFilter = typeof req.query.accountId === 'string' ? req.query.accountId.trim() : '';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
    const entityIdFilter = typeof req.query.entityId === 'string' ? req.query.entityId.trim() : '';
    const searchQuery = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const conditions = [eq(transactions.userId, userId)];
    if (entityIdFilter === 'personal' || entityIdFilter === 'business') {
      conditions.push(eq(transactions.entityId, entityIdFilter));
    }
    if (typeFilter && ['income', 'expense', 'saving', 'investment'].includes(typeFilter)) {
      conditions.push(eq(transactions.type, typeFilter));
    }
    if (categoryFilter) {
      conditions.push(eq(transactions.category, categoryFilter));
    }
    if (accountIdFilter) {
      conditions.push(eq(transactions.accountId, accountIdFilter));
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      conditions.push(gte(transactions.date, dateFrom));
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      conditions.push(lte(transactions.date, dateTo));
    }

    const whereClause = conditions.length > 1 ? and(...conditions) : conditions[0];

    // If search query is provided, decrypt matched tenant rows first so encrypted descriptions remain searchable
    if (searchQuery) {
      const allFiltered = await db
        .select()
        .from(transactions)
        .where(whereClause)
        .orderBy(desc(transactions.date), desc(transactions.id));

      const decryptedMatched = allFiltered
        .map((row) => decryptTableRow('transactions', row, userId))
        .filter((row: any) => {
          const descText = String(row.description || '').toLowerCase();
          const catText = String(row.category || '').toLowerCase();
          return descText.includes(searchQuery) || catText.includes(searchQuery);
        });

      const total = decryptedMatched.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const offset = (page - 1) * limit;
      const items = decryptedMatched.slice(offset, offset + limit);

      return res.json({
        items,
        pagination: { page, limit, total, totalPages, hasNext: page < totalPages, hasPrev: page > 1 },
      });
    }

    const offset = (page - 1) * limit;
    const [countResult, pageRows] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(transactions)
        .where(whereClause),
      db
        .select()
        .from(transactions)
        .where(whereClause)
        .orderBy(desc(transactions.date), desc(transactions.id))
        .limit(limit)
        .offset(offset),
    ]);

    const total = Number(countResult[0]?.count || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const items = pageRows.map((row) => decryptTableRow('transactions', row, userId));

    return res.json({
      items,
      pagination: { page, limit, total, totalPages, hasNext: page < totalPages, hasPrev: page > 1 },
    });
  } catch (error: any) {
    console.error('GET /transactions Error:', formatSafeServerError(error));
    return res.status(500).json({
      error: 'Gagal memuat daftar transaksi terpaginasi.',
    });
  }
});

// Per-resource Transaction CRUD (delta writes without full-dataset payload)
apiRouter.post('/transactions', async (req, res) => {
  try {
    const userId = (req as any).userId;
    const body = req.body || {};
    const date = typeof body.date === 'string' ? body.date.trim() : '';
    const type = typeof body.type === 'string' ? body.type.trim() : '';
    const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
    const category = typeof body.category === 'string' ? body.category.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const amount = Number(body.amount);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !['income', 'expense', 'saving', 'investment'].includes(type) || !accountId || !category || !Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Data transaksi tidak valid. Periksa tanggal, tipe, akun, kategori, dan nominal.' });
    }

    await withDbRetry(async () => {
      await ensureTablesExist();
    });

    const lockedPeriods = await db
      .select()
      .from(monthlyClosingStatements)
      .where(and(eq(monthlyClosingStatements.userId, userId), eq(monthlyClosingStatements.isPeriodLocked, true)));

    const isLocked = lockedPeriods.some((p) => date >= p.periodStart && date <= p.periodEnd);
    if (isLocked) {
      return res.status(422).json({
        error: `Periode tanggal ${date} sudah dikunci (Tutup Buku). Buka kembali periode terlebih dahulu atau gunakan jurnal penyesuaian.`,
        code: 'PERIOD_LOCK_VIOLATION',
      });
    }

    const rawId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `tx-${crypto.randomUUID()}`;
    const scopedId = ensureStrictUserScopedId(userId, rawId);
    const scopedAccId = ensureStrictUserScopedId(userId, accountId);

    const rowToInsert = encryptTableRow(
      'transactions',
      {
        id: scopedId,
        userId,
        date,
        accountId: scopedAccId,
        type,
        receiptType: typeof body.receiptType === 'string' ? body.receiptType : null,
        category,
        description,
        amount: String(amount),
        entityId: body.entityId === 'business' ? 'business' : 'personal',
        receiptStorageKey: typeof body.receiptStorageKey === 'string' ? body.receiptStorageKey : null,
        receiptStorageProvider: typeof body.receiptStorageProvider === 'string' ? body.receiptStorageProvider : null,
      },
      userId
    );

    await db.insert(transactions).values(rowToInsert as any);
    return res.status(201).json({ item: decryptTableRow('transactions', rowToInsert, userId) });
  } catch (error: any) {
    console.error('POST /transactions Error:', formatSafeServerError(error));
    return res.status(500).json({ error: 'Gagal menyimpan transaksi baru.' });
  }
});

apiRouter.patch('/transactions/:id', async (req, res) => {
  try {
    const userId = (req as any).userId;
    const rawId = String(req.params.id || '').trim();
    if (!rawId) return res.status(400).json({ error: 'ID transaksi wajib diisi.' });
    const scopedId = ensureStrictUserScopedId(userId, rawId);

    await withDbRetry(async () => {
      await ensureTablesExist();
    });

    const existingRows = await db
      .select()
      .from(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.id, scopedId)))
      .limit(1);

    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    }

    const existing = existingRows[0];
    const body = req.body || {};
    const nextDate = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())
      ? body.date.trim()
      : existing.date;

    const lockedPeriods = await db
      .select()
      .from(monthlyClosingStatements)
      .where(and(eq(monthlyClosingStatements.userId, userId), eq(monthlyClosingStatements.isPeriodLocked, true)));

    if (lockedPeriods.some((p) => (existing.date >= p.periodStart && existing.date <= p.periodEnd) || (nextDate >= p.periodStart && nextDate <= p.periodEnd))) {
      return res.status(422).json({
        error: 'Transaksi pada periode tutup buku terkunci tidak dapat diubah langsung.',
        code: 'PERIOD_LOCK_VIOLATION',
      });
    }

    const patch: Record<string, any> = { date: nextDate };
    if (typeof body.category === 'string' && body.category.trim()) patch.category = body.category.trim();
    if (typeof body.description === 'string') patch.description = body.description.trim();
    if (body.amount !== undefined && Number.isFinite(Number(body.amount)) && Number(body.amount) > 0) {
      patch.amount = String(Number(body.amount));
    }

    const encryptedPatch = encryptTableRow('transactions', patch, userId);
    await db
      .update(transactions)
      .set(encryptedPatch as any)
      .where(and(eq(transactions.userId, userId), eq(transactions.id, scopedId)));

    const updated = { ...existing, ...encryptedPatch };
    return res.json({ item: decryptTableRow('transactions', updated, userId) });
  } catch (error: any) {
    console.error('PATCH /transactions/:id Error:', formatSafeServerError(error));
    return res.status(500).json({ error: 'Gagal memperbarui transaksi.' });
  }
});

apiRouter.delete('/transactions/:id', async (req, res) => {
  try {
    const userId = (req as any).userId;
    const rawId = String(req.params.id || '').trim();
    if (!rawId) return res.status(400).json({ error: 'ID transaksi wajib diisi.' });
    const scopedId = ensureStrictUserScopedId(userId, rawId);

    await withDbRetry(async () => {
      await ensureTablesExist();
    });

    const existingRows = await db
      .select()
      .from(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.id, scopedId)))
      .limit(1);

    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    }

    const existing = existingRows[0];
    const lockedPeriods = await db
      .select()
      .from(monthlyClosingStatements)
      .where(and(eq(monthlyClosingStatements.userId, userId), eq(monthlyClosingStatements.isPeriodLocked, true)));

    if (lockedPeriods.some((p) => existing.date >= p.periodStart && existing.date <= p.periodEnd)) {
      return res.status(422).json({
        error: 'Transaksi pada periode tutup buku terkunci tidak dapat dihapus. Gunakan jurnal pembalik (reversing entry).',
        code: 'PERIOD_LOCK_VIOLATION',
      });
    }

    await db
      .delete(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.id, scopedId)));

    return res.json({ deleted: true, id: scopedId });
  } catch (error: any) {
    console.error('DELETE /transactions/:id Error:', formatSafeServerError(error));
    return res.status(500).json({ error: 'Gagal menghapus transaksi.' });
  }
});
