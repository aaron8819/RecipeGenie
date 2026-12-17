import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { test as base, expect, type Page, type Locator } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import {
  E2E_AUTH_DIR,
  E2E_CONFIG,
  TEST_USER,
  assertRecipeGenieAppShell,
  assertStorageStateContainsNoCredentials,
  createStorageStatePaths,
  dismissOnboardingModal,
  ensureDirectory,
  isRecipeGenieAppShellVisible,
  removeRuntimeAuthFiles,
  signInToRecipeGenie,
  waitForRecipeGenieSurface,
  writeStorageMetadata,
} from './e2e-env'

export { TEST_USER }

/**
 * Sample recipe data for tests
 */
export const SAMPLE_RECIPE = {
  name: 'Test Chicken Stir Fry',
  category: 'Chicken',
  servings: 4,
  ingredients: [
    { amount: '1', unit: 'lb', item: 'chicken breast', modifier: 'cubed' },
    { amount: '2', unit: 'cups', item: 'broccoli', modifier: 'chopped' },
    { amount: '3', unit: 'tbsp', item: 'soy sauce', modifier: '' },
  ],
  instructions:
    'Heat oil in a wok. Add chicken and cook until browned. Add vegetables and stir-fry for 5 minutes. Add soy sauce and serve.',
  tags: ['quick', 'healthy'],
}

/**
 * Viewport sizes for responsive testing
 */
export const VIEWPORTS = {
  mobile: { width: 375, height: 812 },
  mobileSmall: { width: 320, height: 568 },
  mobileLarge: { width: 414, height: 896 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1024, height: 768 },
  desktopLarge: { width: 1440, height: 900 },
}

function hasSupabaseEnvVar(key: string): boolean {
  if (process.env[key]) return true

  const candidateFiles = ['.env.local', '.env']
  for (const file of candidateFiles) {
    const filePath = path.resolve(process.cwd(), file)
    if (!fs.existsSync(filePath)) continue

    const contents = fs.readFileSync(filePath, 'utf8')
    const lineRegex = new RegExp(`^\\s*${key}\\s*=\\s*.+$`, 'm')
    if (lineRegex.test(contents)) return true
  }

  return false
}

function assertE2EEnv() {
  const missing: string[] = []

  if (!hasSupabaseEnvVar('NEXT_PUBLIC_SUPABASE_URL')) {
    missing.push('NEXT_PUBLIC_SUPABASE_URL')
  }

  if (!hasSupabaseEnvVar('NEXT_PUBLIC_SUPABASE_ANON_KEY')) {
    missing.push('NEXT_PUBLIC_SUPABASE_ANON_KEY')
  }

  if (missing.length > 0) {
    throw new Error(
      `E2E smoke preflight failed. Missing required configuration: ${missing.join(', ')}`,
    )
  }
}

/**
 * Custom test fixture with helper methods
 */
export interface RecipeGenieFixtures {
  /** Set up authenticated session - navigates to app (already logged in via worker auth state) */
  setupAuth: () => Promise<void>
  /** Sign out of the current session */
  signOut: () => Promise<void>
  /** Navigate to a primary application route */
  navigateToRoute: (route: 'planner' | 'recipes' | 'shopping' | 'pantry') => Promise<void>
  /** Add a recipe via the UI */
  addRecipe: (recipe: typeof SAMPLE_RECIPE) => Promise<void>
  /** Wait for the app to be fully loaded */
  waitForAppLoad: () => Promise<void>
  /** Get the active primary route name */
  getActiveRoute: () => Promise<string | null>
  /** Check if on mobile viewport */
  isMobileViewport: () => Promise<boolean>
}

/**
 * Extended test with custom fixtures
 */
