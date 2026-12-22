import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAppHashRoute,
  isValidAppTab,
  isValidReportId,
  parseAppHashRoute,
} from './appRouting';

test('parseAppHashRoute resolves top-level tabs, report sub-routes, and safe defaults', () => {
  assert.deepEqual(parseAppHashRoute(''), { tab: 'dashboard', reportId: null });
  assert.deepEqual(parseAppHashRoute('#/'), { tab: 'dashboard', reportId: null });
  assert.deepEqual(parseAppHashRoute('#/transactions'), { tab: 'transactions', reportId: null });
  assert.deepEqual(parseAppHashRoute('#/reports/balance-sheet'), {
    tab: 'reports',
    reportId: 'balance-sheet',
  });
  assert.deepEqual(parseAppHashRoute('#reports/integrity-report'), {
    tab: 'reports',
    reportId: 'integrity-report',
  });
  assert.deepEqual(parseAppHashRoute('#/reports/unknown-report'), {
    tab: 'reports',
    reportId: null,
  });
  assert.deepEqual(parseAppHashRoute('#/nonexistent-page'), {
    tab: 'dashboard',
    reportId: null,
  });
});

test('buildAppHashRoute builds canonical hash strings', () => {
  assert.equal(buildAppHashRoute('accounts'), '#/accounts');
  assert.equal(buildAppHashRoute('reports', 'balance-sheet'), '#/reports/balance-sheet');
  assert.equal(buildAppHashRoute('reports', null), '#/reports');
  assert.equal(buildAppHashRoute('invalid-tab'), '#/dashboard');
  assert.equal(isValidAppTab('master-categories'), true);
  assert.equal(isValidReportId('balance-sheet'), true);
  assert.equal(isValidReportId('fake'), false);
});
