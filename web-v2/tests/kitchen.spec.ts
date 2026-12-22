import { test, expect } from '@playwright/test'
test('read-only kitchen connects meal, saved purchases, pantry and journal', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90000)
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' || !r.url().startsWith(baseURL + '/')) writes.push(r.method())
  })
  await page.addInitScript(() => {
    localStorage.setItem('sample-sentinel', 'unchanged')
  })
  await page.setViewportSize({ width: 390, height: 844 })
  const response = await page.goto('/kitchen')
  expect(response?.headers()['content-security-policy']).toContain('nonce-')
  const main = page.getByRole('main')
  const nav = page.getByRole('navigation', { name: 'Kitchen preview' })
  const open = async (view: string) => {
    await nav.getByRole('link', { name: view, exact: true }).click()
    await expect(nav.locator('[aria-current=page]')).toHaveText(view)
  }
  await expect(main.getByText('6 to buy')).toBeVisible()
  await main.getByRole('link', { name: /Tonight/ }).click()
  await expect(main.getByRole('heading', { name: 'Lemon Herb Salmon' })).toBeVisible()
  await main.getByRole('link', { name: 'Purchased' }).click()
  await expect(main.getByText('4 tbsp')).toHaveCount(2)
  await main.getByText('Buy this trip').click()
  await expect(main.getByRole('heading', { name: 'On hand' })).toBeVisible()
  await open('Journal')
  await main.getByText('Tomato Basil Soup').click()
  await expect(main.getByText(/Last cooked Mon, Dec 28/)).toBeVisible()
  await open('Planner')
  await expect(main.getByText('Unscheduled')).toBeVisible()
  await expect(main.getByText('Sesame Tofu Bowls')).toBeVisible()
  await open('Recipes')
  await expect(main.getByText('Greek Chickpea Salad')).toBeVisible()
  await open('Today')
  await expect(main.getByText('6 to buy')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({
    'sample-sentinel': 'unchanged',
  })
  expect(writes).toEqual([])
  await page.getByRole('link', { name: 'Exit preview' }).click()
  await expect(page.getByRole('navigation', { name: 'Kitchen', exact: true })).toBeVisible()
})
