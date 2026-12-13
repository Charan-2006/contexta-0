import { test, expect } from '@playwright/test';

/**
 * Login plus every sidebar view, against a running stack (BASE_URL, default :3000).
 * No account is seeded: pass E2E_EMAIL and E2E_PASSWORD of an existing user.
 */
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;

const VIEWS = [
  'SOC Overview',
  'Top Risks',
  'Alerts Feed',
  'Response Actions',
  'Asset Inventory',
  'Sentinel AI',
  'BWVS Scoring',
  'Digital Twin',
  'CVE Intelligence',
  'Response Playbooks',
  'Agents & Model Health',
  'Audit Ledger',
  'Reports',
  'Executive View',
  'Settings',
];

test.describe('CONTEXTA SOC End-to-End User Journeys', () => {
  test.skip(!EMAIL || !PASSWORD, 'Set E2E_EMAIL and E2E_PASSWORD to an existing account');

  test('login and all 15 views render without console errors or failed requests', async ({ page }) => {
    test.setTimeout(180_000);
    const problems: string[] = [];
    let view = 'login';

    page.on('console', (msg) => {
      if (msg.type() === 'error') problems.push(`${view}: console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => problems.push(`${view}: page error: ${err.message}`));
    page.on('requestfailed', (req) => {
      problems.push(`${view}: ${req.method()} ${req.url()} - ${req.failure()?.errorText}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) problems.push(`${view}: HTTP ${res.status()} ${res.url()}`);
    });

    await page.goto('/login');
    await expect(page.locator('h1').first()).toContainText('CONTEXTA');
    await page.fill('#email', EMAIL!);
    await page.fill('#password', PASSWORD!);
    await page.click('button[type="submit"]');

    const items = page.locator('nav button.ctx-nav');
    await expect(items.first()).toBeVisible({ timeout: 30_000 });
    await expect(items).toHaveCount(VIEWS.length);

    for (view of VIEWS) {
      await items.filter({ hasText: view }).first().click();
      await page.waitForLoadState('networkidle');
      await expect(page.locator('body')).not.toContainText(/\[object Object\]|\bNaN\b|Invalid Date/);
    }

    // A destructive playbook must not leave the browser without a target.
    view = 'Response Playbooks';
    await items.filter({ hasText: view }).first().click();
    const card = page.locator('.ctx-card-hover', { hasText: 'Block Malicious IP' }).last();
    await card.locator('button[type="submit"]').click();
    await expect(card.getByTestId('dispatch-outcome')).toContainText('Enter a target');

    expect(problems).toEqual([]);
  });

  test('a wrong password is rejected with a visible message', async ({ page }) => {
    await page.goto('/login');
    await page.fill('#email', EMAIL!);
    await page.fill('#password', 'definitely-not-the-password');
    await page.click('button[type="submit"]');
    await expect(page.getByText(/incorrect email or password/i).first()).toBeVisible();
    await expect(page).toHaveURL(/login/);
  });
});
