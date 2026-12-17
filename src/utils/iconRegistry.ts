import { AccountCOA } from '../coaUtils';
import { CategoryNode } from '../categoryHierarchy';

export const BRAND_ICON_PREFIX = 'brand:';
export const SEMANTIC_ICON_PREFIX = 'semantic:';

export type AccountBrandGroup =
  | 'bank'
  | 'digital_bank'
  | 'ewallet'
  | 'credit_paylater'
  | 'merchant_utility'
  | 'transport'
  | 'cash_general';

export type IconPickerFilterType =
  | 'all'
  | 'bank'
  | 'ewallet'
  | 'credit_card'
  | 'merchant_utility'
  | 'transport'
  | 'general';

export const ICON_PICKER_FILTER_TABS: { id: IconPickerFilterType; label: string }[] = [
  { id: 'all', label: 'Semua' },
  { id: 'bank', label: 'Bank' },
  { id: 'ewallet', label: 'E-Wallet & E-Money' },
  { id: 'credit_card', label: 'Kartu Kredit' },
  { id: 'merchant_utility', label: 'Merchant & Utilitas' },
  { id: 'transport', label: 'Transportasi' },
  { id: 'general', label: 'Kategori Umum' },
];

export type AccountBrandVisualStyle =
  | 'monogram'
  | 'ribbon'
  | 'corner'
  | 'wave'
  | 'nfc_card'
  | 'dual_circle'
  | 'visa_bar'
  | 'bag'
  | 'star'
  | 'cash'
  | 'generic_bank'
  | 'generic_ewallet'
  | 'generic_card'
  | 'generic_paylater'
  | 'generic_loan';

export interface AccountBrandSpec {
  key: string;
  label: string;
  shortLabel: string;
  group: AccountBrandGroup;
  monogram: string;
  bg: string;
  accent?: string;
  textColor: string;
  style: AccountBrandVisualStyle;
  keywords: string[];
}

export const ACCOUNT_BRAND_GROUPS: { id: AccountBrandGroup; label: string }[] = [
  { id: 'bank', label: 'Bank' },
  { id: 'digital_bank', label: 'Bank Digital' },
  { id: 'ewallet', label: 'E-Wallet & E-Money' },
  { id: 'credit_paylater', label: 'Kartu & PayLater' },
  { id: 'merchant_utility', label: 'Merchant & Utilitas' },
  { id: 'transport', label: 'Transportasi & Operator' },
  { id: 'cash_general', label: 'Kas & Umum' },
];

export const getBrandPickerFilterType = (
  group: AccountBrandGroup
): Exclude<IconPickerFilterType, 'all'> => {
  switch (group) {
    case 'bank':
    case 'digital_bank':
      return 'bank';
    case 'ewallet':
      return 'ewallet';
    case 'credit_paylater':
      return 'credit_card';
    case 'merchant_utility':
      return 'merchant_utility';
    case 'transport':
      return 'transport';
    case 'cash_general':
    default:
      return 'general';
  }
};

