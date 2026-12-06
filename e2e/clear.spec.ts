import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { EXAMPLES } from '../src/utils/examples';
import { autoNetworks } from '../src/utils/autonets';
import { STORAGE_KEY } from '../src/utils/persist';

const TWO_SITES = EXAMPLES.find((e) => e.id === 'two-sites')!.project;

async function open(page: Page): Promise<void> {
  const drawn = autoNetworks(TWO_SITES).project;
  // Seeded once, so a reload in these tests reads what the app itself saved.
  await page.addInitScript(
    ([key, value]) => { if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, value); },
    [STORAGE_KEY, JSON.stringify({ v: 1, project: TWO_SITES, drawn, dirty: false })] as const,
  );
  await page.goto('/network-design-generator/');
  await page.waitForSelector('.react-flow__node');
  await page.waitForTimeout(800);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
});

test('emptying the device list clears the drawing instead of leaving it behind', async ({ page }) => {
  await open(page);
  expect(await page.locator('.react-flow__node').count()).toBe(17);
  const remove = page.getByRole('button', { name: 'Remove device' });
  while ((await remove.count()) > 0) await remove.first().click();
  await expect(page.getByRole('heading', { name: 'Nothing drawn yet' })).toBeVisible();
  await expect(page.locator('.react-flow__node')).toHaveCount(0);
  await expect(page.getByText('You changed something')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Configs' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Draw my network' })).toBeDisabled();
});

test('Undo in the empty state brings the drawing back', async ({ page }) => {
  await open(page);
  const remove = page.getByRole('button', { name: 'Remove device' });
  while ((await remove.count()) > 0) await remove.first().click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(17);
  await expect(page.getByRole('button', { name: 'Remove device' }).first()).toBeVisible();
});

test('Clear drawing empties the page, keeps the devices, and Undo puts it back', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Clear drawing' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing drawn yet' })).toBeVisible();
  await expect(page.locator('.react-flow__node')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Draw my network' })).toBeEnabled();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(17);
});

test('a reload does not bring a cleared drawing back', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Clear drawing' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing drawn yet' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Nothing drawn yet' })).toBeVisible();
  await expect(page.locator('.react-flow__node')).toHaveCount(0);
});

test('a reload after emptying the devices does not bring the old drawing back', async ({ page }) => {
  await open(page);
  const remove = page.getByRole('button', { name: 'Remove device' });
  while ((await remove.count()) > 0) await remove.first().click();
  await expect(page.getByRole('heading', { name: 'Nothing drawn yet' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Nothing drawn yet' })).toBeVisible();
  await expect(page.locator('.react-flow__node')).toHaveCount(0);
});