export const test = base.extend<RecipeGenieFixtures>({
  storageState: async ({ browser }, use, testInfo) => {
    assertE2EEnv()
    ensureDirectory(E2E_AUTH_DIR)
    const { statePath, metadataPath } = createStorageStatePaths(testInfo.testId)
    const authContext = await browser.newContext({ baseURL: E2E_CONFIG.baseURL })
    const authPage = await authContext.newPage()

    try {
      await signInToRecipeGenie(authPage)
      await dismissOnboardingModal(authPage)
      await authContext.storageState({ path: statePath })
      assertStorageStateContainsNoCredentials(statePath, E2E_CONFIG)
      writeStorageMetadata(metadataPath, E2E_CONFIG)
      await authContext.close()
    } catch (error) {
      await authContext.close().catch(() => undefined)
      removeRuntimeAuthFiles(statePath, metadataPath)
      const safeReason =
        error instanceof Error && error.message.startsWith('Recipe Genie')
          ? error.message
          : 'Recipe Genie authentication failed at an unknown stage'
      throw new Error(`Failed to establish isolated runtime authentication state: ${safeReason}`)
    }

    try {
      await use(statePath)
    } finally {
      removeRuntimeAuthFiles(statePath, metadataPath)
    }
  },

  setupAuth: async ({ page }, use) => {
    const setup = async () => {
      await page.goto('/')
      const initialState = await waitForRecipeGenieSurface(page, 45000)

      if (initialState === 'app') {
        await assertRecipeGenieAppShell(page, 45000)
        await dismissOnboardingModal(page)
        return
      }

      if (initialState === 'auth') throw new Error('Runtime authentication state was not accepted')
    }

    await use(setup)
  },

  signOut: async ({ page }, use) => {
    const signOut = async () => {
      const signOutButton = page.getByRole('button', { name: /sign out|exit/i })
      if (await signOutButton.isVisible()) {
        await signOutButton.click()
        await page.waitForSelector('form', { state: 'visible' })
      }
    }

    await use(signOut)
  },

  navigateToRoute: async ({ page }, use) => {
    const navigateToRoute = async (route: 'planner' | 'recipes' | 'shopping' | 'pantry') => {
      const viewport = page.viewportSize()
      const isMobile = viewport && viewport.width < 768

      const routeNames: Record<string, string> = {
        planner: 'Planner',
        recipes: 'Recipes',
        shopping: 'Shopping',
        pantry: 'Pantry',
      }
      const routeName = routeNames[route] || route

      if (isMobile) {
        let navLink = page
          .locator('nav.fixed.bottom-0')
          .getByRole('link', { name: new RegExp(routeName, 'i') })

        if (!(await navLink.isVisible().catch(() => false))) {
          navLink = page
            .locator('nav')
            .last()
            .getByRole('link', { name: new RegExp(routeName, 'i') })
        }

        await navLink.click()
      } else {
        const navLink = page
          .getByRole('navigation')
          .getByRole('link', { name: new RegExp(`^${routeName}$`, 'i') })
          .first()
        await expect(navLink).toBeVisible()
        await navLink.click()
      }

      await expect(page).toHaveURL(new RegExp(`/${route}(?:\\?|$)`))
      await expect(page.locator(`[data-app-screen="${route}"]`)).toHaveCount(1)
    }

    await use(navigateToRoute)
  },

  addRecipe: async ({ page }, use) => {
    const addRecipe = async (recipe: typeof SAMPLE_RECIPE) => {
      const dialog = page.locator('[role="dialog"]')

      await page
        .getByRole('button', { name: /add recipe/i })
        .first()
        .click()
      await dialog.waitFor({ state: 'visible', timeout: 5000 })
      await dialog.getByRole('tab', { name: 'Manual', exact: true }).click()

      const uniqueName = `${recipe.name} ${Date.now()}`
      const nameInput = dialog.locator('#name-add, #name-edit').first()
      await nameInput.waitFor({ state: 'visible', timeout: 5000 })
      await nameInput.fill(uniqueName)

      const categoryTrigger = dialog.getByRole('combobox').first()
      await categoryTrigger.waitFor({ state: 'visible', timeout: 5000 })
      await categoryTrigger.click()
      await page.waitForTimeout(300)

      let categoryOption = page.getByRole('option', {
        name: new RegExp(`^${recipe.category}$`, 'i'),
      })
      let optionVisible = await categoryOption.isVisible().catch(() => false)

      if (!optionVisible) {
        categoryOption = page
          .getByRole('option', { name: new RegExp(recipe.category, 'i') })
          .first()
        optionVisible = await categoryOption.isVisible().catch(() => false)
      }

      if (!optionVisible) {
        console.log(`Category "${recipe.category}" not found, selecting first available`)
        categoryOption = page.getByRole('option').first()
      }

      await categoryOption.waitFor({ state: 'visible', timeout: 5000 })
      await categoryOption.click()
      await page.waitForTimeout(200)

      const servingsInput = dialog.locator('input[type="number"]').first()
      if (await servingsInput.isVisible().catch(() => false)) {
        await servingsInput.clear()
        await servingsInput.fill(recipe.servings.toString())
      }

      for (let i = 0; i < recipe.ingredients.length; i++) {
        const ingredient = recipe.ingredients[i]

        if (i > 0) {
          const addBtn = dialog
            .locator('button')
            .filter({ hasText: /add row|add ingredient/i })
            .first()
          if (await addBtn.isVisible().catch(() => false)) {
            await addBtn.click()
            await page.waitForTimeout(200)
          }
        }

        const amountInputs = dialog.locator('input[placeholder="Amt"]')
        const itemInputs = dialog.locator('input[placeholder="Ingredient"]')

        const amountInput = amountInputs.last()
        const itemInput = itemInputs.last()

        if (await amountInput.isVisible().catch(() => false)) {
          await amountInput.scrollIntoViewIfNeeded()
          await amountInput.fill(ingredient.amount)
        }

        if (await itemInput.isVisible().catch(() => false)) {
          await itemInput.fill(ingredient.item)
        }
      }

      const instructionsTextarea = dialog.locator('textarea').first()
      if (await instructionsTextarea.isVisible().catch(() => false)) {
        await instructionsTextarea.scrollIntoViewIfNeeded()
        await instructionsTextarea.fill(recipe.instructions)
      }

      await reviewCreatedRecipe(page)
      await saveReviewedRecipe(page)
    }

    await use(addRecipe)
  },

  waitForAppLoad: async ({ page }, use) => {
    const waitForAppLoad = async () => {
      const surface = await waitForRecipeGenieSurface(page, 45000)
      if (surface !== 'app' || !(await isRecipeGenieAppShellVisible(page))) {
        throw new Error(`Recipe Genie app shell was not ready. URL=${page.url()}`)
      }
    }

    await use(waitForAppLoad)
  },

  getActiveRoute: async ({ page }, use) => {
    const getActiveRoute = async () => {
      const viewport = page.viewportSize()
      const isMobile = viewport && viewport.width < 768

      if (isMobile) {
        const activeLink = page.locator('nav.fixed.bottom-0 a[aria-current="page"]')
        const text = await activeLink.textContent()
        return text?.toLowerCase() || null
      }

      const activeLink = page.locator('header a[aria-current="page"]')
      const text = await activeLink.textContent()
      return text?.toLowerCase() || null
    }

    await use(getActiveRoute)
  },

  isMobileViewport: async ({ page }, use) => {
    const isMobileViewport = async () => {
      const viewport = page.viewportSize()
      return viewport ? viewport.width < 768 : false
    }

    await use(isMobileViewport)
  },
})