export const ACCOUNT_BRAND_CATALOG: AccountBrandSpec[] = [
  // === Digital Banks (checked before conventional banks so "Blu BCA" matches Blu before BCA) ===
  {
    key: 'blu',
    label: 'blu by BCA Digital',
    shortLabel: 'blu',
    group: 'digital_bank',
    monogram: 'blu',
    bg: '#00B4D8',
    accent: '#0077B6',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['blu by bca', 'blu bca', 'bca digital', 'blu'],
  },
  {
    key: 'jago',
    label: 'Bank Jago',
    shortLabel: 'Jago',
    group: 'digital_bank',
    monogram: 'JAGO',
    bg: '#FDB813',
    accent: '#7C3AED',
    textColor: '#1E1B4B',
    style: 'corner',
    keywords: ['bank jago', 'jago syariah', 'jago'],
  },
  {
    key: 'seabank',
    label: 'SeaBank',
    shortLabel: 'SeaBank',
    group: 'digital_bank',
    monogram: 'Sea',
    bg: '#EE4D2D',
    accent: '#FF8A65',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['seabank', 'sea bank'],
  },
  {
    key: 'jenius',
    label: 'Jenius (BTPN / SMBC)',
    shortLabel: 'Jenius',
    group: 'digital_bank',
    monogram: 'JN',
    bg: '#00A9E0',
    accent: '#F59E0B',
    textColor: '#FFFFFF',
    style: 'star',
    keywords: ['jenius', 'btpn', 'smbc'],
  },
  {
    key: 'allo',
    label: 'Allo Bank',
    shortLabel: 'Allo',
    group: 'digital_bank',
    monogram: 'Allo',
    bg: '#6C2BD9',
    accent: '#A78BFA',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['allo bank', 'allobank', 'allo'],
  },
  {
    key: 'neo',
    label: 'Bank Neo Commerce (BNC)',
    shortLabel: 'Neo',
    group: 'digital_bank',
    monogram: 'NEO',
    bg: '#FFD100',
    accent: '#111827',
    textColor: '#111827',
    style: 'corner',
    keywords: ['bank neo', 'neobank', 'neo commerce', 'bnc'],
  },
  {
    key: 'superbank',
    label: 'Superbank',
    shortLabel: 'Super',
    group: 'digital_bank',
    monogram: 'SUP',
    bg: '#65A30D',
    accent: '#BEF264',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['superbank', 'super bank'],
  },
  {
    key: 'krom',
    label: 'Krom Bank',
    shortLabel: 'Krom',
    group: 'digital_bank',
    monogram: 'KRM',
    bg: '#0F172A',
    accent: '#38BDF8',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['krom bank', 'krom'],
  },
  {
    key: 'linebank',
    label: 'LINE Bank',
    shortLabel: 'LINE',
    group: 'digital_bank',
    monogram: 'LINE',
    bg: '#06C755',
    accent: '#047857',
    textColor: '#FFFFFF',
    style: 'monogram',
    keywords: ['line bank', 'hana bank'],
  },

  // === PayLater & Credit Networks (checked before e-wallets & merchants so SPayLater / GoPay Later match first) ===
  {
    key: 'spaylater',
    label: 'SPayLater / SPinjam',
    shortLabel: 'SPayLater',
    group: 'credit_paylater',
    monogram: 'SPL',
    bg: '#EA580C',
    accent: '#FDE047',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['spaylater', 'shopee paylater', 'spinjam', 'shopee pinjam'],
  },
  {
    key: 'gopaylater',
    label: 'GoPay Later / Pinjam',
    shortLabel: 'GoLater',
    group: 'credit_paylater',
    monogram: 'GPL',
    bg: '#0284C7',
    accent: '#38BDF8',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['gopay later', 'gopaylater', 'gopay pinjam', 'gojek paylater'],
  },
  {
    key: 'kredivo',
    label: 'Kredivo',
    shortLabel: 'Kredivo',
    group: 'credit_paylater',
    monogram: 'KRD',
    bg: '#009FE3',
    accent: '#F97316',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['kredivo'],
  },
  {
    key: 'akulaku',
    label: 'Akulaku',
    shortLabel: 'Akulaku',
    group: 'credit_paylater',
    monogram: 'AKU',
    bg: '#E60012',
    accent: '#FCA5A5',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['akulaku'],
  },
  {
    key: 'indodana',
    label: 'Indodana',
    shortLabel: 'Indodana',
    group: 'credit_paylater',
    monogram: 'IND',
    bg: '#16A34A',
    accent: '#86EFAC',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['indodana'],
  },
  {
    key: 'homecredit',
    label: 'Home Credit',
    shortLabel: 'HCI',
    group: 'credit_paylater',
    monogram: 'HCI',
    bg: '#DC2626',
    accent: '#FFFFFF',
    textColor: '#FFFFFF',
    style: 'monogram',
    keywords: ['home credit', 'homecredit'],
  },
  {
    key: 'visa',
    label: 'Kartu Visa',
    shortLabel: 'VISA',
    group: 'credit_paylater',
    monogram: 'VISA',
    bg: '#1A1F71',
    accent: '#F7B600',
    textColor: '#FFFFFF',
    style: 'visa_bar',
    keywords: ['visa'],
  },
  {
    key: 'mastercard',
    label: 'Kartu Mastercard',
    shortLabel: 'Mastercard',
    group: 'credit_paylater',
    monogram: 'MC',
    bg: '#1E293B',
    accent: '#EB001B',
    textColor: '#FFFFFF',
    style: 'dual_circle',
    keywords: ['mastercard', 'master card'],
  },
  {
    key: 'jcb',
    label: 'Kartu JCB',
    shortLabel: 'JCB',
    group: 'credit_paylater',
    monogram: 'JCB',
    bg: '#0F4C81',
    accent: '#16A34A',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['jcb'],
  },

  // === E-Wallets ===
  {
    key: 'gopay',
    label: 'GoPay',
    shortLabel: 'GoPay',
    group: 'ewallet',
    monogram: 'Go',
    bg: '#00AED6',
    accent: '#0081A7',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['gopay', 'go-pay', 'go pay'],
  },
  {
    key: 'ovo',
    label: 'OVO',
    shortLabel: 'OVO',
    group: 'ewallet',
    monogram: 'OVO',
    bg: '#4C3494',
    accent: '#7C3AED',
    textColor: '#FFFFFF',
    style: 'monogram',
    keywords: ['ovo'],
  },
  {
    key: 'dana',
    label: 'DANA',
    shortLabel: 'DANA',
    group: 'ewallet',
    monogram: 'DANA',
    bg: '#118EEA',
    accent: '#60A5FA',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['dana'],
  },
  {
    key: 'shopeepay',
    label: 'ShopeePay',
    shortLabel: 'ShopeePay',
    group: 'ewallet',
    monogram: 'SPay',
    bg: '#EE4D2D',
    accent: '#FDBA74',
    textColor: '#FFFFFF',
    style: 'bag',
    keywords: ['shopeepay', 'shopee pay', 'spay'],
  },
  {
    key: 'linkaja',
    label: 'LinkAja',
    shortLabel: 'LinkAja',
    group: 'ewallet',
    monogram: 'Link',
    bg: '#E1251B',
    accent: '#FCA5A5',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['linkaja', 'link aja'],
  },
  {
    key: 'isaku',
    label: 'i.saku',
    shortLabel: 'i.saku',
    group: 'ewallet',
    monogram: 'iS',
    bg: '#0072BC',
    accent: '#FACC15',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['isaku', 'i.saku', 'i-saku'],
  },
  {
    key: 'astrapay',
    label: 'AstraPay',
    shortLabel: 'AstraPay',
    group: 'ewallet',
    monogram: 'AP',
    bg: '#005BAC',
    accent: '#38BDF8',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['astrapay', 'astra pay'],
  },
  {
    key: 'flip',
    label: 'Flip',
    shortLabel: 'Flip',
    group: 'ewallet',
    monogram: 'Flip',
    bg: '#FD6542',
    accent: '#FED7AA',
    textColor: '#FFFFFF',
    style: 'monogram',
    keywords: ['flip'],
  },

  // === Kartu Uang Elektronik / E-Money Indonesia (checked before banks so "Mandiri e-Money", "BCA Flazz", "BRI BRIZZI", "BNI TapCash" match e-money first) ===
  {
    key: 'nobu_emoney',
    label: 'Nobu e-Money',
    shortLabel: 'Nobu',
    group: 'ewallet',
    monogram: 'NOBU',
    bg: '#1E3A8A',
    accent: '#F59E0B',
    textColor: '#FFFFFF',
    style: 'nfc_card',
    keywords: ['nobu e-money', 'nobu emoney', 'nobu card'],
  },
  {
    key: 'virgo',
    label: 'Virgo (Uang Elektronik)',
    shortLabel: 'Virgo',
    group: 'ewallet',
    monogram: 'VRG',
    bg: '#FACC15',
    accent: '#0F172A',
    textColor: '#0F172A',
    style: 'star',
    keywords: ['virgo e-money', 'virgo emoney', 'virgo'],
  },
  {
    key: 'emoney_mandiri',
    label: 'Mandiri e-Money',
    shortLabel: 'e-Money',
    group: 'ewallet',
    monogram: 'e-M',
    bg: '#003D79',
    accent: '#FDB913',
    textColor: '#FFFFFF',
    style: 'nfc_card',
    keywords: [
      'mandiri e-money',
      'e-money mandiri',
      'emoney mandiri',
      'mandiri emoney',
      'e-toll mandiri',
      'etoll mandiri',
      'indomaret card',
      'e-money',
      'emoney',
    ],
  },
  {
    key: 'flazz',
    label: 'BCA Flazz',
    shortLabel: 'Flazz',
    group: 'ewallet',
    monogram: 'FLZ',
    bg: '#0060AF',
    accent: '#38BDF8',
    textColor: '#FFFFFF',
    style: 'nfc_card',
    keywords: ['bca flazz', 'flazz bca', 'kartu flazz', 'flazz'],
  },
  {
    key: 'brizzi',
    label: 'BRI BRIZZI',
    shortLabel: 'BRIZZI',
    group: 'ewallet',
    monogram: 'BRZ',
    bg: '#00529C',
    accent: '#F36F21',
    textColor: '#FFFFFF',
    style: 'nfc_card',
    keywords: ['bri brizzi', 'brizzi bri', 'kartu brizzi', 'brizzi'],
  },
  {
    key: 'tapcash',
    label: 'BNI TapCash',
    shortLabel: 'TapCash',
    group: 'ewallet',
    monogram: 'TAP',
    bg: '#006885',
    accent: '#F15A22',
    textColor: '#FFFFFF',
    style: 'nfc_card',
    keywords: ['bni tapcash', 'tapcash bni', 'tapcash', 'tap cash'],
  },
  {
    key: 'jakcard',
    label: 'JakCard (Bank DKI)',
    shortLabel: 'JakCard',
    group: 'ewallet',
    monogram: 'JAK',
    bg: '#DC2626',
    accent: '#FBBF24',
    textColor: '#FFFFFF',
    style: 'nfc_card',
    keywords: ['jakcard bank dki', 'jakcard', 'jak card', 'kartu jaklingko'],
  },
  {
    key: 'kmt',
    label: 'KMT (KAI Commuter)',
    shortLabel: 'KMT',
    group: 'ewallet',
    monogram: 'KMT',
    bg: '#C8102E',
    accent: '#FB923C',
    textColor: '#FFFFFF',
    style: 'nfc_card',
    keywords: ['kartu multi trip', 'multi trip', 'kmt krl', 'kmt kai', 'kmt'],
  },
  {
    key: 'megacash',
    label: 'MegaCash (Bank Mega)',
    shortLabel: 'MegaCash',
    group: 'ewallet',
    monogram: 'MGC',
    bg: '#EA580C',
    accent: '#FDE047',
    textColor: '#FFFFFF',
    style: 'nfc_card',
    keywords: ['megacash', 'mega cash', 'kartu megacash'],
  },
  {
    key: 'etoll_generic',
    label: 'Kartu e-Toll / Uang Elektronik',
    shortLabel: 'e-Toll',
    group: 'ewallet',
    monogram: 'TOL',
    bg: '#0F766E',
    accent: '#5EEAD4',
    textColor: '#FFFFFF',
    style: 'nfc_card',
    keywords: ['kartu tol', 'uang elektronik', 'e-toll', 'etoll'],
  },

  // === Server-Based E-Money Indonesia Tambahan ===
  {
    key: 'sakuku',
    label: 'Sakuku (BCA)',
    shortLabel: 'Sakuku',
    group: 'ewallet',
    monogram: 'SKU',
    bg: '#0066B3',
    accent: '#38BDF8',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['sakuku bca', 'sakuku'],
  },
  {
    key: 'doku',
    label: 'DOKU Wallet',
    shortLabel: 'DOKU',
    group: 'ewallet',
    monogram: 'DOKU',
    bg: '#E11D48',
    accent: '#FDA4AF',
    textColor: '#FFFFFF',
    style: 'monogram',
    keywords: ['doku wallet', 'doku e-wallet', 'doku'],
  },
  {
    key: 'motionpay',
    label: 'MotionPay',
    shortLabel: 'MotionPay',
    group: 'ewallet',
    monogram: 'MP',
    bg: '#0F4C81',
    accent: '#F97316',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['motionpay', 'motion pay'],
  },
  {
    key: 'kaspro',
    label: 'KasPro',
    shortLabel: 'KasPro',
    group: 'ewallet',
    monogram: 'KP',
    bg: '#4F46E5',
    accent: '#818CF8',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['kaspro', 'kas pro'],
  },
  {
    key: 'jakonepay',
    label: 'JakOne Pay',
    shortLabel: 'JakOne',
    group: 'ewallet',
    monogram: 'J1',
    bg: '#EA580C',
    accent: '#FACC15',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['jakone pay', 'jakonepay', 'jakone'],
  },
  {
    key: 'truemoney',
    label: 'TrueMoney Indonesia',
    shortLabel: 'TrueMoney',
    group: 'ewallet',
    monogram: 'TM',
    bg: '#F97316',
    accent: '#EF4444',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['truemoney', 'true money'],
  },
  {
    key: 'speedcash',
    label: 'SpeedCash',
    shortLabel: 'SpeedCash',
    group: 'ewallet',
    monogram: 'SC',
    bg: '#0284C7',
    accent: '#34D399',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['speedcash', 'speed cash'],
  },
  {
    key: 'finpay',
    label: 'Finpay Money',
    shortLabel: 'Finpay',
    group: 'ewallet',
    monogram: 'FIN',
    bg: '#B91C1C',
    accent: '#F59E0B',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['finpay money', 'finpay'],
  },
  {
    key: 'octopay',
    label: 'OCTO Pay (CIMB)',
    shortLabel: 'OCTO Pay',
    group: 'ewallet',
    monogram: 'OCTO',
    bg: '#991B1B',
    accent: '#F87171',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['octo pay', 'octopay', 'rekening ponsel'],
  },
  {
    key: 'qris',
    label: 'QRIS (Pembayaran Digital)',
    shortLabel: 'QRIS',
    group: 'ewallet',
    monogram: 'QRIS',
    bg: '#1E293B',
    accent: '#EF4444',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['qris'],
  },

  // === Conventional & Sharia Banks ===
  {
    key: 'bca',
    label: 'Bank BCA',
    shortLabel: 'BCA',
    group: 'bank',
    monogram: 'BCA',
    bg: '#005BAA',
    accent: '#3B82F6',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['bank bca', 'bca syariah', 'bca'],
  },
  {
    key: 'mandiri',
    label: 'Bank Mandiri',
    shortLabel: 'Mandiri',
    group: 'bank',
    monogram: 'MDR',
    bg: '#003D79',
    accent: '#FDB913',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['bank mandiri', 'livin', 'mandiri'],
  },
  {
    key: 'bri',
    label: 'Bank BRI',
    shortLabel: 'BRI',
    group: 'bank',
    monogram: 'BRI',
    bg: '#00529C',
    accent: '#F36F21',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['bank bri', 'brimo', 'bri'],
  },
  {
    key: 'bni',
    label: 'Bank BNI',
    shortLabel: 'BNI',
    group: 'bank',
    monogram: 'BNI',
    bg: '#006885',
    accent: '#F15A22',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['bank bni', 'wondr', 'bni'],
  },
  {
    key: 'bsi',
    label: 'Bank Syariah Indonesia (BSI)',
    shortLabel: 'BSI',
    group: 'bank',
    monogram: 'BSI',
    bg: '#00A39D',
    accent: '#F8AD3C',
    textColor: '#FFFFFF',
    style: 'star',
    keywords: ['bank syariah indonesia', 'byond', 'bsi'],
  },
  {
    key: 'cimb',
    label: 'CIMB Niaga',
    shortLabel: 'CIMB',
    group: 'bank',
    monogram: 'CIMB',
    bg: '#790008',
    accent: '#DC2626',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['cimb niaga', 'octo', 'cimb'],
  },
  {
    key: 'permata',
    label: 'PermataBank',
    shortLabel: 'Permata',
    group: 'bank',
    monogram: 'PMT',
    bg: '#009E49',
    accent: '#86EFAC',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['permata bank', 'permatabank', 'permata'],
  },
  {
    key: 'danamon',
    label: 'Bank Danamon',
    shortLabel: 'Danamon',
    group: 'bank',
    monogram: 'BDN',
    bg: '#F7941D',
    accent: '#92400E',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['bank danamon', 'danamon'],
  },
  {
    key: 'ocbc',
    label: 'OCBC NISP',
    shortLabel: 'OCBC',
    group: 'bank',
    monogram: 'OCBC',
    bg: '#ED1C24',
    accent: '#991B1B',
    textColor: '#FFFFFF',
    style: 'monogram',
    keywords: ['ocbc nisp', 'ocbc'],
  },
  {
    key: 'btn',
    label: 'Bank BTN',
    shortLabel: 'BTN',
    group: 'bank',
    monogram: 'BTN',
    bg: '#00529B',
    accent: '#FACC15',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['bank btn', 'btn'],
  },
  {
    key: 'mega',
    label: 'Bank Mega',
    shortLabel: 'Mega',
    group: 'bank',
    monogram: 'MEGA',
    bg: '#F7941E',
    accent: '#1E3A8A',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['bank mega', 'mega syariah', 'mega'],
  },
  {
    key: 'maybank',
    label: 'Maybank',
    shortLabel: 'Maybank',
    group: 'bank',
    monogram: 'MAY',
    bg: '#FFC800',
    accent: '#111827',
    textColor: '#111827',
    style: 'ribbon',
    keywords: ['maybank'],
  },
  {
    key: 'panin',
    label: 'PaninBank',
    shortLabel: 'Panin',
    group: 'bank',
    monogram: 'PAN',
    bg: '#0055A5',
    accent: '#EF4444',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['panin bank', 'paninbank', 'panin'],
  },
  {
    key: 'hsbc',
    label: 'HSBC',
    shortLabel: 'HSBC',
    group: 'bank',
    monogram: 'HSBC',
    bg: '#DB0011',
    accent: '#FFFFFF',
    textColor: '#FFFFFF',
    style: 'monogram',
    keywords: ['hsbc'],
  },
  {
    key: 'citi',
    label: 'Citibank / UOB',
    shortLabel: 'UOB',
    group: 'bank',
    monogram: 'UOB',
    bg: '#003B70',
    accent: '#EF4444',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['citibank', 'citi', 'uob', 'tmrw'],
  },
  {
    key: 'bjb',
    label: 'Bank BJB / BPD',
    shortLabel: 'BPD',
    group: 'bank',
    monogram: 'BJB',
    bg: '#0284C7',
    accent: '#FACC15',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['bank bjb', 'bjb', 'bank dki', 'bank jatim', 'bank jateng', 'bpd'],
  },
  {
    key: 'muamalat',
    label: 'Bank Muamalat',
    shortLabel: 'Muamalat',
    group: 'bank',
    monogram: 'BMI',
    bg: '#581C87',
    accent: '#C084FC',
    textColor: '#FFFFFF',
    style: 'star',
    keywords: ['muamalat'],
  },

  // === Popular Indonesian Utilities, Telecom, Merchants, Mobility & Subscriptions ===
  {
    key: 'pln',
    label: 'PLN (Listrik)',
    shortLabel: 'PLN',
    group: 'merchant_utility',
    monogram: 'PLN',
    bg: '#00A2B9',
    accent: '#FDE047',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['pln', 'listrik pln', 'token listrik', 'tagihan listrik'],
  },
  {
    key: 'pdam',
    label: 'PDAM (Air Bersih)',
    shortLabel: 'PDAM',
    group: 'merchant_utility',
    monogram: 'PDAM',
    bg: '#0284C7',
    accent: '#7DD3FC',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['pdam', 'pam jaya', 'air pdam'],
  },
  {
    key: 'bpjs',
    label: 'BPJS Kesehatan / TK',
    shortLabel: 'BPJS',
    group: 'merchant_utility',
    monogram: 'BPJS',
    bg: '#00A651',
    accent: '#0066B3',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['bpjs', 'bpjs kesehatan', 'bpjs ketenagakerjaan', 'jkn'],
  },
  {
    key: 'indihome',
    label: 'IndiHome',
    shortLabel: 'IndiHome',
    group: 'merchant_utility',
    monogram: 'Indi',
    bg: '#E11D48',
    accent: '#FDA4AF',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['indihome', 'indi home'],
  },
  {
    key: 'telkomsel',
    label: 'Telkomsel / Halo / by.U',
    shortLabel: 'Telkomsel',
    group: 'merchant_utility',
    monogram: 'TSEL',
    bg: '#EE2E24',
    accent: '#F59E0B',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['telkomsel', 'kartu halo', 'simpati', 'by.u', 'byu'],
  },
  {
    key: 'xl',
    label: 'XL Axiata / Axis',
    shortLabel: 'XL',
    group: 'merchant_utility',
    monogram: 'XL',
    bg: '#002DBB',
    accent: '#00B5E2',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['xl', 'xl axiata', 'xl prioritas', 'xl satu', 'axis'],
  },
  {
    key: 'indosat',
    label: 'Indosat IM3 / Tri',
    shortLabel: 'IM3',
    group: 'merchant_utility',
    monogram: 'IM3',
    bg: '#FFD100',
    accent: '#E11D48',
    textColor: '#111827',
    style: 'ribbon',
    keywords: ['indosat', 'im3', 'ooredoo', 'kartu tri', 'tri 3'],
  },
  {
    key: 'biznet',
    label: 'Biznet / First Media / MyRepublic',
    shortLabel: 'Biznet',
    group: 'merchant_utility',
    monogram: 'BIZ',
    bg: '#2563EB',
    accent: '#38BDF8',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['biznet', 'first media', 'firstmedia', 'myrepublic', 'my republic', 'cbn fiber'],
  },
  {
    key: 'pertamina',
    label: 'Pertamina / MyPertamina',
    shortLabel: 'Pertamina',
    group: 'merchant_utility',
    monogram: 'PTM',
    bg: '#E30613',
    accent: '#006BB6',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['pertamina', 'mypertamina', 'pertalite', 'pertamax', 'dexlite', 'spbu'],
  },
  {
    key: 'shell',
    label: 'Shell / BP BBM',
    shortLabel: 'Shell',
    group: 'merchant_utility',
    monogram: 'SHL',
    bg: '#FBCE07',
    accent: '#DD1D21',
    textColor: '#111827',
    style: 'corner',
    keywords: ['shell', 'bp akr', 'spbu vivo'],
  },
  {
    key: 'shopee',
    label: 'Shopee / ShopeeFood',
    shortLabel: 'Shopee',
    group: 'merchant_utility',
    monogram: 'SHP',
    bg: '#EE4D2D',
    accent: '#FDBA74',
    textColor: '#FFFFFF',
    style: 'bag',
    keywords: ['shopee', 'shopeefood', 'shopee food'],
  },
  {
    key: 'tokopedia',
    label: 'Tokopedia',
    shortLabel: 'Tokped',
    group: 'merchant_utility',
    monogram: 'TOKP',
    bg: '#03AC0E',
    accent: '#86EFAC',
    textColor: '#FFFFFF',
    style: 'bag',
    keywords: ['tokopedia', 'tokped'],
  },
  {
    key: 'lazada',
    label: 'Lazada',
    shortLabel: 'Lazada',
    group: 'merchant_utility',
    monogram: 'LAZ',
    bg: '#0F146D',
    accent: '#F57224',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['lazada'],
  },
  {
    key: 'blibli',
    label: 'Blibli',
    shortLabel: 'Blibli',
    group: 'merchant_utility',
    monogram: 'BLI',
    bg: '#0095DA',
    accent: '#7DD3FC',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['blibli'],
  },
  {
    key: 'tiktokshop',
    label: 'TikTok Shop',
    shortLabel: 'TikTok',
    group: 'merchant_utility',
    monogram: 'TT',
    bg: '#111827',
    accent: '#FE2C55',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['tiktok', 'tiktok shop', 'tiktokshop'],
  },
  {
    key: 'indomaret',
    label: 'Indomaret',
    shortLabel: 'Indomaret',
    group: 'merchant_utility',
    monogram: 'IDM',
    bg: '#005EB8',
    accent: '#FDB913',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['indomaret', 'klikindomaret'],
  },
  {
    key: 'alfamart',
    label: 'Alfamart / Alfamidi',
    shortLabel: 'Alfamart',
    group: 'merchant_utility',
    monogram: 'ALFA',
    bg: '#E11D48',
    accent: '#FACC15',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['alfamart', 'alfamidi', 'alfagift'],
  },
  {
    key: 'grab',
    label: 'Grab / GrabFood',
    shortLabel: 'Grab',
    group: 'merchant_utility',
    monogram: 'Grab',
    bg: '#00B14F',
    accent: '#86EFAC',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['grab', 'grabfood', 'grabcar', 'grabbike', 'grabmart', 'grabexpress'],
  },
  {
    key: 'gojek',
    label: 'Gojek / GoFood',
    shortLabel: 'Gojek',
    group: 'merchant_utility',
    monogram: 'Gojk',
    bg: '#00AA13',
    accent: '#4ADE80',
    textColor: '#FFFFFF',
    style: 'star',
    keywords: ['gojek', 'gofood', 'goride', 'gocar', 'gosend', 'gomart', 'goto'],
  },
  {
    key: 'kai',
    label: 'KAI / Commuter / Whoosh',
    shortLabel: 'KAI',
    group: 'transport',
    monogram: 'KAI',
    bg: '#F36F21',
    accent: '#1E3A8A',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['kai', 'kai commuter', 'kai access', 'whoosh', 'kcic'],
  },
  {
    key: 'mrt_jakarta',
    label: 'MRT Jakarta',
    shortLabel: 'MRT JKT',
    group: 'transport',
    monogram: 'MRT',
    bg: '#0D9488',
    accent: '#2563EB',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['mrt jakarta', 'ratangga'],
  },
  {
    key: 'lrt_id',
    label: 'LRT Jabodebek / Jakarta',
    shortLabel: 'LRT ID',
    group: 'transport',
    monogram: 'LRT',
    bg: '#E11D48',
    accent: '#FB923C',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['lrt jabodebek', 'lrt jakarta', 'lrt palembang'],
  },
  {
    key: 'transjakarta',
    label: 'TransJakarta / JakLingko',
    shortLabel: 'TransJkt',
    group: 'transport',
    monogram: 'TJ',
    bg: '#0056A3',
    accent: '#38BDF8',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['transjakarta', 'jaklingko'],
  },
  {
    key: 'pelni',
    label: 'PELNI / ASDP Ferry',
    shortLabel: 'PELNI',
    group: 'transport',
    monogram: 'PLNI',
    bg: '#0369A1',
    accent: '#FACC15',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['pelni', 'asdp', 'ferizy'],
  },
  {
    key: 'garuda',
    label: 'Garuda / Citilink / Domestik',
    shortLabel: 'Garuda',
    group: 'transport',
    monogram: 'GA',
    bg: '#0065B3',
    accent: '#00A99D',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['garuda indonesia', 'citilink', 'lion air', 'airasia', 'batik air', 'pelita air'],
  },
  {
    key: 'singapore_airlines',
    label: 'Singapore Airlines / Scoot',
    shortLabel: 'SIA',
    group: 'transport',
    monogram: 'SQ',
    bg: '#00266B',
    accent: '#F5A623',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['singapore airlines', 'sia', 'scoot'],
  },
  {
    key: 'emirates',
    label: 'Emirates / Qatar / Etihad',
    shortLabel: 'Emirates',
    group: 'transport',
    monogram: 'EK',
    bg: '#D71921',
    accent: '#FACC15',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['emirates', 'qatar airways', 'etihad', 'turkish airlines'],
  },
  {
    key: 'ana_jal',
    label: 'ANA / JAL / Maskapai Asia',
    shortLabel: 'ANA/JAL',
    group: 'transport',
    monogram: 'ANA',
    bg: '#13448F',
    accent: '#38BDF8',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['all nippon', 'ana airlines', 'japan airlines', 'jal', 'cathay pacific', 'korean air', 'eva air', 'malaysia airlines'],
  },
  {
    key: 'global_airline',
    label: 'Maskapai Internasional',
    shortLabel: 'Intl Air',
    group: 'transport',
    monogram: 'INTL',
    bg: '#1D4ED8',
    accent: '#38BDF8',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['maskapai internasional', 'maskapai global', 'international airline', 'lufthansa', 'klm', 'british airways', 'qantas', 'delta airlines', 'united airlines'],
  },
  {
    key: 'bluebird',
    label: 'Bluebird Taksi',
    shortLabel: 'Bluebird',
    group: 'transport',
    monogram: 'BB',
    bg: '#0072CE',
    accent: '#7DD3FC',
    textColor: '#FFFFFF',
    style: 'star',
    keywords: ['bluebird', 'blue bird', 'silverbird'],
  },
  {
    key: 'traveloka',
    label: 'Traveloka / Tiket.com',
    shortLabel: 'Traveloka',
    group: 'merchant_utility',
    monogram: 'TRV',
    bg: '#0194F3',
    accent: '#7DD3FC',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['traveloka', 'tiket.com', 'tiketcom'],
  },
  {
    key: 'netflix',
    label: 'Netflix',
    shortLabel: 'Netflix',
    group: 'merchant_utility',
    monogram: 'N',
    bg: '#141414',
    accent: '#E50914',
    textColor: '#FFFFFF',
    style: 'corner',
    keywords: ['netflix'],
  },
  {
    key: 'spotify',
    label: 'Spotify',
    shortLabel: 'Spotify',
    group: 'merchant_utility',
    monogram: 'SPT',
    bg: '#1DB954',
    accent: '#191414',
    textColor: '#FFFFFF',
    style: 'wave',
    keywords: ['spotify'],
  },
  {
    key: 'youtube',
    label: 'YouTube Premium',
    shortLabel: 'YouTube',
    group: 'merchant_utility',
    monogram: 'YT',
    bg: '#FF0000',
    accent: '#1F2937',
    textColor: '#FFFFFF',
    style: 'monogram',
    keywords: ['youtube', 'youtube premium', 'yt music'],
  },
  {
    key: 'disney',
    label: 'Disney+ / Vidio / Prime',
    shortLabel: 'Disney+',
    group: 'merchant_utility',
    monogram: 'D+',
    bg: '#113CCF',
    accent: '#38BDF8',
    textColor: '#FFFFFF',
    style: 'star',
    keywords: ['disney', 'disney+', 'vidio', 'prime video', 'viu', 'wetv'],
  },
  {
    key: 'apple',
    label: 'Apple / iCloud / App Store',
    shortLabel: 'Apple',
    group: 'merchant_utility',
    monogram: 'iOS',
    bg: '#1F2937',
    accent: '#94A3B8',
    textColor: '#FFFFFF',
    style: 'monogram',
    keywords: ['apple', 'icloud', 'app store', 'apple one', 'apple music'],
  },
  {
    key: 'google',
    label: 'Google One / Play Store',
    shortLabel: 'Google',
    group: 'merchant_utility',
    monogram: 'G',
    bg: '#2563EB',
    accent: '#EA4335',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['google', 'google one', 'google play', 'google workspace', 'play store'],
  },
  {
    key: 'djp',
    label: 'Pajak DJP / Samsat',
    shortLabel: 'DJP',
    group: 'merchant_utility',
    monogram: 'DJP',
    bg: '#1E3A8A',
    accent: '#F59E0B',
    textColor: '#FFFFFF',
    style: 'ribbon',
    keywords: ['djp', 'samsat', 'pajak kendaraan', 'stnk'],
  },

  // === Cash & General Fallbacks ===
  {
    key: 'petty_cash',
    label: 'Kas Kecil (Petty Cash)',
    shortLabel: 'Kas Kecil',
    group: 'cash_general',
    monogram: 'KK',
    bg: '#0D9488',
    accent: '#5EEAD4',
    textColor: '#FFFFFF',
    style: 'cash',
    keywords: ['kas kecil', 'petty cash', 'imprest'],
  },
  {
    key: 'cash',
    label: 'Kas Tunai / Dompet',
    shortLabel: 'Tunai',
    group: 'cash_general',
    monogram: 'Rp',
    bg: '#059669',
    accent: '#6EE7B7',
    textColor: '#FFFFFF',
    style: 'cash',
    keywords: ['kas tunai', 'tunai', 'cash', 'dompet fisik', 'dompet tunai', 'uang tunai'],
  },
  {
    key: 'bank_generic',
    label: 'Rekening Bank Umum',
    shortLabel: 'Bank',
    group: 'cash_general',
    monogram: 'BANK',
    bg: '#2563EB',
    accent: '#93C5FD',
    textColor: '#FFFFFF',
    style: 'generic_bank',
    keywords: [],
  },
  {
    key: 'ewallet_generic',
    label: 'E-Wallet Umum',
    shortLabel: 'Wallet',
    group: 'cash_general',
    monogram: 'EW',
    bg: '#7C3AED',
    accent: '#C4B5FD',
    textColor: '#FFFFFF',
    style: 'generic_ewallet',
    keywords: [],
  },
  {
    key: 'credit_card_generic',
    label: 'Kartu Kredit Umum',
    shortLabel: 'CC',
    group: 'cash_general',
    monogram: 'CC',
    bg: '#E11D48',
    accent: '#FDA4AF',
    textColor: '#FFFFFF',
    style: 'generic_card',
    keywords: [],
  },
  {
    key: 'paylater_generic',
    label: 'PayLater Umum',
    shortLabel: 'PayLater',
    group: 'cash_general',
    monogram: 'PL',
    bg: '#EA580C',
    accent: '#FDBA74',
    textColor: '#FFFFFF',
    style: 'generic_paylater',
    keywords: [],
  },
  {
    key: 'loan_generic',
    label: 'Pinjaman / KTA / KPR',
    shortLabel: 'Pinjaman',
    group: 'cash_general',
    monogram: 'LN',
    bg: '#B45309',
    accent: '#FCD34D',
    textColor: '#FFFFFF',
    style: 'generic_loan',
    keywords: ['kta', 'kpr', 'pinjaman', 'leasing', 'multifinance'],
  },
];

