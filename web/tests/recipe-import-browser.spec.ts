import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Locator, Page, TestInfo } from '@playwright/test'
import type { Database } from '../src/types/database.generated'
import {
  MARKDOWN_TACO_SALAD_RECIPE_TEXT,
  STRUCTURED_LAMB_RECIPE_TEXT,
} from '../src/lib/__tests__/recipe-parser.fixtures'
import { parseRecipeText } from '../src/lib/recipe-parser'
import { normalizeRecipeIngredientsForSubmission } from '../src/components/recipes/recipe-dialog.defaults'
import { E2E_CONFIG } from './e2e-env'
import { expect, test } from './fixtures'

const IMPORTED_TITLE = 'Taco Salad'
const REPLACEMENT_RECIPE_UUID = '90000000-0000-4000-8000-000000000901'
const EDITOR_FIDELITY_RECIPE_UUID = '90000000-0000-4000-8000-000000000902'
const REPLACEMENT_CREATED_AT = '2024-01-02T03:04:05.000Z'
const EXPECTED_PARSED_RECIPE = parseRecipeText(
  MARKDOWN_TACO_SALAD_RECIPE_TEXT
)
const EXPECTED_INGREDIENT_SECTIONS = EXPECTED_PARSED_RECIPE.ingredientSections.map((section) => ({
  label: section.label,
  ingredients: JSON.parse(JSON.stringify(normalizeRecipeIngredientsForSubmission(section.ingredients))),
})) as RecipeRow['ingredient_sections']
const EXPECTED_INSTRUCTION_SECTIONS = EXPECTED_PARSED_RECIPE.instructionSections
const EXPECTED_INSTRUCTIONS = EXPECTED_INSTRUCTION_SECTIONS.flatMap((section) => section.steps)
const EXPECTED_NOTES = EXPECTED_PARSED_RECIPE.notes || []
const LEGACY_PARSED_RECIPE = parseRecipeText(STRUCTURED_LAMB_RECIPE_TEXT)
const LEGACY_TITLE = LEGACY_PARSED_RECIPE.name
const LEGACY_INGREDIENT_SECTIONS = LEGACY_PARSED_RECIPE.ingredientSections.map((section) => ({
  label: section.label,
  ingredients: JSON.parse(JSON.stringify(normalizeRecipeIngredientsForSubmission(section.ingredients))),
})) as RecipeRow['ingredient_sections']
const LEGACY_INSTRUCTION_SECTIONS = LEGACY_PARSED_RECIPE.instructionSections
const LEGACY_NOTES = LEGACY_PARSED_RECIPE.notes || []

type RecipeRow = Database['public']['Tables']['recipes']['Row']

interface BrowserDiagnostics {
  consoleErrors: string[]
  consoleWarnings: string[]
  pageErrors: string[]
  failedRequests: string[]
  serverErrors: string[]
  externalTargets: string[]
}

function createDiagnostics(page: Page): BrowserDiagnostics {
  const diagnostics: BrowserDiagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    serverErrors: [],
    externalTargets: [],
  }

  page.on('console', (message) => {
    if (message.type() === 'error') diagnostics.consoleErrors.push(message.text())
    if (message.type() === 'warning') diagnostics.consoleWarnings.push(message.text())
  })
  page.on('pageerror', (error) => diagnostics.pageErrors.push(error.message))
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (
      ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) &&
      !['127.0.0.1', 'localhost'].includes(url.hostname)
    ) {
      diagnostics.externalTargets.push(`${request.method()} ${url.origin}${url.pathname}`)
    }
  })
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText || 'unknown failure'
    if (!failure.includes('ERR_ABORTED')) {
      const url = new URL(request.url())
      diagnostics.failedRequests.push(`${request.method()} ${url.pathname}: ${failure}`)
    }
  })
  page.on('response', (response) => {
    if (response.status() >= 500) {
      const url = new URL(response.url())
      diagnostics.serverErrors.push(`${response.status()} ${url.pathname}`)
    }
  })

  return diagnostics
}

