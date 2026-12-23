import assert from 'node:assert/strict';
import test from 'node:test';
import { Transaction } from '../types';
import {
  computeSyncDomainFingerprints,
  detectDirtySyncDomains,
  enforceInlineReceiptSyncBudget,
  rehydrateOffloadedReceipts,
} from './syncDirtyTracker';

test('computeSyncDomainFingerprints & detectDirtySyncDomains detect only modified domains without false positives', () => {
  const accounts = [{ id: 'a1', balance: 1_000_000 }];
  const budgets = [{ category: 'Makan', limit: 2_000_000 }];
  const transactions = [{ id: 't1', amount: 50_000 }];

  const first = computeSyncDomainFingerprints({ accounts, budgets, transactions });
  // Same object references -> zero dirty domains
  const second = computeSyncDomainFingerprints({ accounts, budgets, transactions });
  assert.equal(first.compactSignature, second.compactSignature);
  assert.deepEqual(detectDirtySyncDomains(first.fingerprints, second.fingerprints), []);

  // Mutate only budgets reference
  const nextBudgets = [{ category: 'Makan', limit: 2_500_000 }];
  const third = computeSyncDomainFingerprints({ accounts, budgets: nextBudgets, transactions });
  assert.notEqual(second.compactSignature, third.compactSignature);
  assert.deepEqual(detectDirtySyncDomains(second.fingerprints, third.fingerprints), ['budgets']);
});

test('enforceInlineReceiptSyncBudget keeps newest receipts inline, offloads older oversized ones, and rehydrates from local vault', () => {
  const mockStore = new Map<string, string>();
  const globalWindowHost = globalThis as unknown as {
    window?: {
      localStorage?: {
        getItem: (k: string) => string | null;
        setItem: (k: string, v: string) => void;
      };
    };
  };
  const prevWindow = globalWindowHost.window;
  globalWindowHost.window = {
    localStorage: {
      getItem: (k: string) => mockStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mockStore.set(k, v);
      },
    },
  };

  try {
    const bigOldReceipt = 'data:image/jpeg;base64,' + 'A'.repeat(1_200);
    const bigMidReceipt = 'data:image/jpeg;base64,' + 'B'.repeat(1_200);
    const bigNewReceipt = 'data:image/jpeg;base64,' + 'C'.repeat(1_200);

    const txs: Transaction[] = [
      {
        id: 'tx-old',
        date: '2026-01-10',
        accountId: 'acc-1',
        description: 'Struk Lama',
        category: 'Belanja',
        type: 'expense',
        amount: 100_000,
        receiptFileName: 'old.jpg',
        receiptImageDataUrl: bigOldReceipt,
      },
      {
        id: 'tx-new',
        date: '2026-03-20',
        accountId: 'acc-1',
        description: 'Struk Baru',
        category: 'Belanja',
        type: 'expense',
        amount: 200_000,
        receiptFileName: 'new.jpg',
        receiptImageDataUrl: bigNewReceipt,
      },
      {
        id: 'tx-mid',
        date: '2026-02-15',
        accountId: 'acc-1',
        description: 'Struk Tengah',
        category: 'Belanja',
        type: 'expense',
        amount: 150_000,
        receiptFileName: 'mid.jpg',
        receiptImageDataUrl: bigMidReceipt,
      },
    ];

    // Budget allows 2 receipts (~2,600 bytes) but not all 3 (~3,669 bytes)
    const budgetRes = enforceInlineReceiptSyncBudget(txs, 'user-test', 2_600);
    assert.equal(budgetRes.offloadedReceiptCount, 1);

    const oldSynced = budgetRes.transactionsForSync.find((t) => t.id === 'tx-old')!;
    const midSynced = budgetRes.transactionsForSync.find((t) => t.id === 'tx-mid')!;
    const newSynced = budgetRes.transactionsForSync.find((t) => t.id === 'tx-new')!;

    // Newest & middle remain inline; oldest is offloaded while keeping receiptFileName
    assert.equal(newSynced.receiptImageDataUrl, bigNewReceipt);
    assert.equal(midSynced.receiptImageDataUrl, bigMidReceipt);
    assert.equal(oldSynced.receiptImageDataUrl, undefined);
    assert.equal(oldSynced.receiptFileName, 'old.jpg');

    // Rehydrating on reload brings back the offloaded oldest receipt seamlessly
    const rehydrated = rehydrateOffloadedReceipts(budgetRes.transactionsForSync, 'user-test');
    const oldRestored = rehydrated.find((t) => t.id === 'tx-old')!;
    assert.equal(oldRestored.receiptImageDataUrl, bigOldReceipt);
  } finally {
    globalWindowHost.window = prevWindow;
  }
});
