import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertFromIdr,
  convertToIdr,
  formatCurrencyAmount,
  normalizeFxRates,
  revalueForeignCurrencyAccounts,
} from './currencyFxEngine';
import { Account } from '../types';

test('convertToIdr and convertFromIdr convert USD/SGD accurately with custom rates', () => {
  const rates = normalizeFxRates({ USD: 16000, SGD: 12000 });
  assert.equal(convertToIdr(100, 'USD', rates), 1_600_000);
  assert.equal(convertFromIdr(1_600_000, 'USD', rates), 100);
  assert.equal(convertToIdr(50, 'SGD', rates), 600_000);
  assert.equal(convertToIdr(250_000, 'IDR', rates), 250_000);
});

test('revalueForeignCurrencyAccounts updates only non-IDR accounts with foreignBalance', () => {
  const accounts: Account[] = [
    { id: 'a1', name: 'BCA IDR', type: 'bank', startingBalance: 5_000_000, currentBalance: 5_000_000, currency: 'IDR' },
    {
      id: 'a2',
      name: 'Tabungan USD',
      type: 'bank',
      startingBalance: 16_000_000,
      currentBalance: 16_000_000,
      currency: 'USD',
      foreignBalance: 1000,
      fxRateToIdr: 16000,
    },
  ];
  const res = revalueForeignCurrencyAccounts(accounts, { USD: 16500 });
  assert.equal(res.revaluedCount, 1);
  assert.equal(res.accounts[0].currentBalance, 5_000_000);
  assert.equal(res.accounts[1].currentBalance, 16_500_000);
  assert.equal(res.accounts[1].fxRateToIdr, 16500);
  assert.ok(formatCurrencyAmount(1000, 'USD').includes('$'));
});
