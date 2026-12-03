import { test, expect } from '@playwright/test';
test('configuration failure remains readable and includes no private board', async ({
  page,
}) => {
  await page.route('**/__/firebase/init.json', (route) =>
    route.fulfill({ status: 503, body: 'Unavailable' }),
  );
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'לוח חיפוש עבודה' }),
  ).toBeVisible();
  await expect(page.getByRole('status')).toContainText('לא ניתן להתחבר');
  await expect(page.locator('article')).toHaveCount(0);
});
test('signed-out production shell exposes Google sign-in using synthetic config', async ({
  page,
}) => {
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1'
      ? route.continue()
      : route.abort(),
  );
  await page.route('**/__/firebase/init.json', (route) =>
    route.fulfill({
      json: {
        apiKey: 'synthetic-test-key',
        appId: '1:123:web:test',
        projectId: 'netanel-job-tracker',
        authDomain: 'netanel-job-tracker.firebaseapp.com',
      },
    }),
  );
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'כניסה עם Google' }),
  ).toBeEnabled();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('article')).toHaveCount(0);
});