const ACCOUNT_BRAND_BY_KEY = new Map<string, AccountBrandSpec>(
  ACCOUNT_BRAND_CATALOG.map((b) => [b.key, b])
);

export const toBrandIconKey = (brandKey: string): string =>
  brandKey.startsWith(BRAND_ICON_PREFIX) ? brandKey : `${BRAND_ICON_PREFIX}${brandKey}`;

export const toSemanticIconKey = (semanticKey: string): string =>
  semanticKey.startsWith(SEMANTIC_ICON_PREFIX)
    ? semanticKey
    : `${SEMANTIC_ICON_PREFIX}${semanticKey}`;

export const getAccountBrandByKey = (key?: string): AccountBrandSpec | undefined => {
  if (!key) return undefined;
  const trimmed = key.trim();
  const normalized = trimmed.startsWith(BRAND_ICON_PREFIX)
    ? trimmed.slice(BRAND_ICON_PREFIX.length)
    : trimmed;
  return ACCOUNT_BRAND_BY_KEY.get(normalized);
};

const matchesWordOrPhrase = (haystack: string, keyword: string): boolean => {
  if (!keyword) return false;
  if (keyword.includes(' ') || keyword.length >= 4) {
    return haystack.includes(keyword);
  }
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(haystack);
};

/**
 * Strict word-boundary matcher for brand names so short/ambiguous tokens never collide
 * (e.g. "cash" won't match "cashback", "shopee" won't match "shopeepay", "kai" won't match "pakai").
 */