async function assertDiagnostics(
  diagnostics: BrowserDiagnostics,
  testInfo: TestInfo
) {
  let serializedDiagnostics = JSON.stringify(diagnostics, null, 2)
  for (const secret of [
    E2E_CONFIG.email,
    E2E_CONFIG.password,
    E2E_CONFIG.supabaseAnonKey,
  ]) {
    if (secret) {
      serializedDiagnostics = serializedDiagnostics
        .split(secret)
        .join('[REDACTED]')
    }
  }
  await testInfo.attach('recipe-import-browser-diagnostics', {
    body: Buffer.from(serializedDiagnostics),
    contentType: 'application/json',
  })
  console.log(
    `[recipe-import] diagnostics: console-errors=${diagnostics.consoleErrors.length} ` +
    `console-warnings=${diagnostics.consoleWarnings.length} ` +
    `page-errors=${diagnostics.pageErrors.length} ` +
    `failed-requests=${diagnostics.failedRequests.length} ` +
    `5xx-responses=${diagnostics.serverErrors.length} ` +
    `external-targets=${diagnostics.externalTargets.length}`
  )
  expect(diagnostics.consoleErrors).toEqual([])
  expect(diagnostics.pageErrors).toEqual([])
  expect(diagnostics.failedRequests).toEqual([])
  expect(diagnostics.serverErrors).toEqual([])
  expect(diagnostics.externalTargets).toEqual([])
}

