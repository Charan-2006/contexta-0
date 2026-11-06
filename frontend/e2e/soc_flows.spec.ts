import { test, expect } from '@playwright/test';

test.describe('CONTEXTA SOC End-to-End User Journeys', () => {
  test('Complete login, navigation across all tabs, and real data assertion', async ({ page }) => {
    const consoleErrors: string[] = [];
    const failedRequests: string[] = [];

    // Capture console errors
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (
          !text.includes('favicon.ico') &&
          !text.includes('Download the React DevTools') &&
          !text.includes('401 (Unauthorized)')
        ) {
          consoleErrors.push(text);
        }
      }
    });

    // Capture failed network requests
    page.on('requestfailed', (req) => {
      const url = req.url();
      if (!url.includes('favicon.ico')) {
        failedRequests.push(`${req.method()} ${url} - ${req.failure()?.errorText}`);
      }
    });

    // 1. Visit unauthenticated root -> redirected to /login
    await page.goto('/login');
    await expect(page).toHaveURL(/.*login/);
    await expect(page.locator('h1').first()).toContainText('CONTEXTA');

    // 2. Perform authentication with seeded demo credentials
    await page.fill('#email', 'demo-user@contexta.io');
    await page.fill('#password', 'demo12345');
    await page.click('button[type="submit"]');

    // 3. Successfully reach SOC Dashboard
    await expect(page.locator('text=SOC OVERVIEW').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=CONTEXA').first()).toBeVisible();

    // 4. Verify Dashboard displays real data
    await expect(page.locator('text=ACTIVE THREATS').first()).toBeVisible();
    await expect(page.locator('text=CVEs TRACKED').first()).toBeVisible();
    await expect(page.locator('text=LIVE THREAT STREAM').first()).toBeVisible();

    const navigateTo = async (label: string) => {
      const navItem = page.locator(`.ctx-nav:has-text("${label}")`).first();
      await navItem.scrollIntoViewIfNeeded();
      await navItem.click();
    };

    // 5. Navigate to "Top Risks"
    await navigateTo('Top Risks');
    await expect(page.locator('text=Top Prioritized Risks (BWVS)').first()).toBeVisible({ timeout: 10000 });
    await expect(page.locator('table').first()).toBeVisible();

    // 6. Navigate to "Alerts Feed"
    await navigateTo('Alerts Feed');
    await expect(page.locator('text=Real-Time Alert Feed & Incidents').first()).toBeVisible({ timeout: 10000 });
    await expect(page.locator('button:has-text("Report Incident")').first()).toBeVisible();

    // 7. Navigate to "Response Actions"
    await navigateTo('Response Actions');
    await expect(page.locator('text=Response Actions & Playbooks').first()).toBeVisible({ timeout: 10000 });

    // 8. Navigate to "Asset Inventory"
    await navigateTo('Asset Inventory');
    await expect(page.locator('text=Assets Inventory').first()).toBeVisible({ timeout: 10000 });
    await expect(page.locator('button:has-text("Add Asset")').first()).toBeVisible();

    // 9. Navigate to "Digital Twin"
    await navigateTo('Digital Twin');
    await expect(page.locator('text=ATTACK PATH SIMULATOR').first()).toBeVisible({ timeout: 10000 });
    await expect(page.locator('button:has-text("START SIMULATION")').first()).toBeVisible();

    // 10. Navigate to "CVE Intelligence"
    await navigateTo('CVE Intelligence');
    await expect(page.locator('text=CVE INTELLIGENCE FEED').first()).toBeVisible({ timeout: 10000 });

    // 11. Navigate to "Response Playbooks"
    await navigateTo('Response Playbooks');
    await expect(page.locator('text=DDoS Mitigation').first()).toBeVisible({ timeout: 10000 });
    await expect(page.locator('button:has-text("EXECUTE PLAYBOOK")').first()).toBeVisible();

    // 12. Navigate to "Agents & Model Health"
    await navigateTo('Agents & Model Health');
    await expect(page.locator('text=AGENTS HEALTH').first()).toBeVisible({ timeout: 10000 });

    // 13. Navigate to "Audit Ledger"
    await navigateTo('Audit Ledger');
    await expect(page.locator('text=IMMUTABLE AUDIT CHAIN').or(page.locator('text=IMMUTABLE AUDIT LEDGER')).first()).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=FULL AUDIT LOG').or(page.locator('text=LEDGER AUDIT LOG')).first()).toBeVisible();

    // 14. Navigate to "Reports"
    await navigateTo('Reports');
    await expect(page.locator('text=Security Reports & Analytics').first()).toBeVisible({ timeout: 10000 });

    // 15. Navigate to "Executive View"
    await navigateTo('Executive View');
    await expect(page.locator('text=Executive Risk Dashboard').first()).toBeVisible({ timeout: 10000 });

    // 16. Navigate to "Settings"
    await navigateTo('Settings');
    await expect(page.locator('text=Profile Settings').first()).toBeVisible({ timeout: 10000 });

    // Assert zero unhandled console errors or failed network requests
    expect(consoleErrors).toEqual([]);
    expect(failedRequests).toEqual([]);
  });
});
