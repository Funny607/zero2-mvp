import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
  accounts,
  assertNoWorkspaceAlert,
  expect,
  login,
  navigate,
  temporaryPassword,
  test,
} from './fixtures';

const savedViewName = 'Batch 8F Browser View';
const managedUserName = 'Batch 8F Browser User';
const managedUserEmail = 'batch8f.browser@zero2.local';

async function optionValueStartingWith(select: Locator, text: string) {
  return select.locator('option').evaluateAll((options, prefix) => (
    options.find((option) => option.textContent?.trim().startsWith(prefix))?.getAttribute('value') ?? null
  ), text);
}

async function managedUserRow(page: Page) {
  await page.getByPlaceholder('Name or email').fill(managedUserEmail);
  return page.getByRole('row').filter({ hasText: managedUserEmail });
}

test.describe.configure({ mode: 'serial' });

test('PUBLIC_RUNTIME_AND_LOGIN', async ({ page, request }) => {
  const webHealth = await request.get('/web-health');
  expect(webHealth.ok()).toBe(true);
  const apiHealth = await request.get('/api/v1/health/live');
  expect(apiHealth.ok()).toBe(true);

  await login(page, accounts.admin);
  await expect(page.getByText('Live backend · permission controlled')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();
});

test('ADMIN_DASHBOARD_SUBJECT_EXPORT', async ({ page }) => {
  await login(page, accounts.admin);
  await expect(page.getByText('Total subjects', { exact: true })).toBeVisible();
  await navigate(page, 'Subjects');

  const rows = page.locator('table.monitoring-matrix tbody tr');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(0);

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export current results' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename().toLowerCase()).toMatch(/\.csv$/);
  expect(await download.failure()).toBeNull();

  await rows.first().locator('td').first().getByRole('button').click();
  await expect(page.getByRole('button', { name: 'Back to subjects' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Stage 1 monitoring' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Data provenance' }).click();
  await expect(page.getByRole('heading', { name: 'Clinical One field provenance' })).toBeVisible();
  await assertNoWorkspaceAlert(page);
});

test('ADMIN_SAVED_VIEW_LIFECYCLE', async ({ page }) => {
  await login(page, accounts.admin);
  await navigate(page, 'Subjects');
  const savedView = page.getByLabel('Saved personal view');

  const staleValue = await optionValueStartingWith(savedView, savedViewName);
  if (staleValue) {
    await savedView.selectOption(staleValue);
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('status')).toContainText(`Personal view “${savedViewName}” deleted.`);
  }

  await page.getByLabel('Overall status').selectOption('OVERDUE');
  await page.getByLabel('New saved view name').fill(savedViewName);
  await page.getByRole('button', { name: 'Save current view' }).click();
  await expect(page.getByRole('status')).toContainText(`Personal view “${savedViewName}” saved.`);

  const value = await optionValueStartingWith(savedView, savedViewName);
  expect(value).not.toBeNull();
  await savedView.selectOption(value!);
  await page.getByRole('button', { name: 'Apply view' }).click();
  await expect(page.getByRole('status')).toContainText(`Personal view “${savedViewName}” applied.`);

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export view' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename().toLowerCase()).toMatch(/\.csv$/);
  expect(await download.failure()).toBeNull();
  await expect(page.getByRole('status')).toContainText(`Personal view “${savedViewName}” exported.`);

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(`Personal view “${savedViewName}” deleted.`);
  await expect(savedView.locator('option', { hasText: savedViewName })).toHaveCount(0);
  await assertNoWorkspaceAlert(page);
});

test('ADMIN_CSV_IMPORT_DURABLE_JOB', async ({ page }) => {
  await login(page, accounts.admin);
  await navigate(page, 'Imports');
  const fixture = path.resolve(process.cwd(), 'samples', 'stage1-business-uat.csv');
  const uploadForm = page.locator('form.upload-form');
  await uploadForm.locator('input[type="file"][accept*="csv"]').setInputFiles(fixture);
  await expect(uploadForm.locator('strong')).toHaveText('stage1-business-uat.csv');

  const acceptedResponse = page.waitForResponse((response) => (
    response.request().method() === 'POST'
      && response.url().includes('/api/v1/import/baseline')
  ));
  await page.getByRole('button', { name: 'Submit import' }).click();
  expect((await acceptedResponse).status()).toBe(202);
  await expect(page.getByRole('status')).toContainText('CSV import completed successfully.', { timeout: 120_000 });
  await assertNoWorkspaceAlert(page);
});

test('ADMIN_LOCAL_USER_LIFECYCLE', async ({ page }) => {
  await login(page, accounts.admin);
  await navigate(page, 'User administration');
  let row = await managedUserRow(page);

  if (await row.count() === 0) {
    await page.getByRole('button', { name: 'Create user', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Create local user' });
    await dialog.getByLabel('Name').fill(managedUserName);
    await dialog.getByLabel('Email').fill(managedUserEmail);
    await dialog.getByLabel('Role').selectOption('READ_ONLY');
    const password = temporaryPassword();
    await dialog.getByLabel('Temporary password', { exact: true }).fill(password);
    await dialog.getByLabel('Confirm temporary password').fill(password);
    await dialog.getByRole('button', { name: 'Create user', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Local user created with a required password change.');
    row = await managedUserRow(page);
  }

  await expect(row).toHaveCount(1);
  if (await row.getByText('Inactive', { exact: true }).count()) {
    await row.getByRole('button', { name: /^Activate / }).click();
    await expect(page.getByRole('status')).toContainText('Local user activated.');
    row = await managedUserRow(page);
  }

  await row.getByRole('button', { name: /^Edit / }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit local user' });
  await editDialog.getByLabel('Name').fill(managedUserName);
  await editDialog.getByLabel('Role').selectOption('READ_ONLY');
  await editDialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status')).toContainText('Local user profile updated.');
  row = await managedUserRow(page);
  await expect(row).toContainText('Read Only');

  await row.getByRole('button', { name: /^Reset password for / }).click();
  const resetDialog = page.getByRole('dialog', { name: 'Reset local password' });
  const replacement = temporaryPassword();
  await resetDialog.getByLabel('Temporary password', { exact: true }).fill(replacement);
  await resetDialog.getByLabel('Confirm temporary password').fill(replacement);
  await resetDialog.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByRole('status')).toContainText('Temporary password set and existing sessions revoked.');
  row = await managedUserRow(page);
  await expect(row).toContainText('Change required');

  await row.getByRole('button', { name: /^Deactivate / }).click();
  await expect(page.getByRole('status')).toContainText('Local user deactivated.');
  row = await managedUserRow(page);
  await expect(row).toContainText('Inactive');
  await assertNoWorkspaceAlert(page);
});

test('CLINICAL_ONE_OPERATOR_CONTROLS', async ({ page }) => {
  await login(page, accounts.admin);
  await navigate(page, 'Synchronisation');
  await expect(page.getByText('Clinical One API is currently disabled')).toBeVisible();
  await expect(page.getByText('Safely Disabled', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Full synchronisation controls')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Incremental sync' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Full sync' })).toBeDisabled();
  await expect(page.getByLabel('Interval')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save and enable' })).toBeDisabled();
  await assertNoWorkspaceAlert(page);

  await navigate(page, 'System health');
  await expect(page.getByRole('heading', { name: 'Core services healthy; Clinical One safely disabled' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Application request metrics' })).toBeVisible();
  await expect(page.getByText('Requests in 5 minutes')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Application operational alerts' })).toBeVisible();
  await assertNoWorkspaceAlert(page);
});

test('NCC_MONITOR_ROLE_BOUNDARY', async ({ page }) => {
  await login(page, accounts.monitor);
  await expect(page.getByRole('button', { name: 'Subjects', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Synchronisation', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Imports', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'User administration', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Audit', exact: true })).toHaveCount(0);
  await navigate(page, 'Synchronisation');
  await expect(page.getByText('Clinical One API is currently disabled')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Incremental sync' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Full sync' })).toBeDisabled();
  await expect(page.getByLabel('Interval')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save and enable' })).toHaveCount(0);
  await assertNoWorkspaceAlert(page);
});

test('READ_ONLY_ROLE_BOUNDARY', async ({ page }) => {
  await login(page, accounts.readOnly);
  await expect(page.getByRole('button', { name: 'Subjects', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Synchronisation', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Imports', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'User administration', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Audit', exact: true })).toHaveCount(0);

  await navigate(page, 'Subjects');
  await expect(page.getByRole('button', { name: 'Export current results' })).toHaveCount(0);
  const firstRow = page.locator('table.monitoring-matrix tbody tr').first();
  await expect(firstRow).toBeVisible();
  await firstRow.locator('td').first().getByRole('button').click();
  await expect(page.getByRole('button', { name: 'NSC read only' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Update NSC' })).toHaveCount(0);
  await assertNoWorkspaceAlert(page);
});

test('RESPONSIVE_KEYBOARD_MODAL', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 900 });
  await login(page, accounts.admin);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('button', { name: 'User administration', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'User administration', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'User administration' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  const trigger = page.getByRole('button', { name: 'Create user', exact: true });
  await trigger.focus();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Create local user' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await assertNoWorkspaceAlert(page);
});
