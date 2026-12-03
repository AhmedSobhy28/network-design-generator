import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { EXAMPLES } from '../src/utils/examples';
import { autoNetworks } from '../src/utils/autonets';
import { STORAGE_KEY } from '../src/utils/persist';

const TWO_SITES = EXAMPLES.find((e) => e.id === 'two-sites')!.project;

/** Every device must sit inside the drawing frame and below the toolbar. */
async function drawingInFrame(page: Page): Promise<{ nodes: number; outside: string[]; fill: number }> {
  return page.evaluate(() => {
    const frame = document.querySelector('.react-flow')!.getBoundingClientRect();
    const bar = document.querySelector('.canvas-actions')!.getBoundingClientRect();
    const outside: string[] = [];
    const nodes = [...document.querySelectorAll<HTMLElement>('.react-flow__node')];
    for (const n of nodes) {
      const r = n.getBoundingClientRect();
      const slack = 2;
      if (r.left < frame.left - slack || r.right > frame.right + slack || r.top < frame.top - slack || r.bottom > frame.bottom + slack || r.top < bar.bottom - slack) {
        outside.push(n.getAttribute('data-id') ?? '?');
      }
    }
    const rs = nodes.map((n) => n.getBoundingClientRect());
    const w = Math.max(...rs.map((r) => r.right)) - Math.min(...rs.map((r) => r.left));
    const h = Math.max(...rs.map((r) => r.bottom)) - Math.min(...rs.map((r) => r.top));
    // How much of the frame the drawing uses along its tighter side. A drawing that stayed tiny after a resize fails this.
    const fill = Math.max(w / frame.width, h / frame.height);
    return { nodes: nodes.length, outside, fill };
  });
}

async function open(page: Page): Promise<void> {
  const drawn = autoNetworks(TWO_SITES).project;
  await page.addInitScript(
    ([key, value]) => { if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, value); },
    [STORAGE_KEY, JSON.stringify({ v: 1, project: TWO_SITES, drawn, dirty: false })] as const,
  );
  await page.goto('/network-design-generator/');
  await page.waitForSelector('.react-flow__node');
  await page.waitForTimeout(1500);
}

const SIZES = [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1280, height: 720 },
  { width: 600, height: 900 },
];

test('the 17-device drawing stays in frame after every resize', async ({ page }) => {
  await page.setViewportSize(SIZES[0]!);
  await open(page);
  expect((await drawingInFrame(page)).nodes).toBe(17);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.waitForTimeout(900);
    await page.locator('.canvas').scrollIntoViewIfNeeded();
    const r = await drawingInFrame(page);
    expect(r.nodes, `devices at ${size.width}x${size.height}`).toBe(17);
    expect(r.outside, `devices outside the frame at ${size.width}x${size.height}`).toEqual([]);
    expect(r.fill, `drawing too small for the frame at ${size.width}x${size.height}`).toBeGreaterThan(0.5);
  }
});

test('the Fit button brings the drawing back after the view is moved', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.locator('.react-flow').scrollIntoViewIfNeeded();
  const box = (await page.locator('.react-flow').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.waitForTimeout(400);
  const r = await drawingInFrame(page);
  expect(r.outside).toEqual([]);
  expect(r.fill).toBeGreaterThan(0.5);
});

test('a damaged autosave never breaks the page', async ({ page }) => {
  await page.addInitScript(([key]) => window.localStorage.setItem(key, '{"project": 12'), [STORAGE_KEY] as const);
  await page.goto('/network-design-generator/');
  await expect(page.getByText('This is a sample')).toBeVisible();
});

test('opening a bad JSON file shows a clear error', async ({ page }) => {
  await page.goto('/network-design-generator/');
  await page.setInputFiles('input[type=file]', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('not json') });
  await expect(page.getByRole('alert')).toContainText('Could not open the file');
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
});

test('on a phone, Draw scrolls the drawing into view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/network-design-generator/');
  await page.waitForSelector('.react-flow__node');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('button', { name: 'Draw my network' }).click();
  await page.waitForTimeout(1500);
  const top = await page.evaluate(() => document.querySelector('.result')!.getBoundingClientRect().top);
  expect(Math.abs(top)).toBeLessThan(120);
});