export { expect }

/**
 * Helper to check for accessibility violations using axe-core
 */
export async function checkAccessibility(
  page: Page,
  options?: {
    exclude?: string[]
    include?: string[]
  },
) {
  const builder = new AxeBuilder({ page }).withRules(['color-contrast'])

  for (const selector of options?.include || []) {
    builder.include(selector)
  }

  for (const selector of options?.exclude || []) {
    builder.exclude(selector)
  }

  return builder.analyze()
}

/**
 * Helper to measure touch target sizes
 */
export async function measureTouchTarget(
  locator: Locator,
): Promise<{ width: number; height: number }> {
  const box = await locator.boundingBox()
  if (!box) {
    throw new Error('Element not visible')
  }
  return { width: box.width, height: box.height }
}

export async function reviewCreatedRecipe(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog')
  const review = dialog.getByRole('button', { name: 'Review recipe', exact: true })
  await expect(review).toBeEnabled()
  await review.click()
  await expect(
    dialog.getByRole('heading', { name: 'Review your recipe', exact: true }),
  ).toBeVisible()
}

export async function saveReviewedRecipe(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog')
  const save = dialog.getByRole('button', { name: 'Save Recipe', exact: true })
  await expect(save).toBeEnabled()
  await save.click()
  await expect(dialog).toHaveCount(0)
}

