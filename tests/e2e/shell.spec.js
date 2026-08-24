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
  await expect(page.locator('#start-button')).toBeEnabled({ timeout: 15_000 });
  await expect(page.locator('#ar-container canvas')).toHaveCount(0);
  await page.getByRole('button', { name: /شروع تجربه/ }).click();
  await expect(page.locator('#ar-view')).toHaveClass(/is-active/);
  await expect(page.locator('#ar-container canvas')).toBeAttached({ timeout: 15_000 });
  await expect(page.locator('#welcome')).toHaveClass(/is-leaving/, { timeout: 15_000 });
  await page.locator('#close-button').click();
  await expect(page.locator('#ar-container canvas')).toHaveCount(0);
  await expect(page.locator('#welcome')).not.toHaveClass(/is-leaving/);
});

test('keeps target cards compact and opens the full settings dialog', async ({ page }) => {
  await page.goto('/manager.html');
  const firstCard = page.locator('.target-card').first();
  await expect(firstCard).toBeVisible();
  await expect(firstCard.getByRole('button')).toHaveCount(2);
  await firstCard.getByRole('button', { name: 'تنظیمات' }).click();
  await expect(page.locator('#settings-dialog')).toBeVisible();
  await expect(page.locator('#audio-source')).toBeVisible();
  await expect(page.locator('#waiting-mode')).toBeVisible();
  await expect(page.locator('#fade-enabled')).toBeVisible();
});
