import { expect, test as base, type Page } from '@playwright/test';

type RuntimeCounters = {
  pageErrors: number;
  consoleErrors: number;
  requestFailures: number;
  serverErrors: number;
};

export const test = base.extend<{ runtimeGuard: RuntimeCounters }>({
  runtimeGuard: [async ({ page }, use) => {
    const counters: RuntimeCounters = {
      pageErrors: 0,
      consoleErrors: 0,
      requestFailures: 0,
      serverErrors: 0,
    };
    page.on('pageerror', () => { counters.pageErrors += 1; });
    page.on('console', (message) => {
      if (message.type() === 'error') counters.consoleErrors += 1;
    });
    page.on('requestfailed', () => { counters.requestFailures += 1; });
    page.on('response', (response) => {
      if (response.status() >= 500) counters.serverErrors += 1;
    });

    await use(counters);

    expect(counters.pageErrors, 'UNHANDLED_PAGE_ERROR_FREE').toBe(0);
    expect(counters.consoleErrors, 'CONSOLE_ERROR_FREE').toBe(0);
    expect(counters.requestFailures, 'NETWORK_REQUEST_FAILURE_FREE').toBe(0);
    expect(counters.serverErrors, 'HTTP_5XX_FREE').toBe(0);
    expect(await page.locator('.workspace-alert').count(), 'WORKSPACE_ALERT_FREE').toBe(0);
  }, { auto: true }],
});

export { expect } from '@playwright/test';

export const accounts = Object.freeze({
  admin: process.env.ZERO2_BROWSER_ADMIN_EMAIL?.trim() || 'admin@zero2.local',
  monitor: process.env.ZERO2_BROWSER_MONITOR_EMAIL?.trim() || 'monitor@zero2.local',
  readOnly: process.env.ZERO2_BROWSER_READ_ONLY_EMAIL?.trim() || 'viewer@zero2.local',
});

function browserPassword() {
  return process.env.ZERO2_BROWSER_PASSWORD?.trim()
    || process.env.DEMO_USER_PASSWORD?.trim()
    || 'Password123!';
}

export async function login(page: Page, email: string) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(browserPassword());
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await assertNoWorkspaceAlert(page);
}

export async function navigate(page: Page, label: string) {
  await page.getByRole('button', { name: label, exact: true }).click();
  await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible();
  await assertNoWorkspaceAlert(page);
}

export async function assertNoWorkspaceAlert(page: Page) {
  await expect(page.locator('.workspace-alert'), 'WORKSPACE_ALERT_FREE').toHaveCount(0);
}

export function temporaryPassword() {
  const random = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`;
  return `B8f!${random}Aa7`;
}
