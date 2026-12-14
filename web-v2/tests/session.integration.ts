import { test, expect as base } from '@playwright/test'
import { integrationInputs } from './connection'
const { accounts } = integrationInputs(process.env)
const expect = base.configure({ timeout: 20000 })
test('logout locks another tab, invalidates its cookie and isolates the next account', async ({
  page,
  context,
}) => {
  test.skip(!!process.env.RG_V2_WRITE_OWNERS, 'Read-only pilot only')
  test.setTimeout(150000)
  async function login(index: number) {
    await page.getByLabel('Email').fill(accounts[index].email)
    await page.getByLabel('Password').fill(accounts[index].password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.locator('.card').first()).toBeVisible()
  }
  await page.goto('/recipes')
  await login(0)
  const recipe = await page.locator('.card').first().getAttribute('id')
  const saved = (await context.cookies()).find((c) => c.name === 'rg-v2-local')
  if (!saved || !recipe) throw Error('Missing session fixture')
  const tab = await context.newPage()
  await tab.goto('/recipes')
  await expect(tab.locator('.card').first()).toBeVisible()
  await page.bringToFront()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Email')).toBeVisible()
  await tab.bringToFront()
  await expect(tab.getByLabel('Email')).toBeVisible()
  await expect(tab.locator('.card')).toHaveCount(0)
  await context.addCookies([saved])
  const status = await context.request.get('/recipes/session')
  expect(status.status()).toBe(401)
  expect(status.headers()['cache-control']).toContain('no-store')
  await tab.goto('/recipes/' + recipe)
  await expect(tab.getByLabel('Email')).toBeVisible()
  await page.bringToFront()
  await login(1)
  await expect(page.locator('.card[id="' + recipe + '"]')).toHaveCount(0)
  await context.clearCookies()
  await expect(page.getByLabel('Email')).toBeVisible()
  await expect(page.locator('.card')).toHaveCount(0)
})
