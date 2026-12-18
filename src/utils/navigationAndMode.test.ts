import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getUiModeCopy,
  isSecondaryMobileTab,
  stripCoaParenthetical,
} from './navigationAndMode';

describe('navigationAndMode', () => {
  it('identifies primary vs secondary mobile tabs accurately', () => {
    assert.equal(isSecondaryMobileTab('dashboard'), false);
    assert.equal(isSecondaryMobileTab('transactions'), false);
    assert.equal(isSecondaryMobileTab('accounts'), false);
    assert.equal(isSecondaryMobileTab('budget'), true);
    assert.equal(isSecondaryMobileTab('investments'), true);
    assert.equal(isSecondaryMobileTab('debts'), true);
    assert.equal(isSecondaryMobileTab('reports'), true);
  });

  it('hides COA badges and accounting jargon in Personal mode and enables them in Advanced mode', () => {
    const personal = getUiModeCopy('personal');
    assert.equal(personal.isPersonal, true);
    assert.equal(personal.showCoaBadges, false);
    assert.equal(personal.showAccountingDiagnostics, false);
    assert.equal(personal.balanceSheetFormatLabel, 'Ringkasan Pribadi');
    assert.equal(personal.accountHistoryHeadingPrefix, 'Riwayat Mutasi');
    assert.equal(personal.categorySuggestionHeading, 'Saran Kategori');

    const advanced = getUiModeCopy('advanced');
    assert.equal(advanced.isPersonal, false);
    assert.equal(advanced.showCoaBadges, true);
    assert.equal(advanced.showAccountingDiagnostics, true);
    assert.equal(advanced.balanceSheetFormatLabel, 'Format Standar PSAK');
  });

  it('strips COA parentheticals in Personal mode while preserving them in Advanced mode', () => {
    assert.equal(
      stripCoaParenthetical('Piutang Pribadi & Usaha (COA 1150)', 'personal'),
      'Piutang Pribadi & Usaha'
    );
    assert.equal(
      stripCoaParenthetical('Laba/Rugi Belum Terealisasi Investasi (COA 3300 OCI)', 'personal'),
      'Laba/Rugi Belum Terealisasi Investasi'
    );
    assert.equal(
      stripCoaParenthetical('Piutang Pribadi & Usaha (COA 1150)', 'advanced'),
      'Piutang Pribadi & Usaha (COA 1150)'
    );
  });
});
