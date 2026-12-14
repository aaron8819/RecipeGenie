import { test, expect } from '@playwright/test'
const salmon = '/recipes/00000000-0000-4000-8000-000000000004'
test('phone search, prep and return', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 650 })
  const issues: string[] = []
  page.on('pageerror', (e) => issues.push(e.message))
  page.on('request', (r) => {
    if (!r.url().startsWith(baseURL + '/') || r.method() !== 'GET') issues.push(r.url())
  })
  const response = await page.goto('/recipes')
  const policy = response!.headers()['content-security-policy']
  expect(policy).toContain('nonce-')
  expect((await page.request.get('/recipes')).headers()['content-security-policy']).not.toEqual(
    policy
  )
  expect(await response!.text()).not.toContain('Save a little lemon zest')
  await page.waitForLoadState('networkidle')
  const input = page.getByRole('searchbox')
  await input.fill('lemon')
  await input.press('Enter')
  await expect(page).toHaveURL(/q=lemon/)
  await page.getByText('Quick', { exact: true }).click()
  await expect(page).toHaveURL(/tags=Quick/)
  const card = page.getByRole('link', { name: /Lemon Herb Salmon/ })
  await card.focus()
  const top = await page.evaluate(() => window.scrollY)
  await page.keyboard.press('Enter')
  await expect(page.locator('h1')).toHaveText('Lemon Herb Salmon')
  const salts = page.getByRole('checkbox', { name: /Sea salt/ })
  await salts.first().check()
  await expect(salts.last()).not.toBeChecked()
  await page.getByLabel('Decrease yield').click()
  await expect(page.getByText('⅜ tsp')).toHaveCount(2)
  await expect(salts.first()).not.toBeChecked()
  for (let i = 0; i < 4; i++) await page.getByLabel('Increase yield').click()
  await expect(page.getByText('⅞ tsp')).toHaveCount(2)
  await page.getByText('Reset').click()
  await expect(page.getByText('½ tsp')).toHaveCount(2)
  await page.getByText('Back to recipes').click()
  await expect(card).toBeFocused()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(top, 0)
  await expect(input).toHaveValue('lemon')
  expect(issues).toEqual([])
})
test('direct entry, missing recipe, empty search and view options', async ({ page }) => {
  await page.goto(salmon)
  await page.reload()
  await page.getByText('Back to recipes').click()
  await expect(page.locator('.card')).toHaveCount(10)
  await page.getByLabel('list view').click()
  await expect(page.locator('.collection.list')).toBeVisible()
  await page.getByText('Favorites', { exact: true }).click()
  await expect(page.locator('.card')).toHaveCount(4)
  await page.getByLabel('Sort recipes').selectOption('name')
  await expect(page).toHaveURL(/sort=name/)
  await page.getByLabel('Category').selectOption('Soup')
  await expect(page.locator('.card')).toHaveCount(1)
  await page.goto('/recipes?q=zzz')
  await page.locator('.empty a').click()
  await expect(page.locator('.card')).toHaveCount(10)
  await page.goto(salmon.slice(0, -2) + '99')
  await expect(page.getByText('Recipe unavailable')).toBeVisible()
})
test('layouts and failed photo recovery', async ({ page }, info) => {
  for (const [width, height] of [
    [1366, 950],
    [768, 1024],
    [568, 320],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height })
    for (const path of ['/recipes', salmon]) {
      await page.goto(path)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width
      )
      if (process.env.RG_CAPTURE && info.project.name === 'chromium')
        await page.screenshot({
          path: process.env.RG_CAPTURE + '/' + width + (path === salmon ? '-detail' : '') + '.png',
        })
    }
  }
  await page.route('**/dinners.png', (route) => route.abort())
  await page.goto('/recipes')
  await expect(page.locator('.photo svg').first()).toBeVisible()
  await expect(page.locator('.card .photo').last().locator('span')).toHaveCount(0)
})

// Corrupt one detail response in the browser only. Retry must load fresh data.
test('recovers from a malformed ingredient without losing the URL', async ({ page }) => {
  await page.goto('/recipes?q=salmon')
  await page.waitForLoadState('networkidle')
  await page.route(
    '**' + salmon + '?*',
    async (route) => {
      const response = await route.fetch()
      const text = await response.text()
      const body = text.replaceAll('"amount":"½"', '"amount":"1/0"')
      await route.fulfill({ response, body })
    },
    { times: 1 }
  )
  await page.locator('.card').click()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('heading', { name: 'Ingredients' })).toBeVisible()
  await expect(page).toHaveURL(/q=salmon/)
})

test.describe('following the method', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true })

  test('move the active step without losing prep progress', async ({ page }) => {
    await page.goto(salmon)
    await page.waitForLoadState('networkidle')
    const ingredient = page.getByRole('checkbox').first()
    await ingredient.check()
    const steps = page.locator('.method-step')
    const ink = await steps.first().evaluate((el) => getComputedStyle(el).color)
    await steps.first().tap()
    await expect(steps.first()).toHaveCSS('color', ink)
    await expect(steps.first()).toHaveAttribute('aria-pressed', 'true')
    await steps.nth(1).tap()
    await expect(steps.first()).toHaveAttribute('aria-pressed', 'false')
    await expect(steps.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await steps.nth(1).press('Enter')
    await expect(steps.nth(1)).toHaveAttribute('aria-pressed', 'false')
    await expect(ingredient).toBeChecked()
  })
})
