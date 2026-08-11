import { expect, test } from '@playwright/test';

test('shows the mobile AR entry screen', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('AR ویدئویی');
  await expect(page.getByRole('heading', { name: 'تصویر را زنده کن' })).toBeVisible();
  await expect(page.getByRole('button', { name: /شروع تجربه/ })).toBeVisible();
});

test('opens the camera experience after the user gesture', async ({ page, context }) => {
  await context.grantPermissions(['camera']);
  await page.goto('/');
  await page.getByRole('button', { name: /شروع تجربه/ }).click();
  await expect(page.locator('#ar-view')).toHaveClass(/is-active/);
});
