import { expect, test } from '@playwright/test';

test.skip(!process.env.QL_TEST_URL, 'Requires a running frontend');

test('recover from an unavailable API and submit sign-in by keyboard', async ({ page }) => {
  await page.route('**/auth/me', route => route.abort());
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Cannot reach');
  await page.route('**/auth/me', route => route.fulfill({ status: 401, json: {} }));
  await page.getByRole('button', { name: 'Retry' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in', exact: true }).press('Enter');
  await expect(page.getByLabel('Email address')).toBeFocused();
});

test('expired session returns an authenticated customer to sign-in', async ({ page }) => {
  await page.route('**/auth/me', route => route.fulfill({
    json: { data: { user: { name: 'QA Customer', role: 'customer' } } },
  }));
  await page.route('**/entries/my?**', route => route.fulfill({ status: 401, json: {} }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText(/session ended/i);
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});