const matchesBrandKeyword = (haystack: string, keyword: string): boolean => {
  if (!keyword) return false;
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(haystack);
};

const DANA_NON_EWALLET_PHRASES = [
  'dana darurat',
  'dana pensiun',
  'dana pendidikan',
  'dana cadangan',
  'dana nikah',
  'dana sosial',
  'dana tunai',
  'dana talangan',
  'dana liburan',
  'dana haji',
  'dana umroh',
  'dana operasional',
  'dana usaha',
  'dana investasi',
  'reksa dana',
  'reksadana',
  'sumber dana',
  'alokasi dana',
  'tarik dana',
  'pindah dana',
];

const isGuardedFalsePositive = (brandKey: string, haystack: string): boolean => {
  if (brandKey === 'dana') {
    return DANA_NON_EWALLET_PHRASES.some((phrase) => haystack.includes(phrase));
  }
  return false;
};

/**
 * Detects a popular Indonesian brand (bank, digital bank, e-wallet, credit card/paylater,
 * or popular merchant/utility) from a free-text account, category, or COA name.
 */
export const detectIndonesianBrandByName = (
  name?: string,
  options?: { includeCashAndLoan?: boolean }
): AccountBrandSpec | undefined => {
  const haystack = (name || '').toLowerCase().trim();
  if (!haystack) return undefined;

  for (const brand of ACCOUNT_BRAND_CATALOG) {
    if (brand.keywords.length === 0) continue;
    if (!options?.includeCashAndLoan && brand.group === 'cash_general') continue;
    if (isGuardedFalsePositive(brand.key, haystack)) continue;

    for (const kw of brand.keywords) {
      if (matchesBrandKeyword(haystack, kw)) {
        return brand;
      }
    }
  }
  return undefined;
};

export const resolveAccountBrandFallbackByType = (type?: string): AccountBrandSpec => {
  const normalized = (type || '').toLowerCase();
  if (normalized === 'cash') return ACCOUNT_BRAND_BY_KEY.get('cash')!;
  if (normalized === 'e-wallet' || normalized === 'ewallet') {
    return ACCOUNT_BRAND_BY_KEY.get('ewallet_generic')!;
  }
  if (normalized === 'credit-card' || normalized === 'credit_card') {
    return ACCOUNT_BRAND_BY_KEY.get('credit_card_generic')!;
  }
  if (normalized === 'paylater') return ACCOUNT_BRAND_BY_KEY.get('paylater_generic')!;
  if (normalized === 'loan') return ACCOUNT_BRAND_BY_KEY.get('loan_generic')!;
  return ACCOUNT_BRAND_BY_KEY.get('bank_generic')!;
};

