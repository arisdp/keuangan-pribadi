import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_COA_LIST } from '../coaUtils';
import { DEFAULT_CATEGORY_HIERARCHY, flattenCategoryHierarchy } from '../categoryHierarchy';
import { DEFAULT_MASTER_REFERENCE_CATALOG } from './masterReferenceCatalog';
import {
  getBuiltInPwmSetupReferencePack,
  mergeAdditiveCategories,
  mergeAdditiveCoaList,
  mergeAdditiveReferenceCatalog,
  parseSetupSheetCsvText,
  PWM_SETUP_REFERENCE_COAS,
} from './setupSheetReference';

describe('parseSetupSheetCsvText', () => {
  it('parses a side-by-side Google Sheets Setup CSV with TRUE/FALSE checkbox columns', () => {
    const sampleSetupCsv = [
      ',Income,,Expense,,Saving,,Investment,,Debt Payoff',
      'TRUE,Gaji Utama,TRUE,Perumahan & Sewa,TRUE,Dana Darurat Bank,TRUE,Obligasi Negara,TRUE,Leasing Motor',
      'TRUE,Royalti Buku,TRUE,Asuransi Jiwa,FALSE,Dana Pensiun Dini,TRUE,Deposito Bank,FALSE,Pinjaman Koperasi',
      'FALSE,Dividen Saham,TRUE,Pakaian Kerja,,,,,',
    ].join('\n');

    const parsed = parseSetupSheetCsvText(sampleSetupCsv, 'Setup.csv');
    assert.equal(parsed.detectedFormat, 'pwm-setup-grid');
    assert.equal(parsed.isReadmeOnly, false);
    assert.ok(parsed.categories.length >= 8);

    const royalti = parsed.categories.find((c) => c.name === 'Royalti Buku');
    assert.equal(royalti?.section, 'income');
    assert.equal(royalti?.checkedInSheet, true);

    const asuransi = parsed.categories.find((c) => c.name === 'Asuransi Jiwa');
    assert.equal(asuransi?.section, 'expense');
    assert.equal(asuransi?.coaCode, '5650');

    const danaPensiun = parsed.categories.find((c) => c.name === 'Dana Pensiun Dini');
    assert.equal(danaPensiun?.section, 'saving');
    assert.equal(danaPensiun?.checkedInSheet, false);

    const leasing = parsed.categories.find((c) => c.name === 'Leasing Motor');
    assert.equal(leasing?.section, 'liability');
    assert.equal(leasing?.coaCode, '2320');
  });

  it('detects the READ-ME guide CSV cleanly and surfaces the built-in PWM Setup reference pack', () => {
    const readmeSnippet =
      ',READ-ME,,"HI, WELCOME TO YOUR PERSONAL WEALTH MANAGEMENT",,MAKE YOUR OWN EDITABLE COPY\n,,,Budgeting & Spending Tracker';
    const parsed = parseSetupSheetCsvText(readmeSnippet, 'Copy_of_Personal_Wealth_Management');

    assert.equal(parsed.detectedFormat, 'readme-guide');
    assert.equal(parsed.isReadmeOnly, true);
    assert.ok(parsed.coas.length > 0);
    assert.ok(parsed.categories.length > 0);
  });

  it('parses vertical tabular CSV with Type, Category, and explicit COA Code', () => {
    const tabular = [
      'Type,Category,COA Code,Description',
      'Expense,Langganan Cloud,5500,Biaya cloud bulanan',
      'Income,Komisi Afiliasi,4200,Pendapatan afiliasi digital',
    ].join('\n');

    const parsed = parseSetupSheetCsvText(tabular, 'custom-setup.csv');
    assert.equal(parsed.detectedFormat, 'tabular-csv');
    assert.equal(parsed.categories.length, 2);
    assert.equal(parsed.categories[0].coaCode, '5500');
    assert.equal(parsed.categories[1].coaCode, '4200');
  });
});

describe('Non-destructive additive merges', () => {
  it('mergeAdditiveCoaList never overwrites or removes existing DEFAULT_COA_LIST entries', () => {
    // Built-in reference COAs should have zero code conflicts with DEFAULT_COA_LIST
    const defaultCodes = new Set(DEFAULT_COA_LIST.map((c) => c.code));
    for (const refCoa of PWM_SETUP_REFERENCE_COAS) {
      assert.equal(
        defaultCodes.has(refCoa.code),
        false,
        `Ref COA ${refCoa.code} should not collide with DEFAULT_COA_LIST`
      );
    }

    const withDuplicate = [
      ...PWM_SETUP_REFERENCE_COAS,
      {
        code: '1200',
        name: 'Percobaan Timpa Bank',
        category: 'Asset' as const,
        normalBalance: 'Debet' as const,
        description: 'Harus dilewati',
        sourceSheet: 'test',
      },
    ];

    const res = mergeAdditiveCoaList(DEFAULT_COA_LIST, withDuplicate);
    assert.equal(res.addedItems.length, PWM_SETUP_REFERENCE_COAS.length);
    assert.equal(res.skippedItems.length, 1);
    assert.equal(res.nextCoaList.length, DEFAULT_COA_LIST.length + PWM_SETUP_REFERENCE_COAS.length);

    // Verify original 1200 entry is completely untouched
    const bankCoa = res.nextCoaList.find((c) => c.code === '1200');
    assert.equal(bankCoa?.name, 'Bank / Tabungan');
  });

  it('mergeAdditiveCategories preserves all existing nodes and skips duplicates case-insensitively', () => {
    const pack = getBuiltInPwmSetupReferencePack();
    const beforeFlat = flattenCategoryHierarchy(DEFAULT_CATEGORY_HIERARCHY);

    const withExistingDup = [
      ...pack.categories,
      {
        id: 'dup-makanan',
        name: 'makanan',
        section: 'expense' as const,
        transactionType: 'expense' as const,
        targetParentId: 'grp-kebutuhan-pribadi',
        targetParentLabel: 'Pengeluaran > Kebutuhan Pribadi',
        coaCode: '5100',
        reportExplanation: 'Should be skipped',
        sourceSheet: 'test',
      },
    ];

    const res = mergeAdditiveCategories(DEFAULT_CATEGORY_HIERARCHY, withExistingDup);
    assert.equal(res.addedItems.length, pack.categories.length);
    assert.equal(res.skippedItems.length, 1);

    const afterFlat = flattenCategoryHierarchy(res.nextCategories);
    assert.equal(afterFlat.length, beforeFlat.length + pack.categories.length);

    // Every original node ID and COA link remains untouched
    for (const orig of beforeFlat) {
      const found = afterFlat.find((n) => n.id === orig.id);
      assert.ok(found, `Original node ${orig.id} must remain intact`);
      assert.equal(found?.name, orig.name);
      assert.equal(found?.coaCode, orig.coaCode);
    }
  });

  it('mergeAdditiveReferenceCatalog appends only missing items without removing defaults', () => {
    const pack = getBuiltInPwmSetupReferencePack();
    const first = mergeAdditiveReferenceCatalog(
      DEFAULT_MASTER_REFERENCE_CATALOG,
      pack.catalogAdditions
    );
    assert.ok(first.addedCount > 0);
    assert.ok(first.nextCatalog.debtCategories.includes('Utang Multifinance / Leasing'));
    assert.ok(first.nextCatalog.investmentCategories.includes('P2P Lending'));

    // Applying again should be idempotent (0 added)
    const second = mergeAdditiveReferenceCatalog(first.nextCatalog, pack.catalogAdditions);
    assert.equal(second.addedCount, 0);
  });
});
