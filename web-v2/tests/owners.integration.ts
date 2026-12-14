import { inspectKitchen, tables } from '../src/features/recipes/compatibility'
import { test, expect } from '@playwright/test'
import { integrationInputs } from './connection'
const { key, accounts } = integrationInputs(process.env)
const api = 'http://127.0.0.1:54321'
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

test('real Auth, unfiltered PostgREST and cookbook enforce the same owner', async ({
  page,
  context,
}) => {
  const health = await fetch(api + '/auth/v1/health', {
    headers: { apikey: key },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  if (!health.ok || !(await health.json()).version) throw Error('Local Auth health check failed')
  const owners: { id: string; recipe: string }[] = []
  async function login(account: (typeof accounts)[number]) {
    await page.goto('/recipes')
    await page.getByLabel('Email').fill(account.email)
    await page.getByLabel('Password').fill(account.password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.locator('.card').first()).toBeVisible()
    const session = (await context.cookies()).find((c) => c.name === 'rg-v2-local')
    if (!session?.httpOnly) throw Error('Missing authenticated session')
    // Exercise database policies independently of the opaque pilot cookie.
    const auth = await fetch(api + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify(account),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (!auth.ok) throw Error('Fixture identity unavailable')
    const { access_token } = await auth.json()
    if (!process.env.RG_V2_WRITE_OWNERS && !uuid.test(session.value))
      throw Error('Expected opaque pilot cookie')
    async function get(path: string) {
      const response = await fetch(api + path, {
        headers: { apikey: key, Authorization: 'Bearer ' + access_token },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) throw Error('Authenticated read failed with status ' + response.status)
      return response.json()
    }
    const identity = await get('/auth/v1/user')
    if (!uuid.test(identity.id) || identity.email?.toLowerCase() !== account.email.toLowerCase())
      throw Error('Identity mismatch')
    return { id: identity.id as string, get }
  }
  for (const account of accounts) {
    const { id, get } = await login(account)
    const report = await inspectKitchen(id, get)
    if (report.unreadable || report.shopping === 'malformed' || report.shopping === 'unsupported')
      throw Error('Incompatible disposable kitchen')
    if (
      !report.weeks ||
      !report.templates ||
      !report.pantry ||
      report.weekStart === null ||
      report.shopping === 'missing'
    )
      throw Error('Incomplete disposable kitchen fixtures')
    let recipe = ''
    for (const table of ['recipes', 'recipe_history']) {
      const rows = await get('/rest/v1/' + table + '?select=user_id,recipe_uuid')
      if (!Array.isArray(rows) || !rows.length || rows.some((row) => row.user_id !== id))
        throw Error('Missing or foreign ' + table + ' rows')
      if (table === 'recipes') recipe = rows[0].recipe_uuid
    }
    if (!uuid.test(recipe)) throw Error('Missing recipe UUID')
    await page.locator('.card[id="' + recipe + '"]').click()
    await expect(page.getByRole('heading', { name: 'Ingredients', exact: true })).toBeVisible()
    owners.push({ id, recipe })
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: 'Open your cookbook' })).toBeVisible()
    await page.goto('/recipes/' + recipe)
    await expect(page.getByRole('heading', { name: 'Open your cookbook' })).toBeVisible()
  }
  if (owners[0].id === owners[1].id) throw Error('Expected separate identities')
  for (const [i, owner] of owners.entries()) {
    const foreign = owners[1 - i]
    const { id, get } = await login(accounts[i])
    if (id !== owner.id) throw Error('Identity changed')
    for (const table of tables) {
      const rows = await get('/rest/v1/' + table + '?select=user_id&user_id=eq.' + foreign.id)
      if (!Array.isArray(rows) || rows.length) throw Error('Foreign owner filter was not isolated')
    }

    await expect(page.locator('.card[id="' + owner.recipe + '"]')).toBeVisible()
    await page.goto('/recipes/' + foreign.recipe)
    await expect(page.getByRole('heading', { name: 'Recipe unavailable' })).toBeVisible()
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: 'Open your cookbook' })).toBeVisible()
  }
})