async function authenticatedClient(): Promise<{
  client: SupabaseClient<Database>
  userId: string
}> {
  const client = createClient<Database>(
    E2E_CONFIG.supabaseUrl,
    E2E_CONFIG.supabaseAnonKey,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const { data, error } = await client.auth.signInWithPassword({
    email: E2E_CONFIG.email,
    password: E2E_CONFIG.password,
  })
  if (error || !data.user) {
    throw new Error('Local recipe import fixture authentication failed; credentials were redacted')
  }
  return { client, userId: data.user.id }
}

async function deleteRecipes(
  client: SupabaseClient<Database>,
  recipeUuids: Iterable<string>
) {
  const uniqueIds = [...new Set(recipeUuids)]
  if (uniqueIds.length === 0) return

  const { data: existing, error: lookupError } = await client
    .from('recipes')
    .select('recipe_uuid')
    .in('recipe_uuid', uniqueIds)
  if (lookupError) {
    throw new Error(`Recipe import cleanup lookup failed: ${lookupError.message}`)
  }

  for (const { recipe_uuid: recipeUuid } of existing) {
    const { error } = await client.rpc('delete_recipe', {
      p_recipe_uuid: recipeUuid,
    })
    if (error) throw new Error(`Recipe import cleanup failed: ${error.message}`)
  }

  const { data, error } = await client
    .from('recipes')
    .select('recipe_uuid')
    .in('recipe_uuid', uniqueIds)
  if (error) throw new Error(`Recipe import cleanup verification failed: ${error.message}`)
  if (data.length !== 0) throw new Error('Recipe import cleanup left recipe residue')
}

async function removePriorImportedTitle(client: SupabaseClient<Database>) {
  const { data, error } = await client
    .from('recipes')
    .select('*')
    .eq('name', IMPORTED_TITLE)
  if (error) throw new Error(`Prior recipe lookup failed: ${error.message}`)
  await deleteRecipes(
    client,
    data
      .filter((row) =>
        JSON.stringify(row.instruction_sections) === JSON.stringify(EXPECTED_INSTRUCTION_SECTIONS) &&
        JSON.stringify(row.notes) === JSON.stringify(EXPECTED_NOTES)
      )
      .map((row) => row.recipe_uuid)
  )
}

async function removePriorLegacyFixture(client: SupabaseClient<Database>) {
  const { data, error } = await client
    .from('recipes')
    .select('*')
    .eq('name', LEGACY_TITLE)
  if (error) throw new Error(`Prior legacy recipe lookup failed: ${error.message}`)
  await deleteRecipes(
    client,
    data
      .filter((row) =>
        JSON.stringify(row.instruction_sections) === JSON.stringify(LEGACY_INSTRUCTION_SECTIONS) &&
        JSON.stringify(row.notes) === JSON.stringify(LEGACY_NOTES)
      )
      .map((row) => row.recipe_uuid)
  )
}

function assertImportedRow(row: RecipeRow) {
  expect(row.name).toBe(IMPORTED_TITLE)
  expect(row.servings).toBe(4)
  expect(row.prep_time_minutes).toBe(15)
  expect(row.cook_time_minutes).toBe(10)
  expect(row.total_time_minutes).toBe(25)
  expect(row.ingredient_sections).toEqual(EXPECTED_INGREDIENT_SECTIONS)
  expect(row.instruction_sections).toEqual(EXPECTED_INSTRUCTION_SECTIONS)
  expect(row.notes).toEqual(EXPECTED_NOTES)
}

async function openImportedRecipe(page: Page, recipeId: string) {
  const search = page.getByLabel(/search recipes by name or category/i)
  await search.fill(IMPORTED_TITLE)
  const card = page.locator(`[data-recipe-name="${IMPORTED_TITLE}"]`).first()
  await expect(card).toBeVisible()
  await page.goto(`/recipes/${encodeURIComponent(recipeId)}?from=recipes`)
  const detail = page.getByTestId('recipe-detail-page')
  await expect(detail.locator('h1')).toHaveText(IMPORTED_TITLE)
  return detail
}

async function assertImportedDetail(detail: Locator) {
  await expect(detail.locator('h1')).toHaveText(IMPORTED_TITLE, {
    timeout: 30_000,
  })
  await expect(detail.getByText('4 servings', { exact: true }).first()).toBeVisible()
  const page = detail.page()
  await detail.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Recipe details' }).click()
  const metadata = page.getByRole('dialog', { name: 'Recipe details' })
  await expect(metadata).toContainText('Prep 15 min')
  await expect(metadata).toContainText('Cook 10 min')
  await expect(metadata).toContainText('Total 25 min')
  await page.keyboard.press('Escape')
  await expect(metadata).toBeHidden()
  await expect(detail.getByRole('button', { name: 'More', exact: true })).toBeFocused()
  const ingredientsHeading = detail.getByRole('heading', {
    name: 'Ingredients',
    exact: true,
  })
  const ingredientsSection = ingredientsHeading.locator('xpath=ancestor::section[1]')
  const ingredientGroups = ingredientsSection.locator('[data-ingredient-group]')
  await expect(ingredientGroups).toHaveCount(3)
  await expect(ingredientGroups.nth(0)).toHaveAttribute('data-ingredient-group', 'Taco Meat')
  await expect(ingredientGroups.nth(1)).toHaveAttribute('data-ingredient-group', 'Salad')
  await expect(ingredientGroups.nth(2)).toHaveAttribute(
    'data-ingredient-group',
    'Cilantro-Lime Yogurt Dressing'
  )
  await expect(ingredientGroups.nth(0).getByRole('listitem')).toHaveCount(8)
  await expect(ingredientGroups.nth(1).getByRole('listitem')).toHaveCount(11)
  await expect(ingredientGroups.nth(2).getByRole('listitem')).toHaveCount(11)
  await expect(ingredientsSection.getByRole('listitem')).toHaveCount(30)
  await expect(detail.getByRole('heading', { name: 'Taco Meat', exact: true })).toBeVisible()
  await expect(detail.getByRole('heading', { name: 'Salad', exact: true })).toBeVisible()
  await expect(
    detail.getByRole('heading', {
      name: 'Cilantro-Lime Yogurt Dressing',
      exact: true,
    })
  ).toBeVisible()
  const meat = ingredientsSection.locator('.detail-ingredient-name').filter({ hasText: 'lean ground beef' })
  await expect(meat).toBeVisible()
  await expect(meat.locator('.detail-alternatives')).toContainText('ground turkey')
  const greens = ingredientsSection.locator('.detail-ingredient-name').filter({ hasText: 'romaine' })
  await expect(greens).toBeVisible()
  for (const item of ['iceberg', 'arugula', 'other greens']) {
    await expect(greens).toContainText(item)
  }
  await expect(detail.getByText('plain Greek yogurt', { exact: true })).toBeVisible()
  await detail.getByRole('link', { name: 'Instructions' }).click()
  const rendered = detail.locator('.detail-step-text')
  await expect(rendered).toHaveCount(EXPECTED_INSTRUCTIONS.length)
  await expect(rendered.locator('strong').first()).toBeVisible()
  // This fixture only gains inferred amounts. Keep the original wording check.
  const originals = await rendered.evaluateAll(nodes => nodes.map(node => {
    const copy = node.cloneNode(true) as HTMLElement
    copy.querySelectorAll('strong').forEach(amount => amount.remove())
    return copy.textContent.replace(/\s+/g, ' ').trim()
  }))
  expect(originals).toEqual(EXPECTED_INSTRUCTIONS)
  await rendered.last().scrollIntoViewIfNeeded()
  await detail.getByRole('link', { name: 'Ingredients' }).click()
  await expect(ingredientsSection).toBeVisible()
  if (await page.evaluate(() => window.innerWidth < 768)) {
    await expect(rendered.first()).toBeHidden()
    await expect(detail.getByRole('group', { name: 'Adjust yield' })).toBeInViewport()
  }
  await detail.getByRole('link', { name: 'Notes' }).click()
  await expect(detail.getByRole('link', { name: 'Notes' })).toHaveAttribute('aria-current', 'location')
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(detail.getByRole('link', { name: 'Ingredients' })).toHaveAttribute('aria-current', 'location')
  for (const note of EXPECTED_NOTES) {
    if (await detail.locator('.detail-notes:not([open])').count()) {
      await detail.locator('.detail-notes > summary').click()
    }
    await expect(detail.getByText(note, { exact: true })).toBeVisible()
  }
}

async function finishScenario({
  client,
  cleanup,
  diagnostics,
  label,
  testInfo,
}: {
  client: SupabaseClient<Database>
  cleanup: () => Promise<void>
  diagnostics: BrowserDiagnostics
  label: string
  testInfo: TestInfo
}) {
  const failures: unknown[] = []
  try {
    await cleanup()
    console.log(`[recipe-import] ${label} cleanup: PASS`)
  } catch (error) {
    console.error(`[recipe-import] ${label} cleanup: FAILED`)
    failures.push(error)
  }

  await client.auth.signOut({ scope: 'local' }).catch(() => undefined)

  try {
    await assertDiagnostics(diagnostics, testInfo)
  } catch (error) {
    failures.push(error)
  }

  if (failures.length === 1) throw failures[0]
  if (failures.length > 1) {
    throw new AggregateError(
      failures,
      `Recipe import ${label} cleanup and diagnostics both failed`
    )
  }
}

async function reviewMarkdownImport(dialog: Locator) {
  await dialog.getByRole('tab', { name: /^import$/i }).click()
  await dialog.getByLabel('Paste Recipe Text').fill(
    MARKDOWN_TACO_SALAD_RECIPE_TEXT
  )
  await expect(dialog.getByText(IMPORTED_TITLE, { exact: true })).toBeVisible()
  await expect(dialog.getByText('Category beef', { exact: true })).toBeVisible()
  await expect(dialog.getByText('30', { exact: true })).toBeVisible()
  await expect(dialog.getByText('11', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Ingredients Preview', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Instructions Preview', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Taco Meat', { exact: true }).first()).toBeVisible()
  await expect(dialog.getByText('Salad', { exact: true }).first()).toBeVisible()
}

test.describe.configure({ mode: 'serial', timeout: 180_000 })

test.describe('local recipe import browser verification', () => {
  test('creates a persisted recipe from canonical Markdown', async ({
    page,
    setupAuth,
    navigateToRoute,
  }, testInfo) => {
    expect(E2E_CONFIG.target).toBe('local')
    expect(new URL(E2E_CONFIG.baseURL).hostname).toBe('127.0.0.1')
    expect(new URL(E2E_CONFIG.supabaseUrl).hostname).toBe('127.0.0.1')

    const diagnostics = createDiagnostics(page)
    const { client } = await authenticatedClient()
    const cleanupIds = new Set<string>()

    try {
      await removePriorImportedTitle(client)
      await setupAuth()
      await navigateToRoute('recipes')

      await page.getByRole('button', { name: /add recipe/i }).first().click()
      const dialog = page.getByRole('dialog').first()
      await expect(dialog).toBeVisible()
      await reviewMarkdownImport(dialog)

      await dialog.getByRole('button', { name: /^apply to form$/i }).click()
      await expect(dialog.locator('#name-add')).toHaveValue(IMPORTED_TITLE)
      await expect(dialog.getByRole('combobox').first()).toHaveText(/beef/i)
      await expect(dialog.locator('#servings-add')).toHaveValue('4')

      const createResponse = page.waitForResponse((response) =>
        response.request().method() === 'POST' &&
        response.url().includes('/rest/v1/recipes')
      )
      await dialog.getByRole('button', { name: /^add recipe$/i }).click()
      expect((await createResponse).ok()).toBe(true)

      const { data: rows, error } = await client
        .from('recipes')
        .select('*')
        .eq('name', IMPORTED_TITLE)
      if (error) throw error
      expect(rows).toHaveLength(1)
      const row = rows[0]
      cleanupIds.add(row.recipe_uuid)
      assertImportedRow(row)
      expect(row.category).toBe('beef')
      console.log('[recipe-import] create assertions: PASS')

      let detail = page.getByTestId('recipe-detail-page')
      await assertImportedDetail(detail)
      await detail.getByRole('button', { name: /^back to recipes$/i }).click()
      await expect(detail).toBeHidden()

      await page.reload()
      await navigateToRoute('recipes')
      detail = await openImportedRecipe(page, row.recipe_uuid)
      await assertImportedDetail(detail)
      console.log('[recipe-import] create reopen assertions: PASS')
    } finally {
      await finishScenario({
        client,
        cleanup: async () => {
          await deleteRecipes(client, cleanupIds)
          await removePriorImportedTitle(client)
        },
        diagnostics,
        label: 'create',
        testInfo,
      })
    }
  })

  test('replaces explicit recipe metadata while preserving identity and omitted tags', async ({
    page,
    setupAuth,
    navigateToRoute,
  }, testInfo) => {
    expect(E2E_CONFIG.target).toBe('local')
    const diagnostics = createDiagnostics(page)
    const { client, userId } = await authenticatedClient()
    const cleanupIds = new Set([REPLACEMENT_RECIPE_UUID])

    try {
      await deleteRecipes(client, cleanupIds)
      const fixture = {
        id: REPLACEMENT_RECIPE_UUID,
        recipe_uuid: REPLACEMENT_RECIPE_UUID,
        user_id: userId,
        name: 'Recipe Import Replacement Fixture',
        category: 'lamb',
        servings: 2,
        favorite: true,
        tags: ['preserve-me', 'browser-fixture'],
        ingredient_sections: [{ label: null, ingredients: [{ amount: 2, unit: 'cups', item: 'old ingredient' }] }],
        instruction_sections: [{ label: null, steps: ['Old instruction.'] }],
        notes: ['Old note.'],
        prep_time_minutes: 5,
        cook_time_minutes: 10,
        total_time_minutes: 15,
        image_url: null,
        created_at: REPLACEMENT_CREATED_AT,
        updated_at: REPLACEMENT_CREATED_AT,
      } satisfies Database['public']['Tables']['recipes']['Insert']
      const { error: fixtureError } = await client.from('recipes').insert(fixture)
      if (fixtureError) throw fixtureError

      await setupAuth()
      await navigateToRoute('recipes')
      const search = page.getByLabel(/search recipes by name or category/i)
      await search.fill(fixture.name)
      const replacementCard = page.locator(`[data-recipe-name="${fixture.name}"]`).first()
      await expect(replacementCard).toBeVisible()
      await page.goto(`/recipes/${encodeURIComponent(fixture.recipe_uuid)}?from=recipes`)

      const detail = page.getByTestId('recipe-detail-page')
      await expect(detail.locator('h1')).toHaveText(fixture.name)
      await expect(detail.getByRole('button', { name: 'Remove from favorites' })).toBeVisible()
      const legacyIngredientsHeading = detail.getByRole('heading', {
        name: 'Ingredients',
        exact: true,
      })
      const legacyIngredientsSection =
        legacyIngredientsHeading.locator('xpath=ancestor::section[1]')
      await expect(legacyIngredientsSection.getByRole('listitem')).toHaveCount(1)
      await expect(legacyIngredientsSection.getByRole('heading', { level: 3 })).toHaveCount(0)
      await expect(legacyIngredientsSection.getByText('old ingredient', { exact: true }))
        .toBeVisible()
      await detail.getByRole('button', { name: 'More', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Edit recipe', exact: true }).click()

      const editDialog = page.getByRole('dialog').first()
      await expect(editDialog.locator('h1')).toHaveText('Edit Recipe')
      await editDialog.getByRole('tab', { name: /^replace text$/i }).click()
      await editDialog.getByLabel('Recipe text', { exact: true }).fill(MARKDOWN_TACO_SALAD_RECIPE_TEXT)
      await editDialog.getByRole('button', { name: /^review changes$/i }).click()
      await expect(editDialog.getByTestId('replacement-review')).toContainText(IMPORTED_TITLE)
      await expect(editDialog.getByText('Pasted category: beef. This recipe keeps category lamb.')).toHaveCount(0)

      await editDialog.getByRole('button', { name: /^back to edit$/i }).first().click()
      await editDialog.getByRole('tab', { name: /^details$/i }).click()
      await expect(editDialog.locator('#name-edit')).toHaveValue(IMPORTED_TITLE)
      await expect(editDialog.locator('#servings-edit')).toHaveValue('4')
      const updateResponse = page.waitForResponse((response) =>
        response.request().method() === 'PATCH' &&
        response.url().includes('/rest/v1/recipes')
      )
      await editDialog.getByRole('tab', { name: /^replace text$/i }).click()
      await editDialog.getByRole('button', { name: /^review changes$/i }).click()
      await editDialog.getByRole('button', { name: /^save changes$/i }).click()
      expect((await updateResponse).ok()).toBe(true)
      await expect(editDialog).toBeHidden()

      await page.reload()
      await navigateToRoute('recipes')
      const replacedDetail = await openImportedRecipe(page, REPLACEMENT_RECIPE_UUID)
      await assertImportedDetail(replacedDetail)
      await expect(
        replacedDetail.getByRole('button', { name: 'Remove from favorites' })
      ).toBeVisible()
      await expect(replacedDetail.locator('.detail-eyebrow')).toContainText('beef')
      await expect(replacedDetail.locator('.detail-tags')).toContainText('preserve-me')
      await expect(replacedDetail.locator('.detail-tags')).toContainText('browser-fixture')

      const { data: row, error } = await client
        .from('recipes')
        .select('*')
        .eq('recipe_uuid', REPLACEMENT_RECIPE_UUID)
        .single()
      if (error) throw error
      assertImportedRow(row)
      expect(row.id).toBe(fixture.id)
      expect(row.recipe_uuid).toBe(REPLACEMENT_RECIPE_UUID)
      expect(row.user_id).toBe(userId)
      expect(row.category).toBe('beef')
      expect(row.tags).toEqual(fixture.tags)
      expect(row.favorite).toBe(fixture.favorite)
      expect(row.image_url).toBe(fixture.image_url)
      expect(new Date(row.created_at || '').toISOString()).toBe(
        REPLACEMENT_CREATED_AT
      )
      console.log('[recipe-import] replacement content assertions: PASS')
      console.log('[recipe-import] preservation assertions: PASS')
    } finally {
      await finishScenario({
        client,
        cleanup: () => deleteRecipes(client, cleanupIds),
        diagnostics,
        label: 'replacement',
        testInfo,
      })
    }
  })

  test('persists explicit ingredient sections and visible alternative removal', async ({
    page,
    setupAuth,
  }, testInfo) => {
    expect(E2E_CONFIG.target).toBe('local')
    const diagnostics = createDiagnostics(page)
    const { client, userId } = await authenticatedClient()
    const cleanupIds = new Set([EDITOR_FIDELITY_RECIPE_UUID])

    try {
      await deleteRecipes(client, cleanupIds)
      const fixture = {
        id: EDITOR_FIDELITY_RECIPE_UUID,
        recipe_uuid: EDITOR_FIDELITY_RECIPE_UUID,
        user_id: userId,
        name: 'Recipe Editor Fidelity Fixture',
        category: 'chicken',
        servings: 4,
        favorite: false,
        tags: ['browser-fixture'],
        ingredient_sections: [
          {
            label: 'For Serving',
            ingredients: [
              { item: 'pita bread', amount: 4, unit: 'count' },
              { item: 'tomato', amount: 1, unit: 'count' },
            ],
          },
          {
            label: null,
            ingredients: [
              { item: 'feta', amount: 1, unit: 'cup' },
              {
                item: 'cilantro',
                amount: 1,
                unit: 'cup',
                alternatives: ['parsley'],
                originalText: '1 cup cilantro or parsley',
              },
            ],
          },
        ],
        instruction_sections: [{ label: null, steps: ['Serve.'] }],
        notes: [],
        image_url: null,
      } satisfies Database['public']['Tables']['recipes']['Insert']
      const { error: fixtureError } = await client.from('recipes').insert(fixture)
      if (fixtureError) throw fixtureError

      await setupAuth()
      await page.goto(`/recipes/${EDITOR_FIDELITY_RECIPE_UUID}?from=recipes`)
      let detail = page.getByTestId('recipe-detail-page')
      await expect(detail.locator('h1')).toHaveText(fixture.name)
      const herb = detail.locator('.detail-ingredient-name').filter({ hasText: 'cilantro' })
      await expect(herb).toBeVisible()
      await expect(herb.locator('.detail-alternatives')).toContainText('parsley')
      await detail.getByRole('button', { name: 'More', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Edit recipe', exact: true }).click()

      let editDialog = page.getByRole('dialog').first()
      await editDialog.getByRole('tab', { name: /^ingredients$/i }).click()
      await expect(editDialog.getByLabel('Ingredient section 1 label'))
        .toHaveValue('For Serving')
      await expect(editDialog.getByLabel('Ingredient section 2 label')).toHaveValue('')
      const unsectioned = editDialog.getByRole('region', {
        name: 'Ingredient section 2',
      })
      await expect(unsectioned.getByLabel('Alternative 1 for ingredient 2'))
        .toHaveValue('parsley')
      await unsectioned.getByRole('button', { name: /Actions for ingredient 1/ }).click()
      await page.getByRole('menuitem', { name: 'Move to section' }).hover()
      await page.getByRole('menuitem', { name: 'For Serving' }).click()

      let updateResponse = page.waitForResponse((response) =>
        response.request().method() === 'PATCH' &&
        response.url().includes('/rest/v1/recipes')
      )
      await editDialog.getByRole('button', { name: /^save changes$/i }).click()
      expect((await updateResponse).ok()).toBe(true)
      await expect(editDialog).toBeHidden()

      await page.reload()
      detail = page.getByTestId('recipe-detail-page')
      const servingGroup = detail.locator('[data-ingredient-group="For Serving"]')
      await expect(servingGroup.getByText('feta', { exact: true })).toBeVisible()
      await detail.getByRole('button', { name: 'More', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Edit recipe', exact: true }).click()
      editDialog = page.getByRole('dialog').first()
      await editDialog.getByRole('tab', { name: /^ingredients$/i }).click()
      await expect(
        editDialog.getByRole('region', { name: 'Ingredient section 1' })
          .getByPlaceholder('Ingredient')
          .last()
      ).toHaveValue('feta')

      const reopenedUnsectioned = editDialog.getByRole('region', {
        name: 'Ingredient section 2',
      })
      await expect(reopenedUnsectioned.getByLabel('Alternative 1 for ingredient 1'))
        .toHaveValue('parsley')
      await reopenedUnsectioned.getByLabel(
        'Remove alternative 1 from ingredient 1'
      ).click()

      updateResponse = page.waitForResponse((response) =>
        response.request().method() === 'PATCH' &&
        response.url().includes('/rest/v1/recipes')
      )
      await editDialog.getByRole('button', { name: /^save changes$/i }).click()
      expect((await updateResponse).ok()).toBe(true)
      await expect(editDialog).toBeHidden()

      await page.reload()
      detail = page.getByTestId('recipe-detail-page')
      await expect(detail.getByText('cilantro', { exact: true })).toBeVisible()
      await expect(detail.locator('.detail-alternatives').filter({ hasText: 'parsley' })).toHaveCount(0)
      await detail.getByRole('button', { name: 'More', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Edit recipe', exact: true }).click()
      editDialog = page.getByRole('dialog').first()
      await editDialog.getByRole('tab', { name: /^ingredients$/i }).click()
      await expect(editDialog.getByLabel('Alternative 1 for ingredient 1'))
        .toHaveCount(0)

      const { data: row, error } = await client
        .from('recipes')
        .select('ingredient_sections')
        .eq('recipe_uuid', EDITOR_FIDELITY_RECIPE_UUID)
        .single()
      if (error) throw error
      expect(row.ingredient_sections).toMatchObject([
        {
          label: 'For Serving',
          ingredients: [
            { item: 'pita bread', amount: 4, unit: 'count' },
            { item: 'tomato', amount: 1, unit: 'count' },
            { item: 'feta', amount: 1, unit: 'cup' },
          ],
        },
        {
          label: null,
          ingredients: [{ item: 'cilantro', amount: 1, unit: 'cup' }],
        },
      ])
      console.log('[recipe-import] editor fidelity assertions: PASS')
    } finally {
      await finishScenario({
        client,
        cleanup: () => deleteRecipes(client, cleanupIds),
        diagnostics,
        label: 'editor-fidelity',
        testInfo,
      })
    }
  })

  test('previews and imports a representative legacy plain-text recipe', async ({
    page,
    setupAuth,
    navigateToRoute,
  }, testInfo) => {
    expect(E2E_CONFIG.target).toBe('local')
    const diagnostics = createDiagnostics(page)
    const { client } = await authenticatedClient()
    const cleanupIds = new Set<string>()

    try {
      await removePriorLegacyFixture(client)
      await setupAuth()
      await navigateToRoute('recipes')

      await page.getByRole('button', { name: /add recipe/i }).first().click()
      const dialog = page.getByRole('dialog').first()
      await dialog.getByRole('tab', { name: /^import$/i }).click()
      await dialog.getByLabel('Paste Recipe Text').fill(
        STRUCTURED_LAMB_RECIPE_TEXT
      )
      await expect(dialog.getByText(LEGACY_TITLE, { exact: true })).toBeVisible()
      await expect(dialog.getByText('10', { exact: true })).toBeVisible()
      await expect(dialog.getByText('13', { exact: true })).toBeVisible()
      await expect(dialog.getByText('Pan Sauce', { exact: true }).first()).toBeVisible()

      await dialog.getByRole('button', { name: /^apply to form$/i }).click()
      await expect(dialog.locator('#name-add')).toHaveValue(LEGACY_TITLE)
      const createResponse = page.waitForResponse((response) =>
        response.request().method() === 'POST' &&
        response.url().includes('/rest/v1/recipes')
      )
      await dialog.getByRole('button', { name: /^add recipe$/i }).click()
      expect((await createResponse).ok()).toBe(true)

      const { data: rows, error } = await client
        .from('recipes')
        .select('*')
        .eq('name', LEGACY_TITLE)
      if (error) throw error
      expect(rows).toHaveLength(1)
      const row = rows[0]
      cleanupIds.add(row.recipe_uuid)
      expect(row.ingredient_sections).toEqual(LEGACY_INGREDIENT_SECTIONS)
      expect(row.instruction_sections).toEqual(LEGACY_INSTRUCTION_SECTIONS)
      expect(row.notes).toEqual(LEGACY_NOTES)

      const detail = page.getByTestId('recipe-detail-page')
      await expect(detail.locator('h1')).toHaveText(LEGACY_TITLE)
      await detail.locator('.detail-notes > summary').click()
      await expect(
        detail.getByText(LEGACY_NOTES[0], { exact: true })
      ).toBeVisible()
      console.log('[recipe-import] legacy preview/import assertions: PASS')
    } finally {
      await finishScenario({
        client,
        cleanup: async () => {
          await deleteRecipes(client, cleanupIds)
          await removePriorLegacyFixture(client)
        },
        diagnostics,
        label: 'legacy',
        testInfo,
      })
    }
  })
})
