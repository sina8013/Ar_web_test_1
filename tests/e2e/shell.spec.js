import { expect, test } from '@playwright/test';

test('shows the mobile AR entry screen', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('AR ویدئویی');
  await expect(page.getByRole('heading', { name: 'تصویر را زنده کن' })).toBeVisible();
  await expect(page.locator('#start-button')).toBeVisible();
});

test('opens the camera experience after the user gesture', async ({ page, context }) => {
  await context.grantPermissions(['camera']);
  await page.goto('/');
  await expect(page.locator('#ar-container canvas')).toBeAttached({ timeout: 15_000 });
  await expect(page.locator('#start-button')).toBeEnabled({ timeout: 15_000 });
  await page.getByRole('button', { name: /شروع تجربه/ }).click();
  await expect(page.locator('#ar-view')).toHaveClass(/is-active/);
  await expect(page.locator('#welcome')).toHaveClass(/is-leaving/);
});