export const resolveAccountBrand = (input: {
  name?: string;
  type?: string;
  iconKey?: string;
}): AccountBrandSpec => {
  const manual = getAccountBrandByKey(input.iconKey);
  if (manual) return manual;

  const detected = detectIndonesianBrandByName(input.name, { includeCashAndLoan: true });
  if (detected) return detected;

  return resolveAccountBrandFallbackByType(input.type);
};

// ============================================================================
// SEMANTIC ICONS FOR CATEGORIES & CHART OF ACCOUNTS (COA)
// ============================================================================

export type SemanticIconGroup =
  | 'finance'
  | 'food_shopping'
  | 'home_utilities'
  | 'transport_travel'
  | 'health_lifestyle'
  | 'education_social';

export type SemanticTone =
  | 'emerald'
  | 'teal'
  | 'blue'
  | 'indigo'
  | 'violet'
  | 'amber'
  | 'orange'
  | 'rose'
  | 'pink'
  | 'cyan'
  | 'slate';

export type SemanticLucideName =
  | 'Banknote'
  | 'Coins'
  | 'Landmark'
  | 'Smartphone'
  | 'Wallet'
  | 'PiggyBank'
  | 'ShieldCheck'
  | 'TrendingUp'
  | 'TrendingDown'
  | 'Gem'
  | 'LineChart'
  | 'BarChart3'
  | 'ArrowLeftRight'
  | 'CreditCard'
  | 'Receipt'
  | 'FileSpreadsheet'
  | 'Percent'
  | 'Scale'
  | 'Briefcase'
  | 'Building2'
  | 'Award'
  | 'Gift'
  | 'Utensils'
  | 'Coffee'
  | 'ShoppingCart'
  | 'ShoppingBag'
  | 'Shirt'
  | 'Laptop'
  | 'Package'
  | 'Home'
  | 'Zap'
  | 'Droplets'
  | 'Wifi'
  | 'Phone'
  | 'Wrench'
  | 'KeyRound'
  | 'Car'
  | 'CarTaxiFront'
  | 'Bike'
  | 'Fuel'
  | 'Bus'
  | 'TrainFront'
  | 'TramFront'
  | 'MrtTrain'
  | 'Ship'
  | 'Plane'
  | 'PlaneTakeoff'
  | 'GlobePlane'
  | 'MapPin'
  | 'HeartPulse'
  | 'Pill'
  | 'Stethoscope'
  | 'Shield'
  | 'Dumbbell'
  | 'Film'
  | 'Music'
  | 'Gamepad2'
  | 'Tv'
  | 'Sparkles'
  | 'GraduationCap'
  | 'BookOpen'
  | 'Users'
  | 'Baby'
  | 'PawPrint'
  | 'HandHeart'
  | 'HeartHandshake'
  | 'Store'
  | 'Tag'
  | 'Layers'
  | 'Clock'
  | 'AlertCircle';

export interface SemanticIconSpec {
  key: string;
  label: string;
  group: SemanticIconGroup;
  lucideName: SemanticLucideName;
  tone: SemanticTone;
  keywords: string[];
}

export const SEMANTIC_ICON_GROUPS: { id: SemanticIconGroup; label: string }[] = [
  { id: 'finance', label: 'Keuangan & Akuntansi' },
  { id: 'food_shopping', label: 'Makanan & Belanja' },
  { id: 'home_utilities', label: 'Rumah & Utilitas' },
  { id: 'transport_travel', label: 'Transportasi & Travel' },
  { id: 'health_lifestyle', label: 'Kesehatan & Gaya Hidup' },
  { id: 'education_social', label: 'Pendidikan & Sosial' },
];

