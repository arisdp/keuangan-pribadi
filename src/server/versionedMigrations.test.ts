import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMigrationChecksum,
  runVersionedMigrations,
  SQL_MIGRATIONS,
  type MigrationQueryClient,
} from './versionedMigrations';

test('runVersionedMigrations applies pending migrations once and skips already applied versions', async () => {
  const executedSql: string[] = [];
  const appliedRows = new Map<string, { version: string; checksum: string }>();

  const mockClient: MigrationQueryClient = {
    async query(sql: string, params?: unknown[]) {
      const trimmed = sql.trim();
      executedSql.push(trimmed);
      if (trimmed.startsWith('SELECT version, checksum FROM schema_migrations')) {
        return { rows: Array.from(appliedRows.values()) };
      }
      if (trimmed.startsWith('INSERT INTO schema_migrations') && params) {
        const version = String(params[0]);
        const checksum = String(params[2]);
        appliedRows.set(version, { version, checksum });
      }
      return { rows: [] };
    },
  };

  const firstRun = await runVersionedMigrations(mockClient, SQL_MIGRATIONS);
  assert.deepEqual(
    firstRun.appliedVersions,
    SQL_MIGRATIONS.map((m) => m.version)
  );
  assert.deepEqual(firstRun.skippedVersions, []);
  assert.equal(firstRun.totalRegistered, SQL_MIGRATIONS.length);

  const secondRun = await runVersionedMigrations(mockClient, SQL_MIGRATIONS);
  assert.deepEqual(secondRun.appliedVersions, []);
  assert.deepEqual(
    secondRun.skippedVersions,
    SQL_MIGRATIONS.map((m) => m.version)
  );
  assert.ok(executedSql.some((q) => q.includes('CREATE TABLE IF NOT EXISTS schema_migrations')));
  assert.equal(computeMigrationChecksum(SQL_MIGRATIONS[0]).length, 16);
});
