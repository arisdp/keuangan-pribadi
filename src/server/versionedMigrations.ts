import crypto from 'crypto';

export interface SqlMigration {
  version: string;
  name: string;
  statements: string[];
}

export interface MigrationQueryClient {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface MigrationRunResult {
  appliedVersions: string[];
  skippedVersions: string[];
  totalRegistered: number;
}

export const SQL_MIGRATIONS: readonly SqlMigration[] = [
  {
    version: '001',
    name: 'core_ledger_performance_indexes',
    statements: [
      'CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions (user_id, date DESC)',
      'CREATE INDEX IF NOT EXISTS idx_journal_entries_user_date ON journal_entries (user_id, date DESC)',
      'CREATE INDEX IF NOT EXISTS idx_debts_user_id ON debts (user_id)',
    ],
  },
  {
    version: '002',
    name: 'auth_recovery_codes_and_session_versioning',
    statements: [
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_codes_json text',
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 1',
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_token_hash text',
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_expires_at timestamp',
    ],
  },
  {
    version: '003',
    name: 'sync_revision_and_receipt_indexes',
    statements: [
      'CREATE INDEX IF NOT EXISTS idx_accounts_user_id ON accounts (user_id)',
      'CREATE INDEX IF NOT EXISTS idx_budgets_user_id ON budgets (user_id)',
      'CREATE INDEX IF NOT EXISTS idx_investments_user_id ON investments (user_id)',
    ],
  },
  {
    version: '004',
    name: 'category_single_reference_columns',
    statements: [
      'ALTER TABLE transactions ADD COLUMN IF NOT EXISTS category_id text',
      'ALTER TABLE transactions ADD COLUMN IF NOT EXISTS financial_impact text',
      'ALTER TABLE budgets ADD COLUMN IF NOT EXISTS category_id text',
      'ALTER TABLE recurring_transactions ADD COLUMN IF NOT EXISTS category_id text',
      'ALTER TABLE savings_goals ADD COLUMN IF NOT EXISTS category_id text',
      'ALTER TABLE user_master_configs ADD COLUMN IF NOT EXISTS category_migration_version integer NOT NULL DEFAULT 0',
      'CREATE INDEX IF NOT EXISTS idx_tx_user_category_id ON transactions (user_id, category_id)',
      'CREATE INDEX IF NOT EXISTS idx_budgets_user_category_id ON budgets (user_id, category_id)',
    ],
  },
  {
    version: '005',
    name: 'cloud_snapshots_and_quick_add_presets',
    statements: [
      'ALTER TABLE user_master_configs ADD COLUMN IF NOT EXISTS net_worth_snapshots jsonb',
      'ALTER TABLE user_master_configs ADD COLUMN IF NOT EXISTS quick_add_presets jsonb',
    ],
  },
];

export function computeMigrationChecksum(migration: SqlMigration): string {
  return crypto
    .createHash('sha256')
    .update(`${migration.version}:${migration.name}:${migration.statements.join(';')}`)
    .digest('hex')
    .slice(0, 16);
}

export async function runVersionedMigrations(
  client: MigrationQueryClient,
  migrations: readonly SqlMigration[] = SQL_MIGRATIONS
): Promise<MigrationRunResult> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY,
      name text NOT NULL,
      checksum text NOT NULL,
      applied_at timestamp DEFAULT NOW()
    )
  `);

  const existing = await client.query('SELECT version, checksum FROM schema_migrations');
  const appliedMap = new Map<string, string>();
  for (const row of existing.rows || []) {
    if (typeof row.version === 'string') {
      appliedMap.set(row.version, typeof row.checksum === 'string' ? row.checksum : '');
    }
  }

  const appliedVersions: string[] = [];
  const skippedVersions: string[] = [];

  for (const migration of migrations) {
    if (appliedMap.has(migration.version)) {
      skippedVersions.push(migration.version);
      continue;
    }
    const checksum = computeMigrationChecksum(migration);
    for (const stmt of migration.statements) {
      await client.query(stmt);
    }
    await client.query(
      'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3) ON CONFLICT (version) DO NOTHING',
      [migration.version, migration.name, checksum]
    );
    appliedVersions.push(migration.version);
  }

  return {
    appliedVersions,
    skippedVersions,
    totalRegistered: migrations.length,
  };
}
