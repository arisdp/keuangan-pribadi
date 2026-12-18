import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CATEGORY_HIERARCHY } from '../categoryHierarchy';
import { Transaction } from '../types';
import {
  buildCsvTablePreview,
  detectStatementSourceFormat,
  parseBankStatement,
  parseIndonesianAmount,
  parseIndonesianDate,
} from './statementImporter';

describe('statementImporter Indonesian bank & e-money parser', () => {
  it('parses Indonesian and international dates including KlikBCA DD/MM and named Indonesian months', () => {
    assert.equal(parseIndonesianDate('2026-12-17'), '2026-12-17');
    assert.equal(parseIndonesianDate('17/12/2026'), '2026-12-17');
    assert.equal(parseIndonesianDate('17-12-26'), '2026-12-17');
    assert.equal(parseIndonesianDate('17 Des 2026'), '2026-12-17');
    assert.equal(parseIndonesianDate('5 Agustus 2025'), '2025-08-05');
    assert.equal(parseIndonesianDate('17/12', 2026), '2026-12-17');
  });

  it('parses Indonesian Rp, thousands separators, decimals, shorthands, and DB/CR direction hints', () => {
    assert.deepEqual(parseIndonesianAmount('Rp 1.250.000,00'), {
      amount: 1250000,
      directionHint: null,
    });
    assert.deepEqual(parseIndonesianAmount('52,500.00 DB'), {
      amount: 52500,
      directionHint: 'debit',
    });
    assert.deepEqual(parseIndonesianAmount('12,500,000.00 CR'), {
      amount: 12500000,
      directionHint: 'credit',
    });
    assert.deepEqual(parseIndonesianAmount('-Rp45.000'), {
      amount: 45000,
      directionHint: 'debit',
    });
    assert.deepEqual(parseIndonesianAmount('+Rp 250.000'), {
      amount: 250000,
      directionHint: 'credit',
    });
    assert.deepEqual(parseIndonesianAmount('Rp1,5jt'), {
      amount: 1500000,
      directionHint: null,
    });
  });

  it('parses KlikBCA CSV with metadata preamble, DB/CR suffixes, and PEND date', () => {
    const bcaCsv = [
      'No. Rekening,1234567890',
      'Nama,ARDIAN',
      'Periode,01/12/2026 - 17/12/2026',
      'Tanggal Transaksi,Keterangan,Cabang,Jumlah,Saldo',
      '15/12,QRIS INDOMARET KEMANG,0000,"68,500.00 DB","8,431,500.00"',
      '16/12,TRSF E-BANKING CR PAYROLL PT NUSANTARA,0000,"15,000,000.00 CR","23,431,500.00"',
      'PEND,BIAYA ADMIN BULANAN,0000,"15,000.00 DB","23,416,500.00"',
      'Saldo Awal,"8,500,000.00"',
    ].join('\n');

    assert.equal(detectStatementSourceFormat(bcaCsv), 'bca');

    const result = parseBankStatement({
      rawText: bcaCsv,
      format: 'auto',
      masterCategories: DEFAULT_CATEGORY_HIERARCHY,
      referenceDate: '2026-12-17',
    });

    assert.equal(result.detectedFormat, 'bca');
    assert.equal(result.rows.length, 3);
    assert.equal(result.rows[0].date, '2026-12-15');
    assert.equal(result.rows[0].type, 'expense');
    assert.equal(result.rows[0].amount, 68500);

    assert.equal(result.rows[1].date, '2026-12-16');
    assert.equal(result.rows[1].type, 'income');
    assert.equal(result.rows[1].amount, 15000000);
    assert.equal(result.rows[1].categoryConfidence, 'high');

    assert.equal(result.rows[2].date, '2026-12-17');
    assert.equal(result.rows[2].amount, 15000);
  });

  it('parses Mandiri, BRI, and BNI dual-column Debit/Kredit semicolon CSV statements', () => {
    const mandiriCsv = [
      'Tanggal;Keterangan;Debit;Kredit;Saldo',
      '10/12/2026;PLN PASCABAYAR;485.000,00;0;12.000.000,00',
      '11/12/2026;SPBU PERTAMINA 34.123;150.000,00;0;11.850.000,00',
      '12/12/2026;DIVIDEN REKSA DANA;0;320.000,00;12.170.000,00',
    ].join('\n');

    const res = parseBankStatement({
      rawText: mandiriCsv,
      format: 'mandiri',
      masterCategories: DEFAULT_CATEGORY_HIERARCHY,
      referenceDate: '2026-12-17',
    });

    assert.equal(res.rows.length, 3);
    assert.equal(res.rows[0].type, 'expense');
    assert.equal(res.rows[0].amount, 485000);
    assert.equal(res.rows[1].amount, 150000);
    assert.equal(res.rows[2].type, 'income');
    assert.equal(res.rows[2].amount, 320000);
  });

  it('parses E-Wallet and E-Money statements (GoPay, OVO, DANA, Flazz) and pasted mobile banking notifications', () => {
    const ewalletText = [
      '17 Des 2026 Pembayaran GoFood Kopi Kenangan -Rp42.000',
      '16 Des 2026 Top Up Flazz BCA Tol Dalam Kota -Rp100.000',
      '15 Des 2026 Cashback Promo DANA +Rp15.000',
    ].join('\n');

    const res = parseBankStatement({
      rawText: ewalletText,
      format: 'auto',
      masterCategories: DEFAULT_CATEGORY_HIERARCHY,
      referenceDate: '2026-12-17',
    });

    assert.equal(res.rows.length, 3);
    assert.equal(res.rows[0].date, '2026-12-17');
    assert.equal(res.rows[0].type, 'expense');
    assert.equal(res.rows[0].amount, 42000);

    assert.equal(res.rows[1].date, '2026-12-16');
    assert.equal(res.rows[1].amount, 100000);

    assert.equal(res.rows[2].date, '2026-12-15');
    assert.equal(res.rows[2].type, 'income');
    assert.equal(res.rows[2].amount, 15000);
  });

  it('supports Generic CSV with custom column mapping', () => {
    const customCsv = [
      'Catatan|Tgl|Arah|Nilai',
      'Langganan Netflix|2026-12-05|KELUAR|186000',
      'Bonus Proyek|2026-12-06|MASUK|2500000',
    ]
      .join('\n')
      .replace(/\|/g, ',');

    const preview = buildCsvTablePreview(customCsv);
    assert.equal(preview.headers.length, 4);

    const res = parseBankStatement({
      rawText: customCsv,
      format: 'generic_csv',
      columnMapping: {
        dateCol: 1,
        descCol: 0,
        amountCol: 3,
        debitCol: null,
        creditCol: null,
        typeCol: 2,
        hasHeader: true,
      },
      masterCategories: DEFAULT_CATEGORY_HIERARCHY,
    });

    assert.equal(res.rows.length, 2);
    assert.equal(res.rows[0].description, 'Langganan Netflix');
    assert.equal(res.rows[0].type, 'expense');
    assert.equal(res.rows[0].amount, 186000);
    assert.equal(res.rows[1].type, 'income');
    assert.equal(res.rows[1].amount, 2500000);
  });

  it('detects ledger exact duplicates, likely duplicates, and within-batch duplicates while unselecting them by default', () => {
    const existingTransactions: Transaction[] = [
      {
        id: 'tx-existing-1',
        date: '2026-12-15',
        accountId: 'acc-bca',
        type: 'expense',
        category: 'Belanja Harian',
        description: 'Belanja Indomaret Kemang',
        amount: 68500,
      },
    ];

    const paste = [
      '15/12/2026,QRIS INDOMARET KEMANG,0000,"68,500.00 DB","8,431,500.00"',
      '16/12/2026,KOPI STARBUCKS GI,0000,"55,000.00 DB","8,376,500.00"',
      '16/12/2026,KOPI STARBUCKS GI,0000,"55,000.00 DB","8,321,500.00"',
    ].join('\n');

    const res = parseBankStatement({
      rawText: paste,
      format: 'bca',
      targetAccountId: 'acc-bca',
      masterCategories: DEFAULT_CATEGORY_HIERARCHY,
      existingTransactions,
    });

    assert.equal(res.rows.length, 3);
    // Row 0 matches existing ledger tx -> flagged as ledger_exact & deselected
    assert.equal(res.rows[0].duplicate?.kind, 'ledger_exact');
    assert.equal(res.rows[0].selected, false);
    // Row 1 is new -> selected
    assert.equal(res.rows[1].duplicate, null);
    assert.equal(res.rows[1].selected, true);
    // Row 2 repeats Row 1 in same batch -> flagged as batch_duplicate & deselected
    assert.equal(res.rows[2].duplicate?.kind, 'batch_duplicate');
    assert.equal(res.rows[2].selected, false);
  });
});
