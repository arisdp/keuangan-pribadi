import { test, expect } from '@playwright/test';

test.describe('Nusantara Wealth Real Express Full-Stack Flows (Zero API Route Mocks)', () => {
  test('signs in through real Express auth, persists quick transaction across reload, checks balance sheet, and revokes other sessions', async ({
    page,
  }, testInfo) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const loginUsername = testInfo.project.name.includes('mobile')
      ? 'e2e_owner_mobile'
      : 'e2e_owner';

    // Skip onboarding overlay while letting authentication & data come 100% from Express
    await page.addInitScript((uname) => {
      window.localStorage.setItem(`fin_${uname}_onboarding_seen`, 'true');
    }, loginUsername);

    const homeResponse = await page.goto('/');
    expect(homeResponse?.status()).toBe(200);
    expect(homeResponse?.headers()['x-frame-options']).toBe('DENY');
    expect(homeResponse?.headers()['x-content-type-options']).toBe('nosniff');
    expect(homeResponse?.headers()['x-request-id']).toBeTruthy();

    // Real form login against POST /api/db/auth/login
    const usernameInput = page.locator('input[type="text"], input[name="username"]').first();
    const passwordInput = page.locator('input[type="password"]').first();
    await expect(usernameInput).toBeVisible({ timeout: 15_000 });
    await usernameInput.fill(loginUsername);
    await passwordInput.fill('password123');

    const [loginResp] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/db/auth/login') && r.request().method() === 'POST'),
      page.getByRole('button', { name: /masuk/i }).first().click(),
    ]);
    expect(loginResp.status()).toBe(200);
    expect(loginResp.headers()['x-request-id']).toBeTruthy();

    // Wait for real GET /api/db/sync hydration into dashboard
    await expect(page.getByRole('heading', { level: 1, name: /Ringkasan Keuangan/i })).toBeVisible({
      timeout: 15_000,
    });

    // Record a real transaction via Catat Cepat -> hits real Express backend
    const quickAddBtn = page.getByRole('button', { name: /Catat Cepat|Mode Cepat/i }).first();
    await expect(quickAddBtn).toBeVisible();
    await quickAddBtn.click();

    const coffeeBtn = page.getByRole('button', { name: /Kopi/i }).first();
    await expect(coffeeBtn).toBeVisible();
    await coffeeBtn.click();
    await expect(page.locator('#quick-tx-amount')).toHaveValue('25.000');

    const syncWritePromise = page.waitForResponse(
      (r) =>
        (r.url().includes('/api/db/transactions') || r.url().includes('/api/db/sync')) &&
        r.request().method() === 'POST' &&
        r.status() < 300,
      { timeout: 15_000 }
    );
    await page.getByRole('button', { name: /^Simpan$/i }).click();
    const writeResp = await syncWritePromise;
    expect(writeResp.ok()).toBe(true);

    // Reload browser and confirm transaction persisted on real Express server
    await page.goto('/#/transactions');
    await page.reload();
    await expect(page.getByText(/Kopi/i).first()).toBeVisible({ timeout: 15_000 });

    // Navigate to Accounts master view (#/accounts) and verify 4+8 layout, history table, Add modal, and zero overflow
    await page.goto('/#/accounts');
    await expect(page.getByRole('heading', { name: /Rekening & Dompet/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/BCA Tabungan/i).first()).toBeVisible();
    await expect(page.getByText(/Kopi/i).first()).toBeVisible();
    const accountsOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    });
    expect(accountsOverflow).toBe(false);
    await page.getByRole('button', { name: /Tambah Rekening/i }).click();
    await expect(page.getByRole('heading', { name: /Tambah Rekening Baru/i })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: /Tambah Rekening Baru/i })).not.toBeVisible();

    // Navigate to Neraca / Balance Sheet and verify zero errors
    await page.goto('/#/reports/balance-sheet');
    await expect(page.getByText(/Neraca Saldo/i).first()).toBeVisible({ timeout: 15_000 });

    // Verify real revoke-all-sessions endpoint over active session cookie
    const revokeResult = await page.evaluate(async () => {
      const resp = await fetch('/api/db/auth/revoke-all-sessions', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      const body = await resp.json();
      return {
        status: resp.status,
        requestId: resp.headers.get('x-request-id'),
        tokenVersion: body.tokenVersion,
        success: body.success,
      };
    });
    expect(revokeResult.status).toBe(200);
    expect(revokeResult.success).toBe(true);
    expect(revokeResult.tokenVersion).toBeGreaterThanOrEqual(2);
    expect(revokeResult.requestId).toBeTruthy();

    expect(pageErrors).toEqual([]);
  });
});
