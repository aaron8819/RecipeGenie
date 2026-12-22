import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({ viewport: { width: 320, height: 640 }, hasTouch: true })

test('pilot note saves locally and disappears on close', async ({ page }) => {
  await page.goto('/recipes')
  await page.waitForLoadState('networkidle')
  const open = page.getByRole('button', { name: 'Feedback', exact: true })
  await open.tap()
  const modal = page.getByRole('dialog', { name: 'Pilot feedback' })
  const note = modal.getByRole('textbox')
  const save = modal.getByRole('button', { name: 'Save as text' })
  await expect(save).toBeDisabled()
  await note.fill('Shopping → Add to pantry')
  expect(await modal.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  const download = page.waitForEvent('download')
  await save.tap()
  expect(await readFile(await (await download).path(), 'utf8')).toBe('Shopping → Add to pantry')
  await modal.getByRole('button', { name: 'Close feedback' }).tap()
  await open.tap()
  await expect(note).toHaveValue('')
})