export async function submitShoppingReview(
  page: Page,
  restoreFixtureDefaults = false,
): Promise<void> {
  const review = page.getByRole('dialog')
  await expect(review).toBeVisible()
  const submit = review.getByRole('button', { name: /^(?:Add|Update) \d+ ingredients?$/ })
  await expect(submit).toBeEnabled()
  const response = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith('/api/shopping') &&
      candidate.request().method() === 'POST' &&
      candidate.request().postDataJSON()?.phase === 'execute',
  )
  await submit.click()
  const result = await response
  expect(result.ok()).toBe(true)
  const receipt = await result.json()
  expect(receipt.status).toMatch(/^(Applied|Unchanged)$/)
  expect(receipt.receipt).toMatchObject({ outcome: receipt.status, revision: expect.any(Number) })
  await expect(review).toHaveCount(0)
  if (restoreFixtureDefaults) {
    // Explicit review inclusion intentionally shows unavailable ingredients. Seed the
    // existing default-availability state separately to exercise restore controls.
    const payload = result.request().postDataJSON() as {
      command: { mutation: { entries: Array<{ ingredients: Array<{ aggregateKey: string }> }> } }
    }
    let revision = receipt.receipt.revision as number
    expect(Number.isSafeInteger(revision)).toBe(true)
    for (const entry of payload.command.mutation.entries) {
      for (const ingredient of entry.ingredients) {
        expect(ingredient.aggregateKey).toEqual(expect.any(String))
        const operationId = randomUUID()
        const command = {
          protocol: 1,
          observedRevision: revision,
          mutation: {
            type: 'setBucketOverride',
            aggregateKey: ingredient.aggregateKey,
          },
        }
        const options = { headers: { Origin: new URL(page.url()).origin } }
        const admission = await page.request.post('/api/shopping', {
          ...options,
          data: { phase: 'admit', operationId, command },
        })
        expect(admission.ok()).toBe(true)
        const ticket = await admission.json()
        expect(ticket).toMatchObject({ status: 'Admitted', sequence: expect.any(String) })
        const execution = await page.request.post('/api/shopping', {
          ...options,
          data: { phase: 'execute', operationId, command, sequence: ticket.sequence },
        })
        expect(execution.ok()).toBe(true)
        const settled = await execution.json()
        expect(settled.status).toMatch(/^(Applied|Unchanged)$/)
        revision = settled.receipt.revision
      }
    }
    await page.reload()
  }
}

export async function expectShoppingSource(
  page: Page,
  item: string,
  recipeName: string,
  quantity?: RegExp,
): Promise<void> {
  const escapedItem = item
    .split(/[\s-]+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[\\s-]+')
  await page
    .getByRole('button', {
      name: new RegExp(`^View sources for ${escapedItem}$`, 'i'),
    })
    .click()
  const sources = page.getByRole('dialog')
  const source = sources.getByRole('button', { name: recipeName, exact: true })
  await expect(source).toBeVisible()
  if (quantity) await expect(source.locator('..')).toContainText(quantity)
  await page.keyboard.press('Escape')
  await expect(sources).toHaveCount(0)
}
