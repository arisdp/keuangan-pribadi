import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Account, Transaction } from '../types';
import { calculateCashAndBankTrend6Months } from './cashBankTrend';

describe('calculateCashAndBankTrend6Months', () => {
  it('computes exact 6-month closing balances for cash, bank, and e-wallet while excluding credit accounts and non-cash adjustments', () => {
    const accounts: Account[] = [
      {
        id: 'acc-bank',
        name: 'Bank BCA',
        type: 'bank',
        startingBalance: 10_000_000,
        currentBalance: 18_000_000,
      },
      {
        id: 'acc-cash',
        name: 'Kas Tunai',
        type: 'cash',
        startingBalance: 2_000_000,
        currentBalance: 3_500_000,
      },
      {
        id: 'acc-ewallet',
        name: 'GoPay',
        type: 'e-wallet',
        startingBalance: 500_000,
        currentBalance: 1_500_000,
      },
      {
        id: 'acc-cc',
        name: 'Kartu Kredit',
        type: 'credit-card',
        startingBalance: 20_000_000,
        currentBalance: 17_000_000,
        creditLimit: 20_000_000,
        usedLimit: 3_000_000,
      },
    ];

    const transactions: Transaction[] = [
      // Month M0 (2026-12): Bank +3M, Cash -500k, E-Wallet +500k
      {
        id: 'tx-1',
        date: '2026-12-02',
        accountId: 'acc-bank',
        type: 'income',
        category: 'Gaji',
        description: 'Gaji Desember',
        amount: 3_000_000,
      },
      {
        id: 'tx-2',
        date: '2026-12-03',
        accountId: 'acc-cash',
        type: 'expense',
        category: 'Makan',
        description: 'Makan Siang',
        amount: 500_000,
      },
      {
        id: 'tx-3',
        date: '2026-12-03',
        accountId: 'acc-ewallet',
        type: 'income',
        category: 'Top Up',
        description: 'Top Up GoPay',
        amount: 500_000,
      },
      // Non-cash adjustment must be ignored in balance rollback
      {
        id: 'tx-adj',
        date: '2026-12-02',
        accountId: 'acc-bank',
        type: 'expense',
        category: 'Penyusutan',
        description: 'Jurnal Penyesuaian Non-Kas',
        amount: 2_000_000,
        isAdjustment: true,
      },
      // Credit card transaction must be excluded from liquid cash & bank
      {
        id: 'tx-cc',
        date: '2026-12-01',
        accountId: 'acc-cc',
        type: 'expense',
        category: 'Belanja',
        description: 'Belanja CC',
        amount: 1_000_000,
      },
      // Month M-1 (2026-11): Bank +5M, Cash +2M
      {
        id: 'tx-4',
        date: '2026-11-15',
        accountId: 'acc-bank',
        type: 'income',
        category: 'Gaji',
        description: 'Gaji November',
        amount: 5_000_000,
      },
      {
        id: 'tx-5',
        date: '2026-11-20',
        accountId: 'acc-cash',
        type: 'income',
        category: 'Penjualan',
        description: 'Penjualan Tunai',
        amount: 2_000_000,
      },
    ];

    const result = calculateCashAndBankTrend6Months(accounts, transactions, '2026-12-03');

    assert.equal(result.points.length, 6);
    assert.equal(result.hasLiquidAccounts, true);
    assert.equal(result.hasBankAccounts, true);
    assert.equal(result.hasCashAccounts, true);
    assert.equal(result.hasEWalletAccounts, true);
    assert.equal(result.currentTotalBalance, 23_000_000);

    // M0 (2026-12): matches current balances exactly
    const dec = result.points[5];
    assert.equal(dec.monthKey, '2026-12');
    assert.equal(dec.bankBalance, 18_000_000);
    assert.equal(dec.cashBalance, 3_500_000);
    assert.equal(dec.eWalletBalance, 1_500_000);
    assert.equal(dec.totalBalance, 23_000_000);
    assert.equal(dec.monthlyInflow, 3_500_000);
    assert.equal(dec.monthlyOutflow, 500_000);
    assert.equal(dec.monthlyNetFlow, 3_000_000);

    // M-1 (2026-11): rolled back December deltas (Bank -3M, Cash +500k, E-Wallet -500k)
    const nov = result.points[4];
    assert.equal(nov.monthKey, '2026-11');
    assert.equal(nov.bankBalance, 15_000_000);
    assert.equal(nov.cashBalance, 4_000_000);
    assert.equal(nov.eWalletBalance, 1_000_000);
    assert.equal(nov.totalBalance, 20_000_000);

    // M-2 (2026-10): rolled back November deltas as well (Bank -5M, Cash -2M)
    const oct = result.points[3];
    assert.equal(oct.monthKey, '2026-10');
    assert.equal(oct.bankBalance, 10_000_000);
    assert.equal(oct.cashBalance, 2_000_000);
    assert.equal(oct.eWalletBalance, 1_000_000);
    assert.equal(oct.totalBalance, 13_000_000);

    // MoM & 6-month deltas
    assert.equal(result.momDelta, 3_000_000);
    assert.equal(result.sixMonthDelta, 10_000_000);
  });

  it('returns clean empty state metadata when there are no liquid cash or bank accounts', () => {
    const accounts: Account[] = [
      {
        id: 'acc-cc',
        name: 'Kartu Kredit',
        type: 'credit-card',
        startingBalance: 10_000_000,
        currentBalance: 8_000_000,
      },
    ];

    const result = calculateCashAndBankTrend6Months(accounts, [], '2026-12-03');
    assert.equal(result.hasLiquidAccounts, false);
    assert.equal(result.points.length, 6);
    assert.equal(result.currentTotalBalance, 0);
    assert.equal(result.sixMonthDelta, 0);
    assert.equal(result.sixMonthDeltaPct, null);
  });
});
