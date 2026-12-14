import { test, expect } from '@playwright/test'
test.use({ timezoneId: 'America/Chicago' })
test('on-demand journal, week selection, missing recipe and keyboard return', async ({
  page,
}, info) => {
  const calls: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/recipes/journal?')) calls.push(r.method())
  })
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/recipes')
  await page.waitForLoadState('networkidle')
  expect(calls).toEqual([])
  const open = page.getByRole('button', { name: 'Kitchen Journal', exact: true })
  await open.click()
  const modal = page.getByRole('dialog')
  const bars = modal.getByRole('button', { name: /Week of/ })
  await expect(bars).toHaveCount(7)
  await expect(bars.last()).toHaveAttribute('aria-pressed', 'true')
  await expect(modal.getByRole('link')).toHaveCount(2)
  await expect(modal.locator('.journal-total b')).toHaveText('22')
  if (process.env.RG_CAPTURE && info.project.name === 'chromium')
    await page.screenshot({ path: process.env.RG_CAPTURE + '/journal-phone.png' })
  await bars.nth(1).focus()
  await page.keyboard.press('Enter')
  await expect(bars.nth(1)).toBeFocused()
  await expect(modal.getByText('No meals recorded this week.')).toBeVisible()
  await bars.nth(5).click()
  await expect(modal.getByRole('link')).toHaveCount(3)
  await expect(modal.getByText('Recipe unavailable')).toBeVisible()
  await expect(modal.getByRole('listitem')).toHaveCount(4)
  for (const [width, height] of [
    [320, 640],
    [568, 320],
    [768, 1024],
    [1366, 920],
  ]) {
    await page.setViewportSize({ width, height })
    expect(await modal.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  }
  if (process.env.RG_CAPTURE && info.project.name === 'chromium')
    await page.screenshot({ path: process.env.RG_CAPTURE + '/journal-desktop.png' })
  await page.keyboard.press('Escape')
  await expect(open).toBeFocused()
  await open.click()
  await modal.getByRole('link', { name: /Lemon Herb Salmon/ }).click()
  await expect(page.getByRole('heading', { name: 'Ingredients' })).toBeVisible()
  expect(calls.every((c) => c === 'GET')).toBe(true)
})
test('separate history and title retries preserve truthful totals', async ({ page }) => {
  await page.route('**/recipes/journal?read=events*', (route) => route.fulfill({ status: 503 }), {
    times: 1,
  })
  // A development Strict Mode remount may cancel the first title request.
  const titles = '**/recipes/journal?read=titles*'
  await page.route(titles, (route) => route.fulfill({ status: 503 }))
  await page.goto('/recipes')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Kitchen Journal', exact: true }).click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByText(/load cooking history/)).toBeVisible()
  await expect(modal.locator('.journal-total')).toHaveCount(0)
  await modal.getByText('Retry').click()
  await expect(modal.getByText(/load recipe titles/)).toBeVisible()
  await page.unroute(titles)
  await expect(modal.locator('.journal-total b')).toHaveText('22')
  await modal.getByText('Retry').click()
  await expect(modal.getByRole('link')).toHaveCount(2)
})

test('recomputes the window at local midnight across a week boundary', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-03-08T23:55:00-05:00') })
  await page.goto('/recipes')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Kitchen Journal', exact: true }).click()
  const current = page.getByRole('button', { pressed: true, name: /Week of/ })
  await expect(current).toHaveAccessibleName(/Mar 2, 2026/)
  await page.clock.fastForward(301000)
  await expect(current).toHaveAccessibleName(/Mar 9, 2026/)
})
