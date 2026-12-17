import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_COA_LIST } from '../coaUtils';
import { CategoryNode, DEFAULT_CATEGORY_HIERARCHY } from '../categoryHierarchy';
import {
  COA_CODE_DEFAULT_ICON_MAP,
  ICON_PICKER_FILTER_TABS,
  autoMatchAccountsIcons,
  autoMatchCategoryTreeIcons,
  autoMatchCoaListIcons,
  detectIndonesianBrandByName,
  getBrandPickerFilterType,
  inferInitialIconPickerFilter,
  resolveAccountBrand,
  resolveAccountVisual,
  resolveCategoryIcon,
  resolveCategoryVisual,
  resolveCoaIcon,
  resolveCoaVisual,
  toBrandIconKey,
} from './iconRegistry';

describe('iconRegistry smart resolution', () => {
  it('resolves Indonesian banks, digital banks, e-wallets, and paylater accurately without keyword collisions', () => {
    assert.equal(resolveAccountBrand({ name: 'Blu by BCA Digital', type: 'bank' }).key, 'blu');
    assert.equal(resolveAccountBrand({ name: 'BCA Tahapan Utama', type: 'bank' }).key, 'bca');
    assert.equal(resolveAccountBrand({ name: 'Bank Mandiri Payroll', type: 'bank' }).key, 'mandiri');
    assert.equal(resolveAccountBrand({ name: 'BRI BritAma', type: 'bank' }).key, 'bri');
    assert.equal(resolveAccountBrand({ name: 'BNI Taplus', type: 'bank' }).key, 'bni');
    assert.equal(resolveAccountBrand({ name: 'BSI Syariah', type: 'bank' }).key, 'bsi');
    assert.equal(resolveAccountBrand({ name: 'Bank Jago Kantong Utama', type: 'bank' }).key, 'jago');
    assert.equal(resolveAccountBrand({ name: 'SeaBank Tabungan', type: 'bank' }).key, 'seabank');
    assert.equal(resolveAccountBrand({ name: 'SPayLater Shopee', type: 'paylater' }).key, 'spaylater');
    assert.equal(resolveAccountBrand({ name: 'ShopeePay Harian', type: 'e-wallet' }).key, 'shopeepay');
    assert.equal(resolveAccountBrand({ name: 'GoPay Later Cicilan', type: 'paylater' }).key, 'gopaylater');
    assert.equal(resolveAccountBrand({ name: 'GoPay Utama', type: 'e-wallet' }).key, 'gopay');
    assert.equal(resolveAccountBrand({ name: 'OVO Cash', type: 'e-wallet' }).key, 'ovo');
    assert.equal(resolveAccountBrand({ name: 'DANA Dompet', type: 'e-wallet' }).key, 'dana');
    assert.equal(resolveAccountBrand({ name: 'Kredivo Limit', type: 'paylater' }).key, 'kredivo');
    assert.equal(resolveAccountBrand({ name: 'Kas Kecil Kantor', type: 'cash' }).key, 'petty_cash');
    assert.equal(resolveAccountBrand({ name: 'Dompet Tunai', type: 'cash' }).key, 'cash');
  });

  it('resolves Indonesian card-based and server-based e-money brands ahead of parent bank names', () => {
    assert.equal(resolveAccountBrand({ name: 'Mandiri e-Money Tol', type: 'e-wallet' }).key, 'emoney_mandiri');
    assert.equal(resolveAccountBrand({ name: 'Kartu e-Money Mandiri', type: 'e-wallet' }).key, 'emoney_mandiri');
    assert.equal(resolveAccountBrand({ name: 'BCA Flazz Harian', type: 'e-wallet' }).key, 'flazz');
    assert.equal(resolveAccountBrand({ name: 'BRI BRIZZI Parkir', type: 'e-wallet' }).key, 'brizzi');
    assert.equal(resolveAccountBrand({ name: 'BNI TapCash Commuter', type: 'e-wallet' }).key, 'tapcash');
    assert.equal(resolveAccountBrand({ name: 'JakCard Bank DKI', type: 'e-wallet' }).key, 'jakcard');
    assert.equal(resolveAccountBrand({ name: 'KMT KAI Commuter', type: 'e-wallet' }).key, 'kmt');
    assert.equal(resolveAccountBrand({ name: 'MegaCash Bank Mega', type: 'e-wallet' }).key, 'megacash');
    assert.equal(resolveAccountBrand({ name: 'Nobu e-Money', type: 'e-wallet' }).key, 'nobu_emoney');
    assert.equal(resolveAccountBrand({ name: 'Kartu e-Toll Cadangan', type: 'e-wallet' }).key, 'etoll_generic');
    assert.equal(resolveAccountBrand({ name: 'Sakuku BCA', type: 'e-wallet' }).key, 'sakuku');
    assert.equal(resolveAccountBrand({ name: 'Virgo e-Money Alfamart', type: 'e-wallet' }).key, 'virgo');
    assert.equal(resolveAccountBrand({ name: 'DOKU Wallet', type: 'e-wallet' }).key, 'doku');
    assert.equal(resolveAccountBrand({ name: 'MotionPay Utama', type: 'e-wallet' }).key, 'motionpay');
    assert.equal(resolveAccountBrand({ name: 'KasPro Saldo', type: 'e-wallet' }).key, 'kaspro');
    assert.equal(resolveAccountBrand({ name: 'JakOne Pay', type: 'e-wallet' }).key, 'jakonepay');
    assert.equal(resolveAccountBrand({ name: 'TrueMoney Indonesia', type: 'e-wallet' }).key, 'truemoney');
    assert.equal(resolveAccountBrand({ name: 'SpeedCash', type: 'e-wallet' }).key, 'speedcash');
    assert.equal(resolveAccountBrand({ name: 'Finpay Money', type: 'e-wallet' }).key, 'finpay');
    assert.equal(resolveAccountBrand({ name: 'OCTO Pay CIMB', type: 'e-wallet' }).key, 'octopay');
    assert.equal(resolveAccountBrand({ name: 'QRIS Merchant', type: 'e-wallet' }).key, 'qris');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Top Up Flazz BCA' }), 'ewallet');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Isi Saldo Mandiri e-Money' }), 'ewallet');
  });

  it('detects popular Indonesian utilities, telecom, e-commerce, mobility, and subscription brands while avoiding false positives', () => {
    assert.equal(detectIndonesianBrandByName('Tagihan PLN Bulanan')?.key, 'pln');
    assert.equal(detectIndonesianBrandByName('Token Listrik Rumah')?.key, 'pln');
    assert.equal(detectIndonesianBrandByName('Air PDAM')?.key, 'pdam');
    assert.equal(detectIndonesianBrandByName('Iuran BPJS Kesehatan')?.key, 'bpjs');
    assert.equal(detectIndonesianBrandByName('WiFi IndiHome')?.key, 'indihome');
    assert.equal(detectIndonesianBrandByName('Pulsa Telkomsel')?.key, 'telkomsel');
    assert.equal(detectIndonesianBrandByName('Paket Data XL')?.key, 'xl');
    assert.equal(detectIndonesianBrandByName('Internet Biznet')?.key, 'biznet');
    assert.equal(detectIndonesianBrandByName('Bensin Pertamina')?.key, 'pertamina');
    assert.equal(detectIndonesianBrandByName('Belanja Shopee')?.key, 'shopee');
    assert.equal(detectIndonesianBrandByName('Checkout Tokopedia')?.key, 'tokopedia');
    assert.equal(detectIndonesianBrandByName('GrabFood Makan Siang')?.key, 'grab');
    assert.equal(detectIndonesianBrandByName('GoFood & GoRide')?.key, 'gojek');
    assert.equal(detectIndonesianBrandByName('Belanja Indomaret')?.key, 'indomaret');
    assert.equal(detectIndonesianBrandByName('Belanja Alfamart')?.key, 'alfamart');
    assert.equal(detectIndonesianBrandByName('Tiket KAI Commuter')?.key, 'kai');
    assert.equal(detectIndonesianBrandByName('Hotel Traveloka')?.key, 'traveloka');
    assert.equal(detectIndonesianBrandByName('Langganan Netflix')?.key, 'netflix');
    assert.equal(detectIndonesianBrandByName('Spotify Premium')?.key, 'spotify');
    assert.equal(detectIndonesianBrandByName('YouTube Premium')?.key, 'youtube');
    assert.equal(detectIndonesianBrandByName('Top Up DANA')?.key, 'dana');

    // False-positive guards for Indonesian financial terms
    assert.equal(detectIndonesianBrandByName('Dana Darurat'), undefined);
    assert.equal(detectIndonesianBrandByName('Dana Pensiun'), undefined);
    assert.equal(detectIndonesianBrandByName('Reksa Dana Pasar Uang'), undefined);
    assert.equal(detectIndonesianBrandByName('Cashback Belanja'), undefined);
    assert.equal(detectIndonesianBrandByName('Makanan & Minuman'), undefined);
  });

  it('prioritizes explicit manual iconKey override over automatic brand detection', () => {
    const resolved = resolveAccountBrand({
      name: 'Tabungan Nikah Bersama',
      type: 'bank',
      iconKey: 'jago',
    });
    assert.equal(resolved.key, 'jago');

    const manualSemanticOnBrandCategory = resolveCategoryVisual({
      name: 'Belanja Shopee',
      iconKey: 'coffee',
    });
    assert.equal(manualSemanticOnBrandCategory.kind, 'semantic');
    if (manualSemanticOnBrandCategory.kind === 'semantic') {
      assert.equal(manualSemanticOnBrandCategory.semantic.key, 'coffee');
      assert.equal(manualSemanticOnBrandCategory.source, 'manual');
    }

    const manualSemanticOnAccount = resolveAccountVisual({
      name: 'BCA Tabungan',
      type: 'bank',
      iconKey: 'semantic:piggy_saving',
    });
    assert.equal(manualSemanticOnAccount.kind, 'semantic');
  });

  it('resolves category and COA visuals automatically to Indonesian brand badges when no manual icon is set', () => {
    const plnCat = resolveCategoryVisual({ name: 'Tagihan PLN', transactionType: 'expense' });
    assert.equal(plnCat.kind, 'brand');
    if (plnCat.kind === 'brand') {
      assert.equal(plnCat.brand.key, 'pln');
      assert.equal(plnCat.source, 'auto-brand');
    }

    const bcaCat = resolveCategoryVisual({ name: 'Biaya Admin BCA', transactionType: 'expense' });
    assert.equal(bcaCat.kind, 'brand');
    if (bcaCat.kind === 'brand') {
      assert.equal(bcaCat.brand.key, 'bca');
      assert.equal(bcaCat.source, 'auto-brand');
    }

    const gopayCoa = resolveCoaVisual({ code: '1310', name: 'Saldo GoPay Operasional', category: 'Asset' });
    assert.equal(gopayCoa.kind, 'brand');
    if (gopayCoa.kind === 'brand') {
      assert.equal(gopayCoa.brand.key, 'gopay');
      assert.equal(gopayCoa.source, 'auto-brand');
    }
  });

  it('bulk auto-matches unassigned categories, COAs, and accounts without overwriting manual icons', () => {
    const tree: CategoryNode[] = [
      {
        id: 'type-expense',
        name: 'Pengeluaran',
        type: 'type',
        transactionType: 'expense',
        children: [
          { id: 'cat-1', name: 'Tagihan PLN', type: 'item', transactionType: 'expense' },
          { id: 'cat-2', name: 'Belanja Shopee', type: 'item', transactionType: 'expense', iconKey: 'shopping' },
          { id: 'cat-3', name: 'Biaya Admin BCA', type: 'item', transactionType: 'expense' },
          { id: 'cat-4', name: 'Dana Darurat', type: 'item', transactionType: 'saving' },
        ],
      },
    ];

    const catRes = autoMatchCategoryTreeIcons(tree);
    assert.equal(catRes.matchedItems.length, 2);
    const children = catRes.nextCategories[0].children!;
    assert.equal(children[0].iconKey, toBrandIconKey('pln'));
    assert.equal(children[1].iconKey, 'shopping'); // manual preserved
    assert.equal(children[2].iconKey, toBrandIconKey('bca'));
    assert.equal(children[3].iconKey, undefined); // non-brand untouched

    const coaRes = autoMatchCoaListIcons([
      { code: '1210', name: 'Bank Mandiri Utama', category: 'Asset', normalBalance: 'Debet', description: '' },
      { code: '1220', name: 'Bank BCA Manual', category: 'Asset', normalBalance: 'Debet', description: '', iconKey: 'bank_account' },
    ]);
    assert.equal(coaRes.matchedItems.length, 1);
    assert.equal(coaRes.nextCoaList[0].iconKey, toBrandIconKey('mandiri'));
    assert.equal(coaRes.nextCoaList[1].iconKey, 'bank_account');

    const accRes = autoMatchAccountsIcons([
      { id: 'a1', name: 'GoPay Harian', type: 'e-wallet' },
      { id: 'a2', name: 'BCA Prioritas', type: 'bank', iconKey: 'jago' },
      { id: 'a3', name: 'Rekening Umum', type: 'bank' },
    ]);
    assert.equal(accRes.matchedItems.length, 1);
    assert.equal(accRes.nextAccounts[0].iconKey, 'gopay');
    assert.equal(accRes.nextAccounts[1].iconKey, 'jago'); // manual preserved
    assert.equal(accRes.nextAccounts[2].iconKey, undefined);
  });

  it('infers smart initial Icon Picker filter tabs for Bank, E-Wallet, Credit Card, Merchant, Transport, and General categories', () => {
    assert.deepEqual(
      ICON_PICKER_FILTER_TABS.map((t) => t.id),
      ['all', 'bank', 'ewallet', 'credit_card', 'merchant_utility', 'transport', 'general']
    );
    assert.equal(getBrandPickerFilterType('digital_bank'), 'bank');
    assert.equal(getBrandPickerFilterType('ewallet'), 'ewallet');
    assert.equal(getBrandPickerFilterType('credit_paylater'), 'credit_card');
    assert.equal(getBrandPickerFilterType('merchant_utility'), 'merchant_utility');
    assert.equal(getBrandPickerFilterType('transport'), 'transport');

    assert.equal(inferInitialIconPickerFilter({ mode: 'account', type: 'bank', name: 'BCA' }), 'bank');
    assert.equal(inferInitialIconPickerFilter({ mode: 'account', type: 'e-wallet', name: 'GoPay' }), 'ewallet');
    assert.equal(inferInitialIconPickerFilter({ mode: 'account', type: 'credit-card', name: 'Visa' }), 'credit_card');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Tagihan PLN' }), 'merchant_utility');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Biaya Admin BCA' }), 'bank');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Top Up OVO' }), 'ewallet');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Tiket Pesawat' }), 'transport');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Penerbangan Internasional' }), 'transport');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Tiket Singapore Airlines' }), 'transport');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Naik MRT' }), 'transport');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'LRT Pagi' }), 'transport');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Kapal Ferry' }), 'transport');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Tiket Kereta Api' }), 'transport');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Bus Damri' }), 'transport');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', code: '5400', name: 'Beban Transportasi' }), 'transport');
    assert.equal(inferInitialIconPickerFilter({ mode: 'semantic', name: 'Makanan & Minuman' }), 'general');
  });

  it('resolves distinct transportation mode icons for Pesawat, Penerbangan Internasional, Kapal, Kereta, Bus, LRT, and MRT', () => {
    assert.equal(resolveCategoryIcon({ name: 'Tiket Pesawat', transactionType: 'expense' }).key, 'travel');
    assert.equal(resolveCategoryIcon({ name: 'Pesawat Terbang', transactionType: 'expense' }).key, 'travel');
    assert.equal(resolveCategoryIcon({ name: 'Penerbangan Internasional', transactionType: 'expense' }).key, 'international_flight');
    assert.equal(resolveCategoryIcon({ name: 'Tiket Luar Negeri', transactionType: 'expense' }).key, 'international_flight');
    assert.equal(resolveCategoryIcon({ name: 'Paspor & Visa', transactionType: 'expense' }).key, 'international_flight');
    assert.equal(resolveCategoryIcon({ name: 'Lounge Bandara', transactionType: 'expense' }).key, 'flight_departure');
    assert.equal(resolveCategoryIcon({ name: 'Kapal Ferry', transactionType: 'expense' }).key, 'ship');
    assert.equal(resolveCategoryIcon({ name: 'Kereta Api', transactionType: 'expense' }).key, 'train');
    assert.equal(resolveCategoryIcon({ name: 'Bus Damri', transactionType: 'expense' }).key, 'transit');
    assert.equal(resolveCategoryIcon({ name: 'LRT', transactionType: 'expense' }).key, 'lrt');
    assert.equal(resolveCategoryIcon({ name: 'MRT', transactionType: 'expense' }).key, 'mrt');
    assert.equal(resolveCategoryIcon({ name: 'Taksi Online', transactionType: 'expense' }).key, 'taxi');

    // Explicit Indonesian & global transit operators resolve to their operator badges
    assert.equal(detectIndonesianBrandByName('MRT Jakarta')?.key, 'mrt_jakarta');
    assert.equal(detectIndonesianBrandByName('LRT Jabodebek')?.key, 'lrt_id');
    assert.equal(detectIndonesianBrandByName('TransJakarta')?.key, 'transjakarta');
    assert.equal(detectIndonesianBrandByName('Kapal PELNI')?.key, 'pelni');
    assert.equal(detectIndonesianBrandByName('Tiket Garuda Indonesia')?.key, 'garuda');
    assert.equal(detectIndonesianBrandByName('Tiket Singapore Airlines')?.key, 'singapore_airlines');
    assert.equal(detectIndonesianBrandByName('Penerbangan Emirates')?.key, 'emirates');
    assert.equal(detectIndonesianBrandByName('Tiket Japan Airlines')?.key, 'ana_jal');
    assert.equal(detectIndonesianBrandByName('Maskapai Internasional')?.key, 'global_airline');
    assert.equal(detectIndonesianBrandByName('Taksi Bluebird')?.key, 'bluebird');
  });

  it('falls back cleanly by account type for unrecognized custom names', () => {
    assert.equal(resolveAccountBrand({ name: 'Rekening Rahasia', type: 'bank' }).key, 'bank_generic');
    assert.equal(resolveAccountBrand({ name: 'Dompet Digital Baru', type: 'e-wallet' }).key, 'ewallet_generic');
    assert.equal(resolveAccountBrand({ name: 'Kartu Platinum', type: 'credit-card' }).key, 'credit_card_generic');
    assert.equal(resolveAccountBrand({ name: 'Cicilan Online', type: 'paylater' }).key, 'paylater_generic');
  });

  it('maps every standard DEFAULT_COA_LIST code to a specific semantic icon', () => {
    for (const coa of DEFAULT_COA_LIST) {
      assert.ok(COA_CODE_DEFAULT_ICON_MAP[coa.code], `Missing icon mapping for COA ${coa.code}`);
      const icon = resolveCoaIcon({ code: coa.code, name: coa.name, category: coa.category });
      assert.equal(icon.key, COA_CODE_DEFAULT_ICON_MAP[coa.code]);
    }
  });

  it('resolves category icons via manual override, semantic keywords, and linked COA fallback', () => {
    assert.equal(
      resolveCategoryIcon({
        name: 'Makanan & Minuman',
        transactionType: 'expense',
        categories: DEFAULT_CATEGORY_HIERARCHY,
      }).key,
      'food'
    );

    assert.equal(
      resolveCategoryIcon({
        name: 'Logam Mulia (Emas)',
        transactionType: 'investment',
        categories: DEFAULT_CATEGORY_HIERARCHY,
      }).key,
      'gold_gem'
    );

    assert.equal(
      resolveCategoryIcon({
        name: 'Zakat & Infak Bulanan',
        transactionType: 'expense',
      }).key,
      'charity'
    );

    assert.equal(
      resolveCategoryIcon({
        name: 'Pos Custom Tanpa Keyword',
        iconKey: 'coffee',
      }).key,
      'coffee'
    );
  });
});
