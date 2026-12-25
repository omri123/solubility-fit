import { readFileSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';

const COUNTER = 'https://gradient-scout.goatcounter.com/count';

/** Every test fails on a request outside the page's own origin (except the counter), a console error or a CSP violation. */
const test = base.extend<{ page: Page }>({
  page: async ({ page, baseURL }, use) => {
    const problems: string[] = [];
    const origin = new URL(baseURL!).origin;
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.protocol !== 'data:' && u.protocol !== 'blob:' && u.origin !== origin && !r.url().startsWith(`${COUNTER}?`)) problems.push(`request to ${r.url()}`);
      if (r.method() !== 'GET') problems.push(`${r.method()} to ${r.url()}`);
    });
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto('./');
    await use(page);
    expect(problems).toEqual([]);
  },
});

const samples = [
  { button: 'Omeprazole sulfide, 8 solvents', headline: /Suggested model/, charts: 3, cell: 'Ethanol', lambda: true },
  { button: 'Resveratrol, 6 solvents', headline: /Suggested model/, charts: 3, cell: 'Water', lambda: false },
  { button: 'Resveratrol, propylene glycol + water', headline: /Suggested model/, charts: 4, cell: '0.5', lambda: false },
  { button: 'Salicylic acid, 2-propanol + ethylene glycol', headline: /Suggested model/, charts: 4, cell: '0.5', lambda: false },
];
for (const s of samples)
  test(`sample: ${s.button}`, async ({ page }) => {
    await page.getByRole('button', { name: s.button }).click();
    await expect(page.locator('#res')).toHaveText(s.headline);
    await expect(page.locator('.chart svg')).toHaveCount(s.charts);
    await expect(page.locator('#table-parameters-apelblat tbody th').filter({ hasText: s.cell }).first()).toBeVisible();
    await expect(page.locator('#table-parameters-lambdah')).toHaveCount(s.lambda ? 1 : 0);
    await expect(page.locator('#table-mixture')).toHaveCount(s.charts === 4 ? 1 : 0);
    await expect(page.locator('body')).not.toContainText('NaN');
    await expect(page.locator('body')).not.toContainText('undefined');
  });

test('shows the validated numbers', async ({ page }) => {
  await page.getByRole('button', { name: samples[3].button }).click();
  const row = page.locator('#table-mixture tbody tr').filter({ hasText: 'Jouyban-Acree, 3 terms' });
  await expect(row).toContainText('785.1');
  await expect(row).toContainText('−326.6');
  await expect(row).toContainText('−173.1');
});

test('exports: CSV, LaTeX, PNG, SVG and clipboard', async ({ page }) => {
  await page.getByRole('button', { name: samples[0].button }).click();
  const save = async (click: () => Promise<void>) => {
    const [d] = await Promise.all([page.waitForEvent('download'), click()]);
    return { name: d.suggestedFilename(), data: readFileSync(await d.path()) };
  };
  const csv = await save(() => page.getByRole('button', { name: /Download all tables/ }).click());
  expect(csv.data.toString()).toContain('Thermodynamic'.toLowerCase());
  expect(csv.data.toString()).toContain('95 mass-% Ethanol');
  const chart = page.locator('.chart').first();
  const png = await save(() => chart.getByRole('button', { name: 'PNG' }).click());
  expect(png.data.subarray(1, 4).toString()).toBe('PNG');
  expect(png.data.length).toBeGreaterThan(20_000);
  const svg = await save(() => chart.getByRole('button', { name: 'SVG' }).click());
  expect(svg.data.toString()).toMatch(/^<svg[^>]*width="640"/);
  const tex = await save(() => page.getByRole('button', { name: 'LaTeX' }).first().click());
  expect(tex.data.toString()).toContain('\\begin{tabular}');
  await page.getByRole('button', { name: 'Copy for Word or Excel' }).first().click();
  await expect(page.getByText('Copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Model\tParameters');
});

test('pasted numbers from a paper, and clear errors', async ({ page }) => {
  const box = page.getByLabel('Solubility table');
  await box.fill('Solvent\tT = 298.2 K\tT = 303.2 K\tT = 308.2 K\tT = 313.2 K\tT = 318.2 K\nWater\t3.12 × 10−6\t4.00 × 10−6\t5.30 × 10−6\t6.35 × 10−6\t7.58 × 10−6');
  await expect(page.locator('#table-parameters-vanthoff')).toContainText('−4252.8');
  await box.fill('T/K,Ethanol\n298.15,12.1\n303.15,oops\n308.15,0');
  await expect(page.getByRole('alert')).toContainText('Line 2: a mole fraction must be below 1');
  await expect(page.getByRole('alert')).toContainText('Line 3: “oops” is not a number');
  await expect(page.locator('#results')).toHaveCount(0);
});

test('file upload, unit conversion and objective', async ({ page }) => {
  const text = 'T/°C,Water,Ethanol\n10,1,5\n20,1.5,7\n30,2.2,9.7\n40,3.1,13\n50,4.3,17.5\n';
  await page.locator('input[type=file]').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  await expect(page.getByRole('alert')).toContainText('mole fraction must be below 1');
  await page.getByLabel('Solubility is given as').selectOption('g100g');
  await expect(page.getByRole('alert')).toContainText('molar mass of the solute');
  await page.getByLabel('Solute', { exact: true }).fill('151.16');
  await expect(page.locator('#res')).toHaveText(/Suggested model/);
  const before = await page.locator('#table-parameters-vanthoff').innerText();
  await page.getByLabel('Minimise the error in').selectOption('x');
  await expect(page.locator('#table-parameters-vanthoff')).not.toHaveText(before);
  await page.getByLabel('Solubility is given as').selectOption('other');
  await expect(page.locator('#table-thermodynamics thead')).not.toContainText('ΔG');
});

test('keyboard only, and no sideways scrolling on a laptop or phone', async ({ page }) => {
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    if ((await page.evaluate(() => document.activeElement?.textContent)) === samples[1].button) break;
  }
  await page.keyboard.press('Enter');
  await expect(page.locator('#res')).toHaveText(/Suggested model/);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 760 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
});

test('policy, privacy note and links', async ({ page }) => {
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("default-src 'none'");
  expect(csp).toContain("connect-src 'self'");
  await expect(page.locator('footer')).toContainText('Your data never leaves the browser; we count page views only.');
  await expect(page.locator('footer a', { hasText: 'Give feedback' })).toHaveAttribute('href', /tally\.so\/r\/zEe4Lg\?tool=solubility-fit&version=\d/);
  await expect(page.locator('footer a', { hasText: 'Report a bug' })).toHaveAttribute('href', 'https://github.com/omri123/solubility-fit/issues');
});