export const SEMANTIC_ICON_CATALOG: SemanticIconSpec[] = [
  // Finance & Accounting
  { key: 'cash_hand', label: 'Kas Tunai', group: 'finance', lucideName: 'Banknote', tone: 'emerald', keywords: ['kas tunai', 'uang tunai', 'cash'] },
  { key: 'petty_cash', label: 'Kas Kecil', group: 'finance', lucideName: 'Coins', tone: 'teal', keywords: ['kas kecil', 'petty cash', 'receh'] },
  { key: 'bank_account', label: 'Bank & Tabungan', group: 'finance', lucideName: 'Landmark', tone: 'blue', keywords: ['bank', 'rekening', 'tabungan', 'deposito', 'biaya bank', 'admin bank'] },
  { key: 'ewallet', label: 'E-Wallet / E-Money', group: 'finance', lucideName: 'Smartphone', tone: 'violet', keywords: ['e-wallet', 'ewallet', 'e-money', 'emoney', 'uang elektronik', 'dompet digital'] },
  { key: 'emergency_fund', label: 'Dana Darurat', group: 'finance', lucideName: 'ShieldCheck', tone: 'emerald', keywords: ['dana darurat', 'darurat', 'cadangan'] },
  { key: 'piggy_saving', label: 'Tabungan Tujuan', group: 'finance', lucideName: 'PiggyBank', tone: 'teal', keywords: ['tabungan', 'menabung', 'saving', 'berjangka', 'nikah', 'haji'] },
  { key: 'transfer', label: 'Transfer & Kliring', group: 'finance', lucideName: 'ArrowLeftRight', tone: 'cyan', keywords: ['transfer', 'kliring', 'pindah buku', 'mutasi'] },
  { key: 'invest_growth', label: 'Investasi & Saham', group: 'finance', lucideName: 'TrendingUp', tone: 'emerald', keywords: ['investasi', 'saham', 'reksadana', 'reksa dana', 'portofolio', 'dividen', 'keuntungan', 'apresiasi'] },
  { key: 'invest_loss', label: 'Depresiasi & Rugi', group: 'finance', lucideName: 'TrendingDown', tone: 'rose', keywords: ['depresiasi', 'penurunan nilai', 'penyusutan', 'kerugian', 'rugi', 'impairment'] },
  { key: 'gold_gem', label: 'Emas & Logam Mulia', group: 'finance', lucideName: 'Gem', tone: 'amber', keywords: ['emas', 'logam mulia', 'antam', 'perhiasan'] },
  { key: 'market_chart', label: 'Nilai Wajar / Pasar', group: 'finance', lucideName: 'LineChart', tone: 'indigo', keywords: ['nilai wajar', 'mark-to-market', 'kripto', 'crypto', 'obligasi', 'sbn'] },
  { key: 'credit_card', label: 'Kartu Kredit', group: 'finance', lucideName: 'CreditCard', tone: 'rose', keywords: ['kartu kredit', 'credit card'] },
  { key: 'paylater', label: 'PayLater & Cicilan', group: 'finance', lucideName: 'Clock', tone: 'orange', keywords: ['paylater', 'cicilan', 'angsuran', 'tenor'] },
  { key: 'debt_loan', label: 'Pinjaman / Utang / KTA', group: 'finance', lucideName: 'Receipt', tone: 'rose', keywords: ['utang', 'hutang', 'pinjaman', 'kta', 'kewajiban', 'tagihan', 'piutang'] },
  { key: 'interest_pct', label: 'Bunga & Provisi', group: 'finance', lucideName: 'Percent', tone: 'amber', keywords: ['bunga', 'provisi', 'denda', 'margin', 'akrual'] },
  { key: 'tax_doc', label: 'Pajak & Legal', group: 'finance', lucideName: 'FileSpreadsheet', tone: 'slate', keywords: ['pajak', 'pph', 'bphtb', 'pbb', 'tds', 'notaris', 'legal', 'ajb'] },
  { key: 'equity_scale', label: 'Ekuitas & Modal', group: 'finance', lucideName: 'Scale', tone: 'indigo', keywords: ['ekuitas', 'modal', 'laba ditahan', 'saldo awal', 'oci', 'prive'] },
  { key: 'salary', label: 'Gaji & Tunjangan', group: 'finance', lucideName: 'Briefcase', tone: 'emerald', keywords: ['gaji', 'salary', 'tunjangan', 'upah', 'payroll'] },
  { key: 'bonus', label: 'Bonus & THR', group: 'finance', lucideName: 'Award', tone: 'amber', keywords: ['bonus', 'thr', 'insentif', 'komisi', 'reward'] },
  { key: 'business', label: 'Usaha & Freelance', group: 'finance', lucideName: 'Store', tone: 'blue', keywords: ['freelance', 'usaha', 'bisnis', 'proyek', 'penjualan', 'omzet', 'klien'] },
  { key: 'wallet_general', label: 'Dompet & Saldo', group: 'finance', lucideName: 'Wallet', tone: 'blue', keywords: ['dompet', 'uang muka', 'titipan'] },

  // Food & Shopping
  { key: 'food', label: 'Makanan & Restoran', group: 'food_shopping', lucideName: 'Utensils', tone: 'orange', keywords: ['makan', 'makanan', 'minuman', 'konsumsi', 'kuliner', 'resto', 'warung', 'sarapan', 'makan siang', 'makan malam'] },
  { key: 'coffee', label: 'Kopi & Kafe', group: 'food_shopping', lucideName: 'Coffee', tone: 'amber', keywords: ['kopi', 'coffee', 'kafe', 'cafe', 'nongkrong', 'snack', 'jajan', 'boba'] },
  { key: 'groceries', label: 'Belanja Harian / Groceries', group: 'food_shopping', lucideName: 'ShoppingCart', tone: 'emerald', keywords: ['groceries', 'supermarket', 'pasar', 'sembako', 'belanja harian', 'minimarket', 'kebutuhan pokok'] },
  { key: 'shopping', label: 'Belanja & Retail', group: 'food_shopping', lucideName: 'ShoppingBag', tone: 'pink', keywords: ['belanja', 'shopping', 'mall', 'tokopedia', 'shopee', 'lazada', 'marketplace'] },
  { key: 'fashion', label: 'Pakaian & Fashion', group: 'food_shopping', lucideName: 'Shirt', tone: 'violet', keywords: ['baju', 'pakaian', 'fashion', 'sepatu', 'sandal', 'tas', 'laundry'] },
  { key: 'electronics', label: 'Gadget & Elektronik', group: 'food_shopping', lucideName: 'Laptop', tone: 'indigo', keywords: ['elektronik', 'gadget', 'laptop', 'komputer', 'hp', 'handphone', 'peralatan'] },
  { key: 'package', label: 'Pengiriman & Paket', group: 'food_shopping', lucideName: 'Package', tone: 'amber', keywords: ['ongkir', 'paket', 'kurir', 'ekspedisi', 'kirim'] },

  // Home & Utilities
  { key: 'home_property', label: 'Rumah, Properti & KPR', group: 'home_utilities', lucideName: 'Home', tone: 'blue', keywords: ['rumah', 'properti', 'kpr', 'tempat tinggal', 'kos', 'kost', 'kontrakan', 'apartemen', 'rumah tangga'] },
  { key: 'electricity', label: 'Listrik & Utilitas', group: 'home_utilities', lucideName: 'Zap', tone: 'amber', keywords: ['listrik', 'pln', 'token', 'utilitas', 'energi'] },
  { key: 'water', label: 'Air & PDAM', group: 'home_utilities', lucideName: 'Droplets', tone: 'cyan', keywords: ['air', 'pdam', 'galon'] },
  { key: 'internet', label: 'Internet & Wi-Fi', group: 'home_utilities', lucideName: 'Wifi', tone: 'blue', keywords: ['internet', 'wifi', 'wi-fi', 'indihome', 'biznet', 'kuota', 'paket data'] },
  { key: 'phone_bill', label: 'Pulsa & Telekomunikasi', group: 'home_utilities', lucideName: 'Phone', tone: 'teal', keywords: ['pulsa', 'telepon', 'seluler', 'pascabayar'] },
  { key: 'maintenance', label: 'Perbaikan & Servis', group: 'home_utilities', lucideName: 'Wrench', tone: 'slate', keywords: ['servis', 'service', 'perbaikan', 'renovasi', 'perawatan rumah', 'bengkel', 'maintenance'] },
  { key: 'rent_key', label: 'Sewa & Aset Tetap', group: 'home_utilities', lucideName: 'KeyRound', tone: 'indigo', keywords: ['sewa', 'aset tetap', 'perolehan'] },
  { key: 'building', label: 'Kantor & Operasional', group: 'home_utilities', lucideName: 'Building2', tone: 'slate', keywords: ['kantor', 'operasional', 'gedung', 'ipl', 'iuran lingkungan'] },

  // Transport & Travel (dedicated icons per transportation mode)
  { key: 'international_flight', label: 'Penerbangan Internasional', group: 'transport_travel', lucideName: 'GlobePlane', tone: 'cyan', keywords: ['penerbangan internasional', 'pesawat internasional', 'tiket internasional', 'international flight', 'flight internasional', 'luar negeri', 'ke luar negeri', 'overseas', 'paspor', 'passport', 'visa', 'lintas negara', 'antar negara'] },
  { key: 'flight_departure', label: 'Keberangkatan & Bandara', group: 'transport_travel', lucideName: 'PlaneTakeoff', tone: 'blue', keywords: ['lepas landas', 'takeoff', 'keberangkatan pesawat', 'boarding', 'transit bandara', 'lounge bandara'] },
  { key: 'travel', label: 'Pesawat Terbang', group: 'transport_travel', lucideName: 'Plane', tone: 'indigo', keywords: ['pesawat', 'pesawat terbang', 'tiket pesawat', 'penerbangan', 'flight', 'bandara', 'airport', 'maskapai', 'liburan', 'travel', 'hotel', 'wisata', 'jalan-jalan', 'mudik', 'staycation'] },
  { key: 'ship', label: 'Kapal & Ferry', group: 'transport_travel', lucideName: 'Ship', tone: 'cyan', keywords: ['kapal', 'kapal laut', 'ferry', 'feri', 'pelayaran', 'pelabuhan', 'penyeberangan', 'kapal cepat', 'speedboat', 'speed boat'] },
  { key: 'train', label: 'Kereta Api / KRL', group: 'transport_travel', lucideName: 'TrainFront', tone: 'orange', keywords: ['kereta', 'kereta api', 'krl', 'commuter', 'commuter line', 'stasiun', 'ka bandara', 'railink', 'kereta cepat'] },
  { key: 'transit', label: 'Bus & Angkutan Umum', group: 'transport_travel', lucideName: 'Bus', tone: 'blue', keywords: ['bus', 'bis', 'busway', 'damri', 'angkot', 'mikrotrans', 'akap', 'shuttle', 'terminal', 'transportasi umum', 'tiket bus'] },
  { key: 'lrt', label: 'LRT (Light Rail)', group: 'transport_travel', lucideName: 'TramFront', tone: 'rose', keywords: ['lrt', 'light rail', 'trem', 'tram'] },
  { key: 'mrt', label: 'MRT (Subway)', group: 'transport_travel', lucideName: 'MrtTrain', tone: 'emerald', keywords: ['mrt', 'mass rapid transit', 'subway', 'kereta bawah tanah'] },
  { key: 'taxi', label: 'Taksi & Ojol', group: 'transport_travel', lucideName: 'CarTaxiFront', tone: 'amber', keywords: ['taksi', 'taxi', 'ojol', 'ojek', 'ojek online', 'maxim', 'indrive'] },
  { key: 'car', label: 'Mobil, Tol & Parkir', group: 'transport_travel', lucideName: 'Car', tone: 'blue', keywords: ['mobil', 'transportasi', 'transport', 'tol', 'e-toll', 'parkir', 'kendaraan'] },
  { key: 'bike', label: 'Motor & Sepeda', group: 'transport_travel', lucideName: 'Bike', tone: 'teal', keywords: ['motor', 'sepeda', 'sepeda motor'] },
  { key: 'fuel', label: 'Bensin & BBM', group: 'transport_travel', lucideName: 'Fuel', tone: 'orange', keywords: ['bensin', 'bbm', 'pertamina', 'pertalite', 'pertamax', 'shell', 'solar', 'spbu'] },
  { key: 'location', label: 'Perjalanan Dinas', group: 'transport_travel', lucideName: 'MapPin', tone: 'rose', keywords: ['dinas', 'perjalanan'] },

  // Health & Lifestyle
  { key: 'health', label: 'Kesehatan & Medis', group: 'health_lifestyle', lucideName: 'HeartPulse', tone: 'rose', keywords: ['kesehatan', 'medis', 'rumah sakit', 'klinik', 'bpjs'] },
  { key: 'doctor', label: 'Dokter & Periksa', group: 'health_lifestyle', lucideName: 'Stethoscope', tone: 'rose', keywords: ['dokter', 'gigi', 'lab', 'checkup'] },
  { key: 'medicine', label: 'Obat & Apotek', group: 'health_lifestyle', lucideName: 'Pill', tone: 'pink', keywords: ['obat', 'apotek', 'vitamin', 'suplemen'] },
  { key: 'insurance', label: 'Asuransi & Proteksi', group: 'health_lifestyle', lucideName: 'Shield', tone: 'blue', keywords: ['asuransi', 'premi', 'proteksi'] },
  { key: 'fitness', label: 'Olahraga & Gym', group: 'health_lifestyle', lucideName: 'Dumbbell', tone: 'emerald', keywords: ['olahraga', 'gym', 'fitness', 'futsal', 'badminton', 'lari'] },
  { key: 'entertainment', label: 'Hiburan & Bioskop', group: 'health_lifestyle', lucideName: 'Film', tone: 'violet', keywords: ['hiburan', 'bioskop', 'nonton', 'rekreasi', 'hobi', 'konser'] },
  { key: 'streaming', label: 'Langganan & Streaming', group: 'health_lifestyle', lucideName: 'Tv', tone: 'indigo', keywords: ['langganan', 'streaming', 'netflix', 'youtube', 'disney', 'subscription', 'digital'] },
  { key: 'music', label: 'Musik & Audio', group: 'health_lifestyle', lucideName: 'Music', tone: 'pink', keywords: ['musik', 'spotify', 'apple music'] },
  { key: 'gaming', label: 'Game & Top-Up', group: 'health_lifestyle', lucideName: 'Gamepad2', tone: 'violet', keywords: ['game', 'gaming', 'top up', 'voucher'] },
  { key: 'beauty', label: 'Perawatan & Kecantikan', group: 'health_lifestyle', lucideName: 'Sparkles', tone: 'pink', keywords: ['skincare', 'kecantikan', 'salon', 'barbershop', 'potong rambut', 'kosmetik', 'perawatan diri', 'gaya hidup'] },

  // Education & Social
  { key: 'education', label: 'Pendidikan & SPP', group: 'education_social', lucideName: 'GraduationCap', tone: 'blue', keywords: ['pendidikan', 'sekolah', 'kuliah', 'spp', 'uang sekolah', 'bimbel'] },
  { key: 'books', label: 'Buku & Kursus', group: 'education_social', lucideName: 'BookOpen', tone: 'indigo', keywords: ['buku', 'kursus', 'seminar', 'pelatihan', 'workshop', 'pengembangan diri'] },
  { key: 'family', label: 'Keluarga & Orang Tua', group: 'education_social', lucideName: 'Users', tone: 'teal', keywords: ['keluarga', 'orang tua', 'ortu', 'istri', 'suami', 'bulanan rumah'] },
  { key: 'kids', label: 'Anak & Bayi', group: 'education_social', lucideName: 'Baby', tone: 'pink', keywords: ['anak', 'bayi', 'susu', 'popok', 'mainan'] },
  { key: 'pets', label: 'Hewan Peliharaan', group: 'education_social', lucideName: 'PawPrint', tone: 'amber', keywords: ['hewan', 'kucing', 'anjing', 'pet', 'peliharaan'] },
  { key: 'charity', label: 'Zakat, Infak & Donasi', group: 'education_social', lucideName: 'HandHeart', tone: 'emerald', keywords: ['zakat', 'infak', 'infaq', 'sedekah', 'donasi', 'amal', 'sumbangan', 'sosial', 'qurban', 'wakaf'] },
  { key: 'social_help', label: 'Bantuan & Kondangan', group: 'education_social', lucideName: 'HeartHandshake', tone: 'teal', keywords: ['kondangan', 'bantuan', 'arisan', 'patungan'] },
  { key: 'gift', label: 'Hadiah & Refund', group: 'education_social', lucideName: 'Gift', tone: 'pink', keywords: ['hadiah', 'kado', 'gift', 'refund', 'cashback', 'lain-lain'] },
  { key: 'general_tag', label: 'Kategori Umum', group: 'education_social', lucideName: 'Tag', tone: 'slate', keywords: [] },
  { key: 'general_group', label: 'Kelompok / Induk', group: 'education_social', lucideName: 'Layers', tone: 'slate', keywords: [] },
  { key: 'other_expense', label: 'Pengeluaran Lainnya', group: 'education_social', lucideName: 'AlertCircle', tone: 'slate', keywords: ['lainnya', 'tak terduga', 'misc'] },
];

