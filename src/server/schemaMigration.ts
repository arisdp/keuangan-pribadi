import { pool, isDatabaseConfigured } from '../db';
import { dbLogger, formatSafeServerError } from '../utils/dbLogger';
import { hashPasswordAsync } from './security';

let ensureTablesPromise: Promise<boolean> | null = null;
let fkConstraintsFixed = false;

export const safeNumberString = (val: any, fallback = '0'): string => {
  if (val === null || val === undefined || val === '') return fallback;
  const num = Number(val);
  return isNaN(num) ? fallback : String(num);
};

export const safeNullableNumberString = (val: any): string | null => {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return isNaN(num) ? null : String(num);
};

export const safeInt = (val: any, fallback = 0): number => {
  if (val === null || val === undefined || val === '') return fallback;
  const num = parseInt(val, 10);
  return isNaN(num) ? fallback : num;
};

export const safeNullableInt = (val: any): number | null => {
  if (val === null || val === undefined || val === '') return null;
  const num = parseInt(val, 10);
  return isNaN(num) ? null : num;
};

export async function withDbRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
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
        console.warn(
          `[DB Retry] Retrying database operation after transient error (attempt ${attempt}/${maxRetries}, code=${safeErr.code}).`
        );
        ensureTablesPromise = null;
        await new Promise((r) => setTimeout(r, 400 * attempt));
        continue;
      }
      throw err;
    }
  }
}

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
          role text NOT NULL DEFAULT 'owner',
          is_premium boolean DEFAULT false,
          created_at timestamp DEFAULT NOW() NOT NULL
        )`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS password text DEFAULT '***'`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS email text`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name text DEFAULT 'Pengguna'`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS role text DEFAULT 'owner'`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_codes_json text`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0`,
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
        `ALTER TABLE transactions ALTER COLUMN account_id DROP NOT NULL`,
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
          kpr_annuity_method text,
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
        `ALTER TABLE debts ADD COLUMN IF NOT EXISTS kpr_annuity_method text`,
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
        `ALTER TABLE user_master_configs ADD COLUMN IF NOT EXISTS categorization_rules jsonb`,
        `ALTER TABLE user_master_configs ADD COLUMN IF NOT EXISTS fx_rates jsonb`,
        `ALTER TABLE user_master_configs ADD COLUMN IF NOT EXISTS ui_mode text`,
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
        `ALTER TABLE investment_price_history ADD COLUMN IF NOT EXISTS buy_unit_price numeric(15, 2)`,
        `CREATE TABLE IF NOT EXISTS receipt_attachments (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          transaction_id text,
          file_name text NOT NULL,
          mime_type text NOT NULL,
          size_bytes integer NOT NULL,
          data_base64 text NOT NULL,
          created_at timestamp DEFAULT now()
        )`,
        `CREATE INDEX IF NOT EXISTS receipt_attachments_user_idx ON receipt_attachments(user_id, created_at DESC)`,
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

      if (process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_USER === 'true') {
        try {
          const demoPassword = (process.env.DEMO_USER_PASSWORD || '123456').trim();
          const defaultDemoHash = await hashPasswordAsync(demoPassword);
          await pool.query(
            `INSERT INTO users (id, username, password, password_hash, email, full_name, role, is_premium)
             VALUES ($1, $2, '***', $3, $4, $5, 'owner', true)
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
      dbLogger.error('Failed to auto-create tables in PostgreSQL', err, {
        action: 'ensureTablesExist',
      });
      ensureTablesPromise = null;
      return false;
    }
  })();

  return ensureTablesPromise;
}

export async function ensureUserExists(
  userId: string,
  fullName?: string,
  username?: string
): Promise<void> {
  if (!userId) return;
  try {
    const cleanId = String(userId).trim();
    if (!cleanId) return;

    await ensureTablesExist();

    const userCheck = await pool.query('SELECT id FROM users WHERE id = $1 LIMIT 1', [cleanId]);
    if (userCheck.rows.length === 0) {
      const displayUsername =
        username ||
        (cleanId.startsWith('user-local-')
          ? cleanId.replace('user-local-', '')
          : cleanId.startsWith('user-')
            ? cleanId.replace('user-', '')
            : cleanId);

      const name = fullName || `Pengguna (${displayUsername})`;
      const email = `${cleanId}@nusantara.app`;

      dbLogger.info('Auto-provisioning missing user record in PostgreSQL', {
        action: 'ensureUserExists',
      });

      try {
        await pool.query(
          `
          INSERT INTO users (id, username, password, password_hash, email, full_name, role, is_premium)
          VALUES ($1, $2, '***', NULL, $3, $4, 'owner', true)
          ON CONFLICT DO NOTHING
        `,
          [cleanId, cleanId, email, name]
        );
      } catch {
        const uniqueSuffix = Date.now().toString(36);
        await pool.query(
          `
          INSERT INTO users (id, username, password, password_hash, email, full_name, role, is_premium)
          VALUES ($1, $2, '***', NULL, $3, $4, 'owner', true)
          ON CONFLICT DO NOTHING
        `,
          [cleanId, `${cleanId}_${uniqueSuffix}`, `${cleanId}_${uniqueSuffix}@nusantara.app`, name]
        );
      }

      dbLogger.info('User record provisioned in PostgreSQL', { action: 'ensureUserExists' });
    }
  } catch (err: any) {
    dbLogger.error('Failed to provision user record in PostgreSQL', err, {
      action: 'ensureUserExists',
    });
  }
}

export async function fixFkConstraints(): Promise<void> {
  if (fkConstraintsFixed) return;
  fkConstraintsFixed = true;

  try {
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

    for (const row of fkRes.rows) {
      const cName = row.constraint_name;
      const tName = row.table_name;
      if (cName && tName) {
        try {
          await pool.query(`ALTER TABLE "${tName}" DROP CONSTRAINT IF EXISTS "${cName}" CASCADE`);
        } catch (e: any) {
          const msg = e?.message || String(e);
          if (!msg.includes('must be owner')) {
            dbLogger.warn('Skipped dropping FK constraint', {
              action: 'fixFkConstraints',
              table: tName,
            });
          }
        }
      }
    }

    await pool.query(
      `DELETE FROM transactions WHERE account_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM accounts WHERE accounts.id = transactions.account_id)`
    );
    await pool.query(
      `DELETE FROM recurring_transactions WHERE account_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM accounts WHERE accounts.id = recurring_transactions.account_id)`
    );
    await pool.query(
      `DELETE FROM debt_payments WHERE debt_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM debts WHERE debts.id = debt_payments.debt_id)`
    );
    await pool.query(
      `DELETE FROM investment_price_history WHERE asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM investments WHERE investments.id = investment_price_history.asset_id)`
    );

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
      `ALTER TABLE emergency_fund_transactions ADD CONSTRAINT emergency_fund_transactions_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`,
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
  } catch {
    dbLogger.warn('Error in fixFkConstraints', { action: 'fixFkConstraints' });
  }
}
