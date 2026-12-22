import { test, expect } from '@playwright/test';

const MOCK_USER = {
  username: 'e2e_user',
  fullName: 'Pengguna Uji E2E',
  uid: 'user-e2e-1',
  role: 'owner',
};

const MOCK_SYNC_RESPONSE = {
  hasSavedState: true,
  role: 'owner',
  accounts: [
    {
      id: 'acc-bca',
      name: 'BCA Tabungan',
      type: 'bank',
      startingBalance: 10_000_000,
      currentBalance: 10_000_000,
      currency: 'IDR',
      coaCode: '1120',
    },
  ],
  transactions: [],
  budgets: [],
  debts: [],
  investments: [],
  fixedAssets: [],
  recurringTransactions: [],
  savingsGoals: [],
  investmentGoals: [],
  emergencyConfig: {
    jobStability: 'medium',
    dependents: 0,
    monthlyExpense: 4_000_000,
  },
  emergencyTransactions: [],
  monthlyClosings: [],
  sourceDocuments: [],
  auditPreparationItems: [],
  syncRevision: 1,
  syncMeta: {
    truncated: false,
    totalTransactionCount: 0,
    loadedTransactionCount: 0,
  },
};

test.describe('Nusantara Wealth Core Browser Flows', () => {
  test('renders login screen without console errors or horizontal overflow', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('Nusantara Wealth').first()).toBeVisible();

    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    });
    expect(hasHorizontalOverflow).toBe(false);
    expect(pageErrors).toEqual([]);
  });

  test('can toggle registration and recovery code views cleanly', async ({ page }) => {
    await page.goto('/');

    const registerToggle = page.getByRole('button', { name: /daftar/i }).first();
    if (await registerToggle.isVisible()) {
      await registerToggle.click();
      await expect(page.getByRole('button', { name: /masuk/i }).first()).toBeVisible();
    }

    const forgotBtn = page.getByRole('button', { name: /lupa/i }).first();
    if (await forgotBtn.isVisible()) {
      await forgotBtn.click();
      await expect(page.getByText(/pemulihan|reset/i).first()).toBeVisible();
    }
  });

  test('authenticated dashboard loads, opens Catat Cepat 1-tap template, and navigates tabs cleanly', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript((user) => {
      window.localStorage.setItem('fin_current_user', JSON.stringify(user));
      window.localStorage.setItem(`fin_${user.username}_onboarding_seen`, 'true');
    }, MOCK_USER);

    await page.route('**/api/fx-rates*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ rates: { IDR: 1, USD: 16250 }, source: 'mock', cached: true }),
      });
    });

    await page.route('**/api/db/health*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'ok', connected: true }),
      });
    });

    await page.route('**/api/db/sync*', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(MOCK_SYNC_RESPONSE),
        });
      } else {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, syncRevision: 2 }),
        });
      }
    });

    await page.route('**/api/db/transactions*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, syncRevision: 2 }),
      });
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: /Ringkasan Keuangan/i })).toBeVisible({
      timeout: 15_000,
    });

    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    });
    expect(hasHorizontalOverflow).toBe(false);

    // Open Catat Cepat and verify 1-tap template fills amount cleanly
    const quickAddBtn = page.getByRole('button', { name: /Catat Cepat/i }).first();
    if (await quickAddBtn.isVisible()) {
      await quickAddBtn.click();
      const coffeeBtn = page.getByRole('button', { name: /Kopi/i }).first();
      await expect(coffeeBtn).toBeVisible();
      await coffeeBtn.click();
      await expect(page.locator('#quick-tx-amount')).toHaveValue('25.000');
      await page.keyboard.press('Escape');
    }

    // Verify URL hash deep-linking preserves active tab and report across navigation
    await page.goto('/#/reports/balance-sheet');
    await expect(page.getByText(/Neraca Saldo/i).first()).toBeVisible({ timeout: 10_000 });
    expect(page.url()).toContain('#/reports/balance-sheet');

    expect(pageErrors).toEqual([]);
  });
});