const SEMANTIC_ICON_BY_KEY = new Map<string, SemanticIconSpec>(
  SEMANTIC_ICON_CATALOG.map((spec) => [spec.key, spec])
);

export const getSemanticIconByKey = (key?: string): SemanticIconSpec | undefined => {
  if (!key) return undefined;
  const trimmed = key.trim();
  const normalized = trimmed.startsWith(SEMANTIC_ICON_PREFIX)
    ? trimmed.slice(SEMANTIC_ICON_PREFIX.length)
    : trimmed;
  return SEMANTIC_ICON_BY_KEY.get(normalized);
};

/**
 * Exact canonical mapping for all 47 standard COA codes (1100–5970).
 */
export const COA_CODE_DEFAULT_ICON_MAP: Record<string, string> = {
  // 1xxx: Assets
  '1100': 'cash_hand',
  '1110': 'petty_cash',
  '1150': 'debt_loan',
  '1190': 'transfer',
  '1200': 'bank_account',
  '1300': 'ewallet',
  '1400': 'emergency_fund',
  '1500': 'invest_growth',
  '1580': 'market_chart',
  '1590': 'invest_loss',
  '1600': 'home_property',
  '1610': 'rent_key',
  '1690': 'invest_loss',

  // 2xxx: Liabilities
  '2100': 'credit_card',
  '2150': 'tax_doc',
  '2190': 'wallet_general',
  '2200': 'paylater',
  '2300': 'debt_loan',
  '2310': 'home_property',
  '2390': 'interest_pct',

  // 3xxx: Equity
  '3100': 'equity_scale',
  '3200': 'piggy_saving',
  '3300': 'market_chart',

  // 4xxx: Income
  '4100': 'salary',
  '4200': 'business',
  '4300': 'invest_growth',
  '4310': 'home_property',
  '4320': 'bonus',
  '4400': 'gift',

  // 5xxx: Expenses
  '5100': 'food',
  '5200': 'groceries',
  '5300': 'electricity',
  '5400': 'car',
  '5500': 'entertainment',
  '5600': 'health',
  '5700': 'education',
  '5750': 'charity',
  '5800': 'paylater',
  '5810': 'interest_pct',
  '5820': 'tax_doc',
  '5830': 'insurance',
  '5900': 'other_expense',
  '5910': 'bank_account',
  '5950': 'invest_loss',
  '5960': 'invest_loss',
  '5970': 'invest_loss',
};

const matchSemanticByKeywords = (text?: string): SemanticIconSpec | undefined => {
  const haystack = (text || '').toLowerCase().trim();
  if (!haystack) return undefined;

  let bestSpec: SemanticIconSpec | undefined;
  let bestLength = 0;

  for (const spec of SEMANTIC_ICON_CATALOG) {
    for (const kw of spec.keywords) {
      if (kw.length > bestLength && matchesWordOrPhrase(haystack, kw)) {
        bestSpec = spec;
        bestLength = kw.length;
      }
    }
  }
  return bestSpec;
};

export const resolveCoaClassFallback = (category?: string): SemanticIconSpec => {
  switch (category) {
    case 'Asset':
      return SEMANTIC_ICON_BY_KEY.get('bank_account')!;
    case 'Liability':
      return SEMANTIC_ICON_BY_KEY.get('debt_loan')!;
    case 'Equity':
      return SEMANTIC_ICON_BY_KEY.get('equity_scale')!;
    case 'Income':
      return SEMANTIC_ICON_BY_KEY.get('salary')!;
    case 'Expense':
      return SEMANTIC_ICON_BY_KEY.get('other_expense')!;
    default:
      return SEMANTIC_ICON_BY_KEY.get('general_tag')!;
  }
};

export type ResolvedEntityIcon =
  | {
      kind: 'brand';
      brand: AccountBrandSpec;
      iconKey: string;
      source: 'manual' | 'auto-brand' | 'auto-fallback';
    }
  | {
      kind: 'semantic';
      semantic: SemanticIconSpec;
      iconKey: string;
      source: 'manual' | 'auto-semantic' | 'auto-coa' | 'auto-fallback';
    };

const resolveExplicitIconKey = (
  iconKey?: string,
  preferBrandOnAmbiguous = false
): ResolvedEntityIcon | undefined => {
  if (!iconKey || !iconKey.trim()) return undefined;
  const trimmed = iconKey.trim();

  if (trimmed.startsWith(BRAND_ICON_PREFIX)) {
    const brand = getAccountBrandByKey(trimmed);
    if (brand) {
      return { kind: 'brand', brand, iconKey: toBrandIconKey(brand.key), source: 'manual' };
    }
  }

  if (trimmed.startsWith(SEMANTIC_ICON_PREFIX)) {
    const semantic = getSemanticIconByKey(trimmed);
    if (semantic) {
      return { kind: 'semantic', semantic, iconKey: semantic.key, source: 'manual' };
    }
  }

  if (preferBrandOnAmbiguous) {
    const brand = getAccountBrandByKey(trimmed);
    if (brand) return { kind: 'brand', brand, iconKey: brand.key, source: 'manual' };
    const semantic = getSemanticIconByKey(trimmed);
    if (semantic) return { kind: 'semantic', semantic, iconKey: toSemanticIconKey(semantic.key), source: 'manual' };
  } else {
    const semantic = getSemanticIconByKey(trimmed);
    if (semantic) return { kind: 'semantic', semantic, iconKey: semantic.key, source: 'manual' };
    const brand = getAccountBrandByKey(trimmed);
    if (brand) return { kind: 'brand', brand, iconKey: toBrandIconKey(brand.key), source: 'manual' };
  }

  return undefined;
};

export const resolveAccountVisual = (input: {
  name?: string;
  type?: string;
  iconKey?: string;
}): ResolvedEntityIcon => {
  const manual = resolveExplicitIconKey(input.iconKey, true);
  if (manual) return manual;

  const detected = detectIndonesianBrandByName(input.name, { includeCashAndLoan: true });
  if (detected) {
    return {
      kind: 'brand',
      brand: detected,
      iconKey: detected.key,
      source: 'auto-brand',
    };
  }

  const fallback = resolveAccountBrandFallbackByType(input.type);
  return {
    kind: 'brand',
    brand: fallback,
    iconKey: fallback.key,
    source: 'auto-fallback',
  };
};

export const resolveCoaVisual = (input: {
  code?: string;
  name?: string;
  category?: AccountCOA['category'] | string;
  iconKey?: string;
  coaList?: AccountCOA[];
}): ResolvedEntityIcon => {
  const manual = resolveExplicitIconKey(input.iconKey, false);
  if (manual) return manual;

  const trimmedCode = (input.code || '').trim();
  if (trimmedCode && input.coaList && input.coaList.length > 0) {
    const matchedCoa = input.coaList.find((c) => c.code === trimmedCode);
    if (matchedCoa?.iconKey) {
      const fromStored = resolveExplicitIconKey(matchedCoa.iconKey, false);
      if (fromStored) return fromStored;
    }
  }

  // Smart Indonesian brand auto-match on COA name (e.g. "Rekening Bank BCA", "Saldo GoPay", "Tagihan PLN")
  const detectedBrand = detectIndonesianBrandByName(input.name);
  if (detectedBrand) {
    return {
      kind: 'brand',
      brand: detectedBrand,
      iconKey: toBrandIconKey(detectedBrand.key),
      source: 'auto-brand',
    };
  }

  if (trimmedCode && COA_CODE_DEFAULT_ICON_MAP[trimmedCode]) {
    const fromCode = getSemanticIconByKey(COA_CODE_DEFAULT_ICON_MAP[trimmedCode]);
    if (fromCode) {
      return { kind: 'semantic', semantic: fromCode, iconKey: fromCode.key, source: 'auto-coa' };
    }
  }

  const byKeyword = matchSemanticByKeywords(input.name);
  if (byKeyword) {
    return { kind: 'semantic', semantic: byKeyword, iconKey: byKeyword.key, source: 'auto-semantic' };
  }

  if (trimmedCode.startsWith('1')) {
    const fb = resolveCoaClassFallback('Asset');
    return { kind: 'semantic', semantic: fb, iconKey: fb.key, source: 'auto-fallback' };
  }
  if (trimmedCode.startsWith('2')) {
    const fb = resolveCoaClassFallback('Liability');
    return { kind: 'semantic', semantic: fb, iconKey: fb.key, source: 'auto-fallback' };
  }
  if (trimmedCode.startsWith('3')) {
    const fb = resolveCoaClassFallback('Equity');
    return { kind: 'semantic', semantic: fb, iconKey: fb.key, source: 'auto-fallback' };
  }
  if (trimmedCode.startsWith('4')) {
    const fb = resolveCoaClassFallback('Income');
    return { kind: 'semantic', semantic: fb, iconKey: fb.key, source: 'auto-fallback' };
  }
  if (trimmedCode.startsWith('5')) {
    const fb = resolveCoaClassFallback('Expense');
    return { kind: 'semantic', semantic: fb, iconKey: fb.key, source: 'auto-fallback' };
  }

  const fb = resolveCoaClassFallback(input.category);
  return { kind: 'semantic', semantic: fb, iconKey: fb.key, source: 'auto-fallback' };
};

export const resolveCoaIcon = (input: {
  code?: string;
  name?: string;
  category?: AccountCOA['category'] | string;
  iconKey?: string;
  coaList?: AccountCOA[];
}): SemanticIconSpec => {
  const manual = getSemanticIconByKey(input.iconKey);
  if (manual) return manual;

  const trimmedCode = (input.code || '').trim();
  if (trimmedCode && input.coaList && input.coaList.length > 0) {
    const matchedCoa = input.coaList.find((c) => c.code === trimmedCode);
    if (matchedCoa?.iconKey) {
      const fromStored = getSemanticIconByKey(matchedCoa.iconKey);
      if (fromStored) return fromStored;
    }
  }

  if (trimmedCode && COA_CODE_DEFAULT_ICON_MAP[trimmedCode]) {
    const fromCode = getSemanticIconByKey(COA_CODE_DEFAULT_ICON_MAP[trimmedCode]);
    if (fromCode) return fromCode;
  }

  const byKeyword = matchSemanticByKeywords(input.name);
  if (byKeyword) return byKeyword;

  if (trimmedCode.startsWith('1')) return resolveCoaClassFallback('Asset');
  if (trimmedCode.startsWith('2')) return resolveCoaClassFallback('Liability');
  if (trimmedCode.startsWith('3')) return resolveCoaClassFallback('Equity');
  if (trimmedCode.startsWith('4')) return resolveCoaClassFallback('Income');
  if (trimmedCode.startsWith('5')) return resolveCoaClassFallback('Expense');

  return resolveCoaClassFallback(input.category);
};

