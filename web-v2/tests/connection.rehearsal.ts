import { test, expect as base, type Page } from '@playwright/test'
const expect = base.configure({ timeout: 12000 })
async function login(page: Page, scenario: string, password = 'test-only') {
  await page.goto('/recipes')
  await page.getByLabel('Email').fill(scenario + '@example.test')
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}
test('sign-in failure, outage and wrong owner never create a session', async ({
  page,
  context,
}) => {
  for (const [scenario, password, message] of [
    ['owner', 'wrong', 'Check'],
    ['offline', 'test-only', 'unavailable'],
    ['foreign', 'test-only', 'Check'],
  ]) {
    await login(page, scenario, password)
    await expect(page.locator('form').getByRole('alert')).toContainText(message)
    expect((await context.cookies()).some((c) => c.name === 'rg-v2-local')).toBe(false)
    await expect(page.locator('.card')).toHaveCount(0)
  }
  await login(page, 'owner')
  await expect(page.locator('.card')).toContainText('Orchard pie')
})
test('reads all kitchen views without exposing credentials or edit controls', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page, 'owner')
  const card = page.locator('.card')
  await expect(card).toContainText('Orchard pie')
  const session = (await context.cookies()).find((c) => c.name === 'rg-v2-local')
  expect(session?.httpOnly).toBe(true)
  expect(session?.value).toMatch(/^[a-f0-9-]{36}$/)
  expect(await page.content()).not.toMatch(/sb_publishable_|Bearer |test\.eyJ/)
  await expect(page.getByRole('button', { name: /Add recipe/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Kitchen Journal' }).click()
  await expect(page.getByRole('dialog').getByRole('link')).toContainText('Orchard pie')
  await page.keyboard.press('Escape')
  await card.click()
  await expect(page.getByText('Serve warm')).toBeVisible()
  await expect(page.getByRole('button', { name: /Edit recipe|Mark made/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'Meal planner' }).click()
  await expect(page.locator('.ap-meal')).toContainText('Orchard pie')
  await expect(page.locator('.ap-saved')).toContainText('Orchard week')
  await expect(page.getByText('Mark cooked')).toHaveCount(0)
  await page.getByRole('link', { name: 'Shopping', exact: true }).click()
  await expect(page.locator('.inventory')).toContainText('Apples')
  await expect(page.locator('#stock')).toContainText('Cinnamon')
  await expect(page.locator('.inventory button,.inventory input')).toHaveCount(0)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Email')).toBeVisible()
  await page.goBack()
  await expect(page.getByLabel('Email')).toBeVisible()
  await expect(page.locator('.inventory')).toHaveCount(0)
})
test('a temporary read failure recovers with Retry', async ({ page }) => {
  await login(page, 'retry')
  await expect(page.locator('.card')).toHaveCount(0)
  await page.getByRole('button', { name: 'Retry' }).click({ timeout: 15000 })
  await expect(page.locator('.card')).toContainText('Orchard pie')
})
for (const scenario of ['short', 'revoked']) {
  test(scenario + ' session returns to sign-in and allows a fresh login', async ({ page }) => {
    await login(page, scenario)
    await expect(page.locator('.card')).toContainText('Orchard pie')
    if (scenario === 'revoked') await page.reload()
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page.locator('.card')).toHaveCount(0)
    await login(page, 'owner')
    await expect(page.locator('.card')).toContainText('Orchard pie')
  })
}
