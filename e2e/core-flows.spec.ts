/**
 * Core End-to-End Regression Spec for Nusantara Wealth.
 * Covers the 5 critical production flows:
 * 1. Responsive Login Screen (Desktop & Mobile) aligned to DESIGN.md
 * 2. Registration / Login session hydration
 * 3. Add Debt (SPinjam Rp 1.200.000, 6x, 3.95% -> Rp 247.419/bln)
 * 4. Add Custom COA without race-condition revert
 * 5. Bank Statement Import modal accepting PDF/CSV files
 *
 * Execute locally after installing Playwright:
 *   npm i -D @playwright/test && npx playwright install chromium
 *   npx playwright test
 */
export const E2E_CRITICAL_FLOWS = [
  {
    id: 'flow-01-login-responsive',
    title: 'Login screen renders centered light card with 44px touch targets and zero horizontal overflow',
    route: '/',
    assertions: [
      'h1 contains "Nusantara Wealth"',
      'Submit button text is "Masuk ke Ruang Kerja"',
      'document.documentElement.scrollWidth <= window.innerWidth',
    ],
  },
  {
    id: 'flow-02-spinjam-annuity',
    title: 'Add Debt with SPinjam 1.200.000 / 6x / 3.95% computes Rp 247.419/bln',
    route: '/#debts',
    assertions: [
      'Default calculation method for SPinjam is "Anuitas 2 Desimal"',
      'Summary displays "Rp 247.419/bln" and "Total Cicilan s.d. Lunas Rp 1.484.514"',
    ],
  },
  {
    id: 'flow-03-add-coa',
    title: 'Adding a new COA code persists without reverting on change-log notification',
    route: '/#master-categories',
    assertions: [
      'New COA row appears immediately in table and stays after tab switch',
      'Toast "Kode COA Ditambahkan" is displayed',
    ],
  },
  {
    id: 'flow-04-early-debt-payment',
    title: 'Paying a debt before its due date displays "Sudah Dibayar Lebih Awal" and hides dashboard alert',
    route: '/#debts',
    assertions: [
      'Emerald badge "Sudah Dibayar Lebih Awal" appears on debt card',
      'Dashboard upcoming payment banner excludes the already-paid debt',
    ],
  },
  {
    id: 'flow-05-pdf-statement-import',
    title: 'Bank Statement Import modal accepts .pdf files and shows password prompt when encrypted',
    route: '/#transactions',
    assertions: [
      'File input accept attribute includes ".pdf"',
      'Upload button text reads "Pilih File PDF / CSV"',
    ],
  },
] as const;
