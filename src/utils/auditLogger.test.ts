import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAuditEvents,
  escapeAuditCsvCell,
  exportAuditEventsToCsv,
  exportAuditEventsToJson,
  getAuditEvents,
  getAuditSummaryStats,
  MAX_AUDIT_EVENTS,
  recordAuditEvent,
  setAuditActiveUser,
  subscribeAuditEvents,
} from './auditLogger';

test('recordAuditEvent captures structured state changes and redacts sensitive secrets', () => {
  clearAuditEvents();
  setAuditActiveUser('user-alice');

  const entry = recordAuditEvent({
    domain: 'transaction',
    action: 'transaction.created',
    severity: 'info',
    summary:
      'Transaksi dibuat oleh alice@example.com dengan DATABASE_URL=postgresql://u:p@host/db',
    entityId: 'tx-1001',
    metadata: {
      amount: 250000,
      category: 'Makan & Minum',
      password: 'super-secret-password',
      sessionToken: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature123',
    },
  });

  assert.equal(entry.userId, 'user-alice');
  assert.equal(entry.domain, 'transaction');
  assert.equal(entry.entityId, 'tx-1001');
  assert.doesNotMatch(entry.summary, /alice@example\.com|DATABASE_URL|postgresql:\/\//i);
  assert.equal(entry.metadata?.amount, 250000);
  assert.equal(entry.metadata?.password, '[REDACTED]');
  assert.equal(JSON.stringify(entry.metadata).includes('super-secret-password'), false);
});

test('audit logs isolate events per userId and support targeted clearing', () => {
  clearAuditEvents();
  setAuditActiveUser('user-a');
  recordAuditEvent({
    domain: 'account',
    action: 'account.created',
    summary: 'Rekening BCA ditambahkan',
  });

  setAuditActiveUser('user-b');
  recordAuditEvent({
    domain: 'debt',
    action: 'debt.payment_recorded',
    severity: 'warning',
    summary: 'Cicilan KPR dibayar',
  });

  assert.equal(getAuditEvents({ userId: 'user-a' }).length, 1);
  assert.equal(getAuditEvents({ userId: 'user-b' }).length, 1);

  clearAuditEvents('user-a');
  assert.equal(getAuditEvents({ userId: 'user-a' }).length, 0);
  assert.equal(getAuditEvents({ userId: 'user-b' }).length, 1);
});

test('audit ring buffer enforces MAX_AUDIT_EVENTS limit and notifies subscribers', () => {
  clearAuditEvents();
  setAuditActiveUser('user-cap');

  let notifications = 0;
  const unsubscribe = subscribeAuditEvents(() => {
    notifications += 1;
  });

  for (let i = 0; i < MAX_AUDIT_EVENTS + 15; i += 1) {
    recordAuditEvent({
      domain: 'sync',
      action: 'sync.completed',
      summary: `Sync cycle #${i}`,
    });
  }
  unsubscribe();

  const all = getAuditEvents({ userId: 'user-cap' });
  assert.equal(all.length, MAX_AUDIT_EVENTS);
  assert.equal(all[0].summary, `Sync cycle #${MAX_AUDIT_EVENTS + 14}`);
  assert.equal(notifications, MAX_AUDIT_EVENTS + 15);
});

test('filtering, summary stats, and JSON/CSV exports protect against formula injection', () => {
  clearAuditEvents();
  setAuditActiveUser('user-export');

  recordAuditEvent({
    domain: 'sync',
    action: 'sync.conflict_409',
    severity: 'critical',
    summary: '=HYPERLINK("http://evil.example","Click") konflik revisi',
    metadata: { expectedRevision: 4 },
  });
  recordAuditEvent({
    domain: 'master_data',
    action: 'master_data.coa_updated',
    severity: 'info',
    summary: '+100 akun COA diperbarui',
  });

  const criticalOnly = getAuditEvents({
    userId: 'user-export',
    severity: 'critical',
    search: 'revisi',
  });
  assert.equal(criticalOnly.length, 1);
  assert.equal(criticalOnly[0].domain, 'sync');

  const stats = getAuditSummaryStats('user-export');
  assert.equal(stats.total, 2);
  assert.equal(stats.bySeverity.critical, 1);
  assert.equal(stats.bySeverity.info, 1);
  assert.equal(stats.byDomain.master_data, 1);

  assert.equal(escapeAuditCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(escapeAuditCsvCell('+cmd'), "'+cmd");
  assert.equal(escapeAuditCsvCell('-1+2'), "'-1+2");
  assert.equal(escapeAuditCsvCell('@mention'), "'@mention");

  const csv = exportAuditEventsToCsv(getAuditEvents({ userId: 'user-export' }));
  assert.match(csv, /Timestamp,Severity,Domain,Action,Summary/);
  assert.match(csv, /'=HYPERLINK/);
  assert.match(csv, /'\+100 akun COA diperbarui/);

  const parsedJson = JSON.parse(exportAuditEventsToJson(criticalOnly));
  assert.equal(parsedJson.app, 'NusantaraWealth');
  assert.equal(parsedJson.count, 1);
});