const findCategoryNodeByName = (
  nodes: CategoryNode[] | undefined,
  targetName: string
): CategoryNode | undefined => {
  if (!Array.isArray(nodes) || !targetName) return undefined;
  const normalized = targetName.trim().toLowerCase();
  for (const node of nodes) {
    if (node.name.trim().toLowerCase() === normalized) {
      return node;
    }
    if (node.children && node.children.length > 0) {
      const found = findCategoryNodeByName(node.children, targetName);
      if (found) return found;
    }
  }
  return undefined;
};

export const resolveCategoryVisual = (input: {
  name?: string;
  transactionType?: string;
  coaCode?: string;
  iconKey?: string;
  categories?: CategoryNode[];
  coaList?: AccountCOA[];
}): ResolvedEntityIcon => {
  // 1. Explicit manual iconKey passed directly (supports brand:<key> or semantic key)
  const manual = resolveExplicitIconKey(input.iconKey, false);
  if (manual) return manual;

  // 2. Lookup node in master category hierarchy for manual iconKey or linked coaCode
  const matchedNode = input.name
    ? findCategoryNodeByName(input.categories, input.name)
    : undefined;
  if (matchedNode?.iconKey) {
    const fromNode = resolveExplicitIconKey(matchedNode.iconKey, false);
    if (fromNode) return fromNode;
  }

  // 3. Smart Indonesian Brand Auto-Match (BCA, GoPay, PLN, Shopee, Grab, Netflix, etc.)
  const detectedBrand = detectIndonesianBrandByName(input.name);
  if (detectedBrand) {
    return {
      kind: 'brand',
      brand: detectedBrand,
      iconKey: toBrandIconKey(detectedBrand.key),
      source: 'auto-brand',
    };
  }

  // 4. Semantic keyword matching on category name
  const byKeyword = matchSemanticByKeywords(input.name);
  if (byKeyword) {
    return { kind: 'semantic', semantic: byKeyword, iconKey: byKeyword.key, source: 'auto-semantic' };
  }

  // 5. Linked COA code (from prop or from matched node)
  const effectiveCoaCode = input.coaCode || matchedNode?.coaCode;
  if (effectiveCoaCode) {
    return resolveCoaVisual({ code: effectiveCoaCode, coaList: input.coaList });
  }

  // 6. Fallback by transactionType
  const txType = (input.transactionType || matchedNode?.transactionType || '').toLowerCase();
  const fallbackKey =
    txType === 'income'
      ? 'salary'
      : txType === 'saving'
      ? 'piggy_saving'
      : txType === 'investment'
      ? 'invest_growth'
      : txType === 'asset'
      ? 'bank_account'
      : txType === 'liability'
      ? 'debt_loan'
      : txType === 'equity'
      ? 'equity_scale'
      : 'general_tag';
  const fallback = SEMANTIC_ICON_BY_KEY.get(fallbackKey) || SEMANTIC_ICON_BY_KEY.get('general_tag')!;
  return { kind: 'semantic', semantic: fallback, iconKey: fallback.key, source: 'auto-fallback' };
};

export const resolveCategoryIcon = (input: {
  name?: string;
  transactionType?: string;
  coaCode?: string;
  iconKey?: string;
  categories?: CategoryNode[];
  coaList?: AccountCOA[];
}): SemanticIconSpec => {
  const manual = getSemanticIconByKey(input.iconKey);
  if (manual) return manual;

  const matchedNode = input.name
    ? findCategoryNodeByName(input.categories, input.name)
    : undefined;
  if (matchedNode?.iconKey) {
    const fromNode = getSemanticIconByKey(matchedNode.iconKey);
    if (fromNode) return fromNode;
  }

  const byKeyword = matchSemanticByKeywords(input.name);
  if (byKeyword) return byKeyword;

  const effectiveCoaCode = input.coaCode || matchedNode?.coaCode;
  if (effectiveCoaCode) {
    return resolveCoaIcon({ code: effectiveCoaCode, coaList: input.coaList });
  }

  const txType = (input.transactionType || matchedNode?.transactionType || '').toLowerCase();
  if (txType === 'income') return SEMANTIC_ICON_BY_KEY.get('salary')!;
  if (txType === 'saving') return SEMANTIC_ICON_BY_KEY.get('piggy_saving')!;
  if (txType === 'investment') return SEMANTIC_ICON_BY_KEY.get('invest_growth')!;
  if (txType === 'asset') return SEMANTIC_ICON_BY_KEY.get('bank_account')!;
  if (txType === 'liability') return SEMANTIC_ICON_BY_KEY.get('debt_loan')!;
  if (txType === 'equity') return SEMANTIC_ICON_BY_KEY.get('equity_scale')!;
  return SEMANTIC_ICON_BY_KEY.get('general_tag')!;
};

// ============================================================================
// SMART INITIAL ICON PICKER FILTER & BULK AUTO-MATCH HELPERS FOR MASTER DATA
// ============================================================================

export const inferInitialIconPickerFilter = (context?: {
  mode?: 'account' | 'semantic';
  name?: string;
  type?: string;
  code?: string;
  category?: string;
  transactionType?: string;
  value?: string;
}): IconPickerFilterType => {
  if (!context) return 'all';

  // 1. Respect currently selected manual icon's type first
  if (context.value) {
    const resolved = resolveExplicitIconKey(context.value, context.mode === 'account');
    if (resolved?.kind === 'brand') {
      return getBrandPickerFilterType(resolved.brand.group);
    }
    if (resolved?.kind === 'semantic') {
      return resolved.semantic.group === 'transport_travel' ? 'transport' : 'general';
    }
  }

  // 2. Account explicit type
  const accType = (context.type || '').toLowerCase();
  if (accType === 'e-wallet' || accType === 'ewallet') return 'ewallet';
  if (accType === 'credit-card' || accType === 'credit_card' || accType === 'paylater') {
    return 'credit_card';
  }
  if (accType === 'bank') return 'bank';
  if (accType === 'cash') return 'general';

  // 3. Smart Indonesian brand detection from item name
  const detected = detectIndonesianBrandByName(context.name);
  if (detected) {
    return getBrandPickerFilterType(detected.group);
  }

  // 4. Semantic transport keyword detection (Pesawat, Kapal, Kereta, Bus, LRT, MRT, Transportasi)
  const semanticMatch = matchSemanticByKeywords(context.name);
  if (semanticMatch?.group === 'transport_travel') {
    return 'transport';
  }

  // 5. COA code context
  const trimmedCode = (context.code || '').trim();
  if (trimmedCode === '1200') return 'bank';
  if (trimmedCode === '1300') return 'ewallet';
  if (trimmedCode === '2100' || trimmedCode === '2200') return 'credit_card';
  if (trimmedCode === '5400') return 'transport';

  return context.mode === 'account' ? 'bank' : 'general';
};

export interface AutoMatchedIconItem {
  id: string;
  name: string;
  brandKey: string;
  brandLabel: string;
  iconKey: string;
  filterType: Exclude<IconPickerFilterType, 'all'>;
}

/**
 * Scans a category hierarchy and fills `iconKey` with the detected Indonesian brand
 * ONLY for nodes that do not already have a manual `iconKey`.
 */
export const autoMatchCategoryTreeIcons = (
  nodes: CategoryNode[]
): { nextCategories: CategoryNode[]; matchedItems: AutoMatchedIconItem[] } => {
  const matchedItems: AutoMatchedIconItem[] = [];

  const walk = (list: CategoryNode[]): CategoryNode[] =>
    list.map((node) => {
      const nextChildren = node.children ? walk(node.children) : undefined;
      if (node.type === 'type' || (node.iconKey && node.iconKey.trim())) {
        return nextChildren ? { ...node, children: nextChildren } : node;
      }

      const detected = detectIndonesianBrandByName(node.name);
      if (detected) {
        const iconKey = toBrandIconKey(detected.key);
        matchedItems.push({
          id: node.id,
          name: node.name,
          brandKey: detected.key,
          brandLabel: detected.label,
          iconKey,
          filterType: getBrandPickerFilterType(detected.group),
        });
        return {
          ...node,
          iconKey,
          ...(nextChildren ? { children: nextChildren } : {}),
        };
      }

      return nextChildren ? { ...node, children: nextChildren } : node;
    });

  const nextCategories = walk(nodes);
  return {
    nextCategories: matchedItems.length > 0 ? nextCategories : nodes,
    matchedItems,
  };
};

/**
 * Scans a COA list and fills `iconKey` with the detected Indonesian brand
 * ONLY for COA items without a manual `iconKey`.
 */
export const autoMatchCoaListIcons = (
  coaList: AccountCOA[]
): { nextCoaList: AccountCOA[]; matchedItems: AutoMatchedIconItem[] } => {
  const matchedItems: AutoMatchedIconItem[] = [];

  const nextCoaList = coaList.map((coa) => {
    if (coa.iconKey && coa.iconKey.trim()) return coa;
    const detected = detectIndonesianBrandByName(coa.name);
    if (!detected) return coa;

    const iconKey = toBrandIconKey(detected.key);
    matchedItems.push({
      id: coa.code,
      name: coa.name,
      brandKey: detected.key,
      brandLabel: detected.label,
      iconKey,
      filterType: getBrandPickerFilterType(detected.group),
    });
    return { ...coa, iconKey };
  });

  return {
    nextCoaList: matchedItems.length > 0 ? nextCoaList : coaList,
    matchedItems,
  };
};

/**
 * Scans accounts and fills `iconKey` with the detected Indonesian brand
 * ONLY for accounts without a manual `iconKey`.
 */
export const autoMatchAccountsIcons = <
  T extends { id: string; name: string; type?: string; iconKey?: string },
>(
  accounts: T[]
): { nextAccounts: T[]; matchedItems: AutoMatchedIconItem[] } => {
  const matchedItems: AutoMatchedIconItem[] = [];

  const nextAccounts = accounts.map((acc) => {
    if (acc.iconKey && acc.iconKey.trim()) return acc;
    const detected = detectIndonesianBrandByName(acc.name, { includeCashAndLoan: true });
    if (!detected) return acc;

    matchedItems.push({
      id: acc.id,
      name: acc.name,
      brandKey: detected.key,
      brandLabel: detected.label,
      iconKey: detected.key,
      filterType: getBrandPickerFilterType(detected.group),
    });
    return { ...acc, iconKey: detected.key };
  });

  return {
    nextAccounts: matchedItems.length > 0 ? nextAccounts : accounts,
    matchedItems,
  };
};
