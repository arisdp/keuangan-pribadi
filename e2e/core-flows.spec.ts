import { test, expect } from '@playwright/test';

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
});
