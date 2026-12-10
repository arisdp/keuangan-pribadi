import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CATEGORY_HIERARCHY,
  flattenCategoryHierarchy,
  getUnifiedCategoryOptionsForType,
  groupUnifiedCategoryOptions,
  resolveCategoryCoaInfo,
} from '../categoryHierarchy';
import { DEFAULT_COA_LIST } from '../coaUtils';
import { DEFAULT_MASTER_REFERENCE_CATALOG } from './masterReferenceCatalog';
import { Account, Transaction } from '../types';
import {
  deduplicateCategoryTree,
  fixInvalidCategoryCoaLinks,
  optimizeReferenceCatalog,
  registerOrphanTransactionCategories,
  runMasterDataAudit,
  syncAccountsExplicitCoaCodes,
} from './masterDataAudit';

describe('Master Data Audit & Safe Optimizer Engine', () => {
  it('reports zero issues and 100% coverage on clean default master data', () => {
    const accounts: Account[] = [
      { id: 'acc-1', name: 'BCA Utama', type: 'bank', startingBalance: 5_000_000, currentBalance: 5_000_000, coaCode: '1200' },
      { id: 'acc-2', name: 'Dompet Tunai', type: 'cash', startingBalance: 500_000, currentBalance: 500_000, coaCode: '1100' },
    ];
    const transactions: Transaction[] = [
      {
        id: 'tx-1',
        date: '2026-10-01',
        type: 'expense',
        amount: 75_000,
        category: 'Makanan',
        accountId: 'acc-1',
        description: 'Makan siang',
      },
    ];

    const audit = runMasterDataAudit({
      categories: DEFAULT_CATEGORY_HIERARCHY,
      coaList: DEFAULT_COA_LIST,
      accounts,
      transactions,
      referenceCatalog: DEFAULT_MASTER_REFERENCE_CATALOG,
    });

    assert.equal(audit.totalOpenIssues, 0);
    assert.equal(audit.categoryCoaCoveragePct, 100);
    assert.equal(audit.accountCoaCoveragePct, 100);
    assert.equal(audit.transactionCategoryCoveragePct, 100);
  });

  it('detects invalid COA links, duplicate categories, unmapped accounts, orphan tx categories, and catalog duplicates', () => {
    const mutatedTree = JSON.parse(JSON.stringify(DEFAULT_CATEGORY_HIERARCHY));
    // Inject invalid COA link & duplicate leaf name
    mutatedTree[3].children[0].children.push(
      {
        id: 'broken-node',
        name: 'Pendapatan Kustom',
        type: 'item',
        transactionType: 'income',
        coaCode: '9999', // nonexistent COA
        parentId: mutatedTree[3].children[0].id,
      },
      {
        id: 'dup-gaji',
        name: 'gaji utama', // case-insensitive duplicate
        type: 'item',
        transactionType: 'income',
        coaCode: '4100',
        parentId: mutatedTree[3].children[0].id,
      }
    );

    const partialCoas = DEFAULT_COA_LIST.filter((c) => c.code !== '5750');
    const accounts: Account[] = [
      { id: 'acc-1', name: 'Mandiri', type: 'bank', startingBalance: 2_000_000, currentBalance: 2_000_000 }, // missing explicit coaCode
    ];
    const transactions: Transaction[] = [
      {
        id: 'tx-orphan-1',
        date: '2026-10-12',
        type: 'expense',
        amount: 150_000,
        category: 'Servis Sepeda',
        accountId: 'acc-1',
        description: 'Bengkel',
      },
    ];
    const messyCatalog = {
      ...DEFAULT_MASTER_REFERENCE_CATALOG,
      debtCategories: [
        ...DEFAULT_MASTER_REFERENCE_CATALOG.debtCategories,
        DEFAULT_MASTER_REFERENCE_CATALOG.debtCategories[0].toLowerCase(),
        '  ',
      ],
    };

    const audit = runMasterDataAudit({
      categories: mutatedTree,
      coaList: partialCoas,
      accounts,
      transactions,
      referenceCatalog: messyCatalog,
    });

    const ids = new Set(audit.findings.map((f) => f.id));
    assert.ok(ids.has('missing-default-coas'));
    assert.ok(ids.has('invalid-category-coa-links'));
    assert.ok(ids.has('duplicate-category-names'));
    assert.ok(ids.has('accounts-missing-explicit-coa'));
    assert.ok(ids.has('orphan-transaction-categories'));
    assert.ok(ids.has('duplicate-reference-catalog'));
    assert.equal(audit.orphanTransactionCount, 1);

    // Apply each safe fix and confirm clean resolution
    const fixedCoaLinks = fixInvalidCategoryCoaLinks(mutatedTree, DEFAULT_COA_LIST);
    assert.ok(fixedCoaLinks.fixedCount >= 1);

    const dedupedTree = deduplicateCategoryTree(fixedCoaLinks.nextCategories);
    assert.equal(dedupedTree.removedCount, 1);

    const registeredOrphans = registerOrphanTransactionCategories(
      dedupedTree.nextCategories,
      transactions,
      DEFAULT_COA_LIST
    );
    assert.deepEqual(registeredOrphans.addedNames, ['Servis Sepeda']);
    const flatAfter = flattenCategoryHierarchy(registeredOrphans.nextCategories);
    assert.ok(flatAfter.some((n) => n.name === 'Servis Sepeda'));

    const syncedAccounts = syncAccountsExplicitCoaCodes(accounts, DEFAULT_COA_LIST);
    assert.equal(syncedAccounts.syncedCount, 1);
    assert.equal(syncedAccounts.nextAccounts[0].coaCode, '1200');

    const cleanedCatalog = optimizeReferenceCatalog(messyCatalog);
    assert.equal(cleanedCatalog.removedCount, 2);

    // Final re-audit should be 100% clean
    const finalAudit = runMasterDataAudit({
      categories: registeredOrphans.nextCategories,
      coaList: DEFAULT_COA_LIST,
      accounts: syncedAccounts.nextAccounts,
      transactions,
      referenceCatalog: cleanedCatalog.nextCatalog,
    });
    assert.equal(finalAudit.totalOpenIssues, 0);
    assert.equal(finalAudit.categoryCoaCoveragePct, 100);
    assert.equal(finalAudit.accountCoaCoveragePct, 100);
    assert.equal(finalAudit.transactionCategoryCoveragePct, 100);
  });

  it('unifies category & COA options without duplicating raw system COA names or container headers', () => {
    const expenseOptions = getUnifiedCategoryOptionsForType({
      transactionType: 'expense',
      masterCategories: DEFAULT_CATEGORY_HIERARCHY,
      coaList: DEFAULT_COA_LIST,
      transactions: [
        { type: 'expense', category: 'Makanan' },
        { type: 'expense', category: 'Makanan' },
        { type: 'expense', category: 'Bensin Kustom' },
      ],
    });

    const names = expenseOptions.map((o) => o.name);
    assert.ok(names.includes('Makanan'));
    assert.ok(names.includes('Bensin Kustom'));
    // Must not dump raw duplicate COA ledger titles or container groups or non-cash closing adjustments
    assert.equal(names.includes('Beban Makanan & Minuman'), false);
    assert.equal(names.includes('Kebutuhan Pribadi'), false);
    assert.equal(names.includes('Penyusutan Aset Tetap'), false);

    const makananOpt = expenseOptions.find((o) => o.name === 'Makanan');
    assert.equal(makananOpt?.coaCode, '5100');
    assert.equal(makananOpt?.coaName, 'Beban Makanan & Minuman');
    assert.equal(makananOpt?.usageCount, 2);

    const grouped = groupUnifiedCategoryOptions(expenseOptions);
    assert.ok(grouped.some((g) => g.groupName === 'Kebutuhan Pribadi'));
    assert.ok(grouped.some((g) => g.groupName === 'Kategori Riwayat / Kustom'));

    const investOptions = getUnifiedCategoryOptionsForType({
      transactionType: 'investment',
      masterCategories: DEFAULT_CATEGORY_HIERARCHY,
      coaList: DEFAULT_COA_LIST,
    });
    assert.ok(investOptions.some((o) => o.name === 'Logam Mulia (Emas)' && o.coaCode === '1500'));
    assert.ok(investOptions.some((o) => o.name === 'Investasi Saham' && o.coaCode === '1500'));

    // Fallback alias check
    assert.equal(resolveCategoryCoaInfo('Cryptocurrency', DEFAULT_CATEGORY_HIERARCHY, DEFAULT_COA_LIST).coaCode, '1500');
    assert.equal(resolveCategoryCoaInfo('Bisnis Riil', DEFAULT_CATEGORY_HIERARCHY, DEFAULT_COA_LIST).coaCode, '1500');
    assert.equal(resolveCategoryCoaInfo('Lainnya', DEFAULT_CATEGORY_HIERARCHY, DEFAULT_COA_LIST, undefined, 'expense').coaCode, '5900');
    assert.equal(resolveCategoryCoaInfo('Lainnya', DEFAULT_CATEGORY_HIERARCHY, DEFAULT_COA_LIST, undefined, 'income').coaCode, '4400');
  });
});
