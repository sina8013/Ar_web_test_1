import { expect, test } from '@playwright/test';

test('preserves MindAR camera crop inside an offset embedded viewport', async ({ page }) => {
  await page.goto('/ar?name=missing');
  const result = await page.evaluate(() => {
    const view = document.querySelector('#ar-view');
    view.style.cssText = 'position:absolute;inset:auto;left:23px;top:61px;width:300px;height:410px';
    const container = document.querySelector('#ar-container');
    const width = 410 * 16 / 9;
    const video = document.createElement('video');
    video.style.cssText = `top:0;left:${-(width - 300) / 2}px;width:${width}px;height:410px`;
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'top:0;left:0;width:300px;height:410px';
    container.append(video, canvas);
    const v = video.getBoundingClientRect();
    const c = canvas.getBoundingClientRect();
    return { videoWidth: v.width, videoHeight: v.height, cameraCenter: v.x + v.width / 2, canvasCenter: c.x + c.width / 2, canvasTop: c.top, canvasHeight: c.height, overflow: getComputedStyle(container).overflow };
  });
  expect(result.videoWidth).toBeCloseTo(410 * 16 / 9, 1);
  expect(result.videoHeight).toBe(410);
  expect(result.cameraCenter).toBeCloseTo(result.canvasCenter, 1);
  expect(result.canvasTop).toBe(61);
  expect(result.canvasHeight).toBe(410);
  expect(result.overflow).toBe('hidden');
});

const openFirstCard = async (page, request) => {
  const targets = await (await request.get('/api/targets')).json();
  const target = targets.find((item) => item.path);
  await page.goto(`/ar?name=${encodeURIComponent(target.path)}`);
};

test('shows the mobile AR entry screen', async ({ page, request }) => {
  await openFirstCard(page, request);
  await expect(page).not.toHaveURL(/token=/);
  await expect(page).toHaveTitle(/AR/);
  await expect(page.getByRole('heading', { name: 'تصویر را زنده کن' })).toBeVisible();
  await expect(page.locator('#start-button')).toBeVisible();
  await expect(page.locator('.manager-link')).toHaveCount(0);
});

test('exposes an installable portrait PWA and iOS install guidance', async ({ page, request }, testInfo) => {
  const manifestResponse = await request.get('/manifest.webmanifest');
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.orientation).toBe('portrait-primary');
  expect(manifest.icons).toEqual(expect.arrayContaining([expect.objectContaining({ sizes: '192x192' }), expect.objectContaining({ sizes: '512x512' })]));
  await openFirstCard(page, request);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  const serviceWorkerState = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'unsupported';
    const registration = await navigator.serviceWorker.ready;
    const worker = registration.active || registration.waiting || registration.installing;
    if (worker && worker.state !== 'activated') await new Promise((resolve) => { const onChange = () => { if (worker.state === 'activated') { worker.removeEventListener('statechange', onChange); resolve(); } }; worker.addEventListener('statechange', onChange); });
    return worker?.state || 'missing';
  });
  expect(serviceWorkerState).toBe('activated');
  if (testInfo.project.name === 'ios-layout') {
    await expect(page.locator('#install-banner')).toBeVisible();
    await expect(page.locator('#install-hint')).toContainText('Home Screen');
    await page.locator('#install-dismiss').click();
    await expect(page.locator('#install-banner')).toBeHidden();
    await page.reload();
    await expect(page.locator('#install-banner')).toBeVisible();
  }
});

test('opens the camera experience after the user gesture', async ({ page, context, request }) => {
  await context.grantPermissions(['camera']);
  await openFirstCard(page, request);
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
  await expect(page.locator('#create-target-button')).toBeVisible();
  await page.locator('#create-target-button').click();
  await expect(page.locator('#create-target-dialog')).toBeVisible();
  await page.locator('#create-target-close').click();
  const firstCard = page.locator('.target-card').first();
  await expect(firstCard).toBeVisible();
  await expect(firstCard.getByRole('button')).toHaveCount(2);
  await firstCard.getByRole('button', { name: 'تنظیمات' }).click();
  await expect(page.locator('#settings-dialog')).toBeVisible();
  const toastLayer = await page.locator('#toast').evaluate((element) => ({
    bottom: Number.parseFloat(getComputedStyle(element).bottom),
    zIndex: Number.parseInt(getComputedStyle(element).zIndex, 10),
  }));
  expect(toastLayer.bottom).toBeGreaterThanOrEqual(88);
  expect(toastLayer.zIndex).toBeGreaterThan(8000);
  await expect(page.locator('#audio-source')).toBeVisible();
  await expect(page.locator('#waiting-mode')).toBeVisible();
  await expect(page.locator('#fade-enabled')).toBeVisible();
  await page.locator('#settings-close').click();
  await page.locator('#theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await page.locator('body').innerText()).not.toMatch(/[۰-۹]/);
});

test('opens the collection builder with multi-target audio controls', async ({ page }) => {
  await page.goto('/manager.html');
  await page.getByRole('button', { name: 'کالکشن‌ها' }).click();
  await expect(page.locator('#collections-tab')).toBeVisible();
  await page.locator('#create-target-button').click();
  await expect(page.locator('#collection-dialog')).toBeVisible();
  await expect(page.locator('#collection-target-picker input')).not.toHaveCount(0);
  await expect(page.locator('#collection-max-track')).toHaveValue('1');
  await page.locator('#collection-max-track').selectOption('2');
  await expect(page.locator('#collection-multi-policy-row')).toBeVisible();
  await page.locator('#collection-close').click();
});
