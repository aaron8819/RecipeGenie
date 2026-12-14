import { test, expect as base } from '@playwright/test'
import { integrationInputs } from './connection'
const { accounts } = integrationInputs(process.env)
const expect = base.configure({ timeout: 20000 })
test('read-only kitchen shows the signed-in owner across saved views', async ({
  page,
  context,
}) => {
  test.skip(!!process.env.RG_V2_WRITE_OWNERS, 'Requires read-only server')
  test.setTimeout(180000)
  await page.setViewportSize({ width: 360, height: 800 })
  const recipeIds = new Set<string>()
  for (const [index, account] of accounts.entries()) {
    await page.goto('/recipes')
    await page.getByLabel('Email').fill(account.email)
    await page.getByLabel('Password').fill(account.password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    const cards = page.locator('.card')
    await expect(cards.first()).toBeVisible()
    await expect(page.locator('.localBadge')).toContainText('Read only')
    await expect(page.getByRole('button', { name: /Add recipe/ })).toHaveCount(0)
    const ids = await cards.evaluateAll((nodes) => nodes.map((n) => n.id))
    if (index === 0) ids.forEach((id) => recipeIds.add(id))
    else expect(ids.every((id) => !recipeIds.has(id))).toBe(true)
    await page.getByRole('button', { name: 'Kitchen Journal' }).click()
    await expect(page.getByRole('group', { name: 'Cooking by week' })).toBeVisible()
    await page.keyboard.press('Escape')
    await cards.first().click()
    await expect(page.getByRole('heading', { name: 'Ingredients', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /Edit recipe|Mark made/ })).toHaveCount(0)
    await page.getByRole('link', { name: 'Meal planner' }).click()
    await expect(page.locator('.ap-meal').first()).toBeVisible()
    await expect(page.locator('.ap-saved details').first()).toBeVisible()
    await expect(
      page.locator('.plan-layout button,.plan-layout select,.plan-layout input')
    ).toHaveCount(0)
    await page.getByRole('link', { name: 'Shopping', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Pantry' })).toBeVisible()
    await expect(page.locator('.inventory section li').first()).toBeVisible()
    await expect(page.locator('#stock li').first()).toBeVisible()
    await expect(page.locator('.inventory [role=alert]')).toHaveCount(0)
    await expect(page.locator('.inventory button,.inventory input')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index === 0) {
      await page.getByRole('button', { name: 'Sign out' }).click()
      await expect(page.getByLabel('Email')).toBeVisible()
    } else await context.clearCookies()
    await page.goto('/recipes/shopping')
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page.locator('.inventory')).toHaveCount(0)
  }
})
