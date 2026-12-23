import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config } from 'dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import type { Database } from '../src/types/database';
import type { ShoppingCommand } from '../src/lib/shopping-command';
import { projectShoppingDocument } from '../src/lib/shopping-document';
import { readShoppingCompatibility } from '../src/lib/shopping-compatibility';
import { parseQuantityV1 } from '../src/lib/recipe-quantity';
import {
  boundedFailureDiagnostic, finishQualification, SetupFailure, type Failure,
} from './qualification-outcome';

config({ path: '.env.local', quiet: true });
const backend = 'http://127.0.0.1:54321';
if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  process.env.NEXT_PUBLIC_SUPABASE_URL !== backend) {
  throw new Error('Combined fixtures require ephemeral hosted Actions and loopback Supabase');
}
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!anon || !service) throw new Error('Disposable backend keys are missing');
const clientOptions = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: {
    fetch: (input: RequestInfo | URL, init?: RequestInit) =>
      fetch(input, { ...init, signal: AbortSignal.timeout(15_000) }),
  },
};
const admin = createClient<Database>(backend, service, clientOptions);
type RecipeInsert = Database['public']['Tables']['recipes']['Insert'];
type Owner = {
  id: string;
  email: string;
  password: string;
  client: SupabaseClient<Database>;
};
const ownerTables = [
  'recipes', 'recipe_history', 'weekly_plans', 'user_config',
  'shopping_list', 'pantry_items', 'plan_templates',
] as const;
const requiredChecks = [
  'owner-isolation', 'cards-selection-failure-retry', 'shopping-read-recovery',
  'shopping-response-loss-dedup', 'detail-saved-selection', 'planner-dashboard-focus',
  'planner-return-week-read-retry', 'planner-move-cook-remove-swap',
  'history-exact-undo-retry', 'shopping-stale-source', 'recipe-sort-and-import-metadata',
  'shopping-stable-checkoffs',
];

function requireResult(error: unknown, data: unknown, operation: string): void {
  if (error || data === null) throw new SetupFailure(operation, error);
}

function privateRows(id: string): string {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Invalid owned fixture identity');
  // Same fixed local Docker/psql path as existing migration CI, read-only count/data capture.
  // Never use a hosted connection, enumerate owners, or print raw protocol/auth data.
  const sql = ['shopping_protocol', 'shopping_admissions'].map(table =>
    `select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]'::jsonb) ` +
    `from private.${table} t where user_id = '${id}'::uuid;`).join('\n');
  try {
    return execFileSync('docker', ['exec', '-i', 'supabase_db_Recipe_Genie', 'psql',
      '-X', '-U', 'postgres', '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1'], {
      input: sql, encoding: 'utf8', timeout: 10_000, stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  } catch {
    throw new Error('Disposable private-table witness lookup failed');
  }
}

function monday(offset = 0, now = new Date()): string {
  const date = new Date(now);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7) + offset);
  return date.toISOString().slice(0, 10);
}

function recipe(owner: string, name: string): RecipeInsert {
  const id = randomUUID();
  const ingredient = (item: string, modifier: string) => ({
    item, amount: '1', unit: '', modifier, quantityV1: parseQuantityV1('1'),
  });
  return {
    id, recipe_uuid: id, user_id: owner, name, category: 'chicken', servings: 4,
    favorite: false, tags: [],
    ingredient_sections: [
      { label: 'Dressing', ingredients: [
        ingredient('lemon', 'zested'), ingredient('olive oil', ''),
      ] },
      { label: 'Finish', ingredients: [ingredient('lemon', 'sliced'), ingredient('parsley', '')] },
    ],
    instruction_sections: [{ label: 'Method', steps: ['Mix the dressing.', 'Finish and serve.'] }],
    notes: ['A disposable qualification recipe.'],
  };
}

async function owner(run: string, journal: Owner[]): Promise<Owner> {
  const email = `combined-${randomUUID()}@example.test`;
  const password = randomUUID() + randomUUID();
  const created = await admin.auth.admin.createUser({
    email, password, email_confirm: true, app_metadata: { combinedQualification: run },
  });
  requireResult(created.error, created.data.user, 'create owner');
  const value: Owner = {
    id: created.data.user!.id, email, password,
    client: createClient<Database>(backend, anon!, clientOptions),
  };
  // Journal the returned canonical identity before any subsequent acquisition/mutation.
  journal.push(value);
  const signed = await value.client.auth.signInWithPassword({ email, password });
  requireResult(signed.error, signed.data.user, 'sign in owner');
  const configured = await admin.from('user_config').update({
    onboarding_completed_at: new Date().toISOString(), week_start_day: 1,
    enabled_planner_categories: ['chicken'], history_exclusion_days: 0, auto_assign_days: true,
  }).eq('user_id', value.id);
  requireResult(configured.error, true, 'configure owner');
  return value;
}

async function snapshot(value: Owner): Promise<string> {
  const rows: unknown[] = [];
  for (const table of ownerTables) {
    const result = await admin.from(table).select('*').eq('user_id', value.id);
    requireResult(result.error, result.data, 'read witness');
    rows.push([table, result.data!.map(row => JSON.stringify(row)).sort()]);
  }
  rows.push(['private shopping receipt state', privateRows(value.id)]);
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

async function cleanup(value: Owner, run: string): Promise<boolean> {
  const signedOut = await value.client.auth.signOut({ scope: 'global' });
  const revoked = !signedOut.error;
  const found = await admin.auth.admin.getUserById(value.id);
  if (found.error || found.data.user?.email !== value.email ||
    found.data.user.app_metadata.combinedQualification !== run) return false;
  const removed = await admin.auth.admin.deleteUser(value.id);
  if (removed.error) return false;
  const absent = await admin.auth.admin.getUserById(value.id);
  if (absent.data.user || absent.error?.status !== 404) return false;
  for (const table of ownerTables) {
    const rows = await admin.from(table).select('*', { count: 'exact', head: true })
      .eq('user_id', value.id);
    if (rows.error || rows.count !== 0) return false;
  }
  const shares = await admin.from('recipe_shares').select('id', { count: 'exact', head: true })
    .or(`sender_user_id.eq.${value.id},recipient_user_id.eq.${value.id}`);
  return revoked && !shares.error && shares.count === 0 && privateRows(value.id) === '[]\n[]';
}

async function login(page: Page, value: Owner): Promise<void> {
  await page.goto('/recipes');
  await page.getByLabel('Email', { exact: true }).fill(value.email);
  await page.getByLabel('Password', { exact: true }).fill(value.password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Go to Today', exact: true })).toBeVisible();
}

for (const viewport of [
  { width: 1440, height: 900 }, { width: 390, height: 844 },
]) {
  test(`combined acceptance ${viewport.width}x${viewport.height}`, async ({ browser }, info) => {
    // Keep the seeded calendar and browser Today consistent across UTC midnight.
    // Fixed Date preserves real retry timers; auth-expiry behavior is not qualified.
    const fixtureNow = new Date();
    const fixtureWeek = (offset = 0) => monday(offset, fixtureNow);
    const run = `${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}-${randomUUID()}`;
    const owners: Owner[] = [];
    const contexts: BrowserContext[] = [];
    const checks: string[] = [];
    const cleanupResults: { ownerId: string; absent: boolean; }[] = [];
    const directory = path.resolve('..', '.codex-artifacts', 'combined-ui');
    const artifact = `${info.project.name}-${viewport.width}`;
    let passed = false;
    const readRecovery: {
      interceptions: number; alertPresent: boolean | null; retryEnabled: boolean | null;
      restoredYield: number | null; selectedIngredientCount: number | null;
      dialogPresent: boolean | null; triggerFocused: boolean | null;
    } = {
      interceptions: 0, alertPresent: null, retryEnabled: null, restoredYield: null,
      selectedIngredientCount: null, dialogPresent: null, triggerFocused: null,
    };
    let witnessStatus = 'snapshot-not-acquired';
    let primaryFailure: Failure | undefined;
    let teardownFailure: Failure | undefined;
    let stage = 'acquire primary owner';
    async function geometry(page: Page, dialog?: Locator): Promise<void> {
      stage = 'geometry: page width';
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (dialog) {
        stage = 'geometry: dialog bounds';
        const bounds = await dialog.boundingBox();
        const viewport = page.viewportSize();
        if (!bounds || !viewport) throw new Error('Dialog bounds unavailable');
        stage = 'geometry: dialog left edge';
        expect(bounds.x).toBeGreaterThanOrEqual(-1);
        stage = 'geometry: dialog right edge';
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width + 1);
        // The dialog may scroll internally but its frame must remain on screen.
        stage = 'geometry: dialog top edge';
        expect(bounds.y).toBeGreaterThanOrEqual(-1);
        stage = 'geometry: dialog bottom edge';
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height + 1);
        for (let index = 0;index < 12;index++) {
          stage = 'geometry: tab within dialog';
          await page.keyboard.press('Tab');
          stage = 'geometry: dialog contains focus';
          expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
        }
      }
    }
    let witnessBefore: string | undefined;
    let cleanupComplete = true;
    let releasePending: (() => void) | undefined;
    try {
      const primary = await owner(run, owners);
      stage = 'acquire witness owner';
      const witness = await owner(run, owners);
      const main = recipe(primary.id,
        'Qualification citrus chicken with a long grouped ingredient title for narrow cards');
      const cooked = recipe(primary.id, 'Qualification cooked chicken');
      const unassigned = recipe(primary.id, 'Qualification unassigned chicken');
      const replacement = recipe(primary.id, 'Qualification replacement chicken');
      replacement.ingredient_sections = [{ label: 'Sauce', ingredients: [
        { item: 'brown sugar', modifier: 'packed', amount: '1', unit: 'cup', quantityV1: parseQuantityV1('1') },
        { item: 'peanut butter', modifier: 'or tahini', amount: '1', unit: 'cup', quantityV1: parseQuantityV1('1') },
        { item: 'grated Parmesan', amount: 1 / 3, unit: 'cup', originalText: '¼ cup grated Parmesan' },
        { item: 'water', amount: 1, unit: '1-2 tbsp', originalText: '1–2 tbsp water' },
        { item: 'white sugar', amount: 1.5, unit: 'tsp', alternatives: ['white)'],
          originalText: '1–2 tsp sugar (palm or white)' },
        { item: 'broccoli', amount: 1, unit: '1-2 cups', alternatives: ['snap peas'],
          originalText: '1–2 cups broccoli or snap peas' },
        { item: 'lemon zest', amount: 0.5, unit: 'tsp', modifier: '0.5 - 1 tsp',
          originalText: '½–1 tsp lemon zest' },
        { item: 'Thai green curry paste', amount: 2, unit: 'tbsp', modifier: 'adjust to taste',
          originalText: '2–3 tbsp Thai green curry paste' },
        { item: 'fish sauce', amount: 1.5, unit: 'tsp', modifier: 'adjust to taste',
          originalText: '1–2 tsp fish sauce' },
      ] }];
      replacement.instruction_sections = [{ label: 'Method', steps: [
        'Add curry paste. Add broccoli/snap peas. Stir in lemon zest. Season with fish sauce. Taste and adjust (more fish sauce for salt).',
        'Serve.',
      ] }];
      const stock = await primary.client.from('pantry_items').insert(
        ['brown sugar', 'tahini'].map(item => ({ user_id: primary.id, item })),
      );
      requireResult(stock.error, true, 'seed pantry');
      const rows = [main, cooked, unassigned, replacement];
      stage = 'seed canonical recipes';
      const inserted = await primary.client.from('recipes').insert(rows);
      requireResult(inserted.error, true, 'seed canonical recipes');
      const today = fixtureNow.getUTCDay();
      stage = 'seed weekly plans';
      for (const week of [fixtureWeek(), fixtureWeek(7)]) {
        const seeded = await primary.client.from('weekly_plans').upsert({
          user_id: primary.id, week_date: week, scale: 2,
          recipe_uuids: [main.id, cooked.id, unassigned.id], made_recipe_uuids: [cooked.id],
          day_assignment_recipe_uuids: { [main.id]: today, [cooked.id]: (today + 1) % 7 },
        });
        requireResult(seeded.error, true, 'seed weekly plan');
      }
      stage = 'acquire witness snapshot';
      witnessBefore = await snapshot(witness);
      stage = 'owner scoped read';
      const protectedRows = await witness.client.from('recipes').select('recipe_uuid')
        .eq('recipe_uuid', main.id);
      requireResult(protectedRows.error, protectedRows.data, 'owner scoped read');
      expect(protectedRows.data).toHaveLength(0);
      checks.push('owner-isolation');

      stage = 'browser acceptance';
      const context = await browser.newContext({
        viewport, hasTouch: viewport.width < 768, baseURL: 'http://127.0.0.1:3107', timezoneId: 'UTC',
      });
      contexts.push(context);
      // Browser-only transport accommodation for local HTTP production in WebKit.
      // Server CSP is unchanged. This run is not a production CSP qualification.
      if (info.project.name === 'combined-webkit') {
        await context.route('http://127.0.0.1:3107/**', async route => {
          if (route.request().resourceType() !== 'document') return route.continue();
          const response = await route.fetch();
          const headers = { ...response.headers() };
          if (headers['content-security-policy']) {
            headers['content-security-policy'] = headers['content-security-policy']
              .replace(/(?:^|;)\s*upgrade-insecure-requests\s*(?=;|$)/g, '');
          }
          await route.fulfill({ response, headers });
        });
      }
      const page = await context.newPage();
      await page.clock.setFixedTime(fixtureNow);
      let externalRequests = 0;
      context.on('request', request => {
        const url = new URL(request.url());
        if (['http:', 'https:'].includes(url.protocol) &&
          !['localhost', '127.0.0.1'].includes(url.hostname)) externalRequests++;
      });
      const readShopping = async () => {
        const result = await primary.client.from('shopping_list')
          .select('document,content_revision').eq('user_id', primary.id).single();
        requireResult(result.error, result.data, 'read shopping');
        const compatible = readShoppingCompatibility(result.data!.document,
          result.data!.content_revision);
        if (compatible.status !== 'Supported') throw new Error('Unsupported fixture document');
        return compatible.state;
      };
      const readPlan = async (week = fixtureWeek()) => {
        const result = await primary.client.from('weekly_plans').select('*')
          .eq('user_id', primary.id).eq('week_date', week).single();
        requireResult(result.error, result.data, 'read plan');
        return result.data!;
      };
      const readHistory = async () => {
        const result = await primary.client.from('recipe_history').select('id,recipe_uuid')
          .eq('user_id', primary.id).order('id');
        requireResult(result.error, result.data, 'read history');
        return result.data!;
      };
      const cardMenu = async (item: RecipeInsert, action: string) => {
        const trigger = page.getByRole('button', { name: `Actions for ${item.name}`, exact: true });
        if (action === 'Edit recipe') stage = 'Edit menu: focus trigger';
        else if (action === 'Print recipe') stage = 'Print menu: focus trigger';
        else stage = 'Shopping menu: focus trigger';
        await trigger.focus();
        if (action === 'Edit recipe') stage = 'Edit menu: open with keyboard';
        else if (action === 'Print recipe') stage = 'Print menu: open with keyboard';
        else stage = 'Shopping menu: open with keyboard';
        await trigger.press('Enter');
        await expect(trigger).toHaveAttribute('aria-expanded', 'true');
        if (action === 'Edit recipe') stage = 'Edit menu: select action';
        else if (action === 'Print recipe') stage = 'Print menu: select action';
        else stage = 'Shopping menu: select action';
        await page.getByRole('menuitem', { name: action, exact: true }).click();
        return trigger;
      };
      const shoppingDialog = () => page.getByRole('dialog');
      const yieldControl = () => shoppingDialog().getByRole('spinbutton',
        { name: `Selected yield for ${main.name}`, exact: true });
      const submit = async (selectedCount: number, action: 'Add' | 'Update' = 'Add') => {
        await expect(shoppingDialog().getByRole('checkbox', {
          name: /ingredient \d+$/, checked: true,
        })).toHaveCount(selectedCount);
        const control = shoppingDialog().getByRole('button', {
          name: `${action} ${selectedCount} ingredients`, exact: true,
        });
        await expect(control).toBeEnabled();
        await control.click();
      };
      const assertSaved = async () => {
        stage = 'saved selector: yield';
        await expect(yieldControl()).toHaveValue('5');
        // Accessible ordinal names distinguish identical lemon occurrences across sections.
        for (let index = 0;index < 4;index++) {
          const control = shoppingDialog().getByRole('checkbox', {
            name: new RegExp(`ingredient ${index + 1}$`),
          });
          if (index === 0) stage = 'saved selector: first ingredient';
          else if (index === 1) stage = 'saved selector: second ingredient';
          else if (index === 2) stage = 'saved selector: third ingredient';
          else stage = 'saved selector: fourth ingredient';
          if (index === 0 || index === 2) await expect(control).toBeChecked();
          else await expect(control).not.toBeChecked();
        }
      };
      const cancelFocus = async (trigger: Locator) => {
        stage = 'cancel selector: check geometry';
        await geometry(page, shoppingDialog());
        stage = 'cancel selector: click Cancel';
        await shoppingDialog().getByRole('button', { name: 'Cancel', exact: true }).click();
        stage = 'cancel selector: dialog closed';
        await expect(shoppingDialog()).toHaveCount(0);
        stage = 'cancel selector: trigger focus restored';
        await expect(trigger).toBeFocused();
      };
      stage = 'browser login';
      await login(page, primary);
      stage = 'seed shopping through command API';
      const manual = {
        id: randomUUID(), displayName: 'manual bread',
        quantity: { amount: 1, unit: 'count' }, categoryKey: 'bakery', bucket: 'items' as const,
        checked: false,
      };
      const mutations: ShoppingCommand['mutation'][] = [
        { type: 'initialize' }, { type: 'addManualItem', item: manual },
      ];
      for (const mutation of mutations) {
        const command: ShoppingCommand = {
          protocol: 1, observedRevision: (await readShopping()).contentRevision, mutation,
        };
        const operationId = randomUUID();
        const options = { headers: { Origin: 'http://127.0.0.1:3107' } };
        stage = `${mutation.type} shopping seed admission`;
        const admission = await context.request.post('/api/shopping', {
          ...options, data: { phase: 'admit', operationId, command },
        });
        expect(admission.ok()).toBe(true);
        const ticket = z.object({
          status: z.literal('Admitted'), sequence: z.string().regex(/^[1-9][0-9]{0,17}$/),
        }).parse(await admission.json());
        stage = `${mutation.type} shopping seed execution`;
        const executed = await context.request.post('/api/shopping', {
          ...options, data: { phase: 'execute', operationId, command, sequence: ticket.sequence },
        });
        expect(executed.ok()).toBe(true);
        const outcome = z.object({ status: z.enum(['Applied', 'Unchanged']) })
          .parse(await executed.json());
        if (mutation.type === 'addManualItem') expect(outcome.status).toBe('Applied');
      }
      const document = (await readShopping()).document;
      expect(document.manualItems).toHaveLength(1);
      expect(document.manualItems[0]).toMatchObject(manual);
      stage = 'browser acceptance';

      await test.step('shopping: pantry defaults and alternatives survive yield changes', async () => {
        await page.goto('/recipes');
        const trigger = await cardMenu(replacement, 'Add to shopping list');
        const sugar = shoppingDialog().getByRole('checkbox', { name: /brown sugar, ingredient 1$/ });
        await expect(sugar).not.toBeChecked();
        await expect(shoppingDialog().getByText('In pantry', { exact: true })).toBeVisible();
        await expect(shoppingDialog().getByRole('checkbox', { name: /peanut butter, ingredient 2$/ })).toBeChecked();
        await expect(shoppingDialog().getByText('or tahini (in pantry)')).toBeVisible();
        stage = 'shopping: recover legacy quantities and choices';
        await expect(shoppingDialog().getByText('1/3 cup', { exact: true })).toBeVisible();
        await expect(shoppingDialog().getByText('1–2 tbsp', { exact: true })).toBeVisible();
        await expect(shoppingDialog().getByText('or palm sugar', { exact: true })).toBeVisible();
        await sugar.check();
        await shoppingDialog().getByRole('button', { name: `Increase yield for ${replacement.name}` }).click();
        await expect(sugar).toBeChecked();
        await expect(shoppingDialog().getByText('5/12 cup', { exact: true })).toBeVisible();
        await expect(shoppingDialog().getByText('⅝–1¼ tsp', { exact: true })).toBeVisible();
        await expect(shoppingDialog()).not.toContainText('0.5 - 1 tsp');
        await expect(shoppingDialog().getByText('1¼–2½ tbsp', { exact: true })).toBeVisible();
        await expect(shoppingDialog().getByText(/Original recipe says ¼ cup/)).toBeVisible();
        await cancelFocus(trigger);
      });

      await test.step('scaled choices in recipe detail and guided cooking', async () => {
        stage = 'detail: measured choices and adjustments';
        await page.goto(`/recipes/${replacement.recipe_uuid}?from=recipes`);
        const detail = page.getByTestId('recipe-detail-page');
        await detail.getByRole('button', { name: 'Increase yield' }).click();
        const amounts = ['2½–3¾ tbsp', '1¼–2½ cups', '⅝–1¼ tsp', '1¼–2½ tsp'];
        await expect(detail.locator('.detail-step-text strong')).toHaveText(amounts);
        await expect(detail).not.toContainText('0.5 - 1 tsp');
        await detail.getByRole('button', { name: 'Start cooking', exact: true }).click();
        const cooking = page.locator('.cooking-guide');
        await expect(cooking.locator('.cooking-direction strong')).toHaveText(amounts);
        await expect(cooking).not.toContainText('0.5 - 1 tsp');
        await cooking.getByRole('button', { name: 'Exit', exact: true }).click();
        await expect(cooking).toBeHidden();
      });

      await test.step('cards: invalid admission retains draft; retry writes real DB', async () => {
        await page.goto('/recipes');
        const trigger = await cardMenu(main, 'Add to shopping list');
        await expect(yieldControl()).toHaveValue('4');
        await shoppingDialog().getByRole('button', { name: `Increase yield for ${main.name}` }).click();
        await expect(yieldControl()).toHaveValue('5');
        await shoppingDialog().getByRole('button', { name: `Reset changes for ${main.name}` }).click();
        await expect(yieldControl()).toHaveValue('4');
        if (viewport.width === 390) {
          stage = 'shopping selector: enlarged text';
          const root = page.locator('html');
          const originalSize = await root.evaluate(el => el.style.fontSize);
          try {
            await root.evaluate(el => { el.style.fontSize = '200%'; });
            const last = shoppingDialog().getByRole('checkbox', { name: /ingredient 4$/ });
            const checked = await last.isChecked();
            await last.setChecked(!checked);
            await last.setChecked(checked);
            await expect.poll(() => shoppingDialog().evaluate(el => el.scrollWidth - el.clientWidth))
              .toBeLessThanOrEqual(1);
          } finally {
            await root.evaluate((el, size) => { el.style.fontSize = size; }, originalSize);
          }
          stage = 'shopping selector: reset after enlarged text';
        }
        await yieldControl().fill('5');
        await shoppingDialog().getByRole('button', { name: 'Deselect all', exact: true }).click();
        for (const ordinal of [1, 3]) {
          await shoppingDialog().getByRole('checkbox',
            { name: new RegExp(`ingredient ${ordinal}$`) }).check();
        }
        const before = await readShopping();
        await page.route('**/api/shopping', route => route.fulfill({
          status: 400,
          contentType: 'application/json', body: '{"status":"InvalidInput"}'
        }));
        await submit(2);
        await expect(shoppingDialog().getByRole('alert')).toBeVisible();
        await assertSaved();
        expect(await readShopping()).toEqual(before);
        await page.unroute('**/api/shopping');
        await submit(2);
        await expect(shoppingDialog()).toHaveCount(0);
        await expect(trigger).toBeFocused();
        await expect.poll(async () => (await readShopping()).document
          .recipeEntries[main.id]?.selectedServings).toBe(5);
        const saved = (await readShopping()).document;
        expect(saved.recipeEntries[main.id].ingredients).toHaveLength(2);
        expect(saved.recipeEntries[main.id].sourceEvidence?.occurrences
          .map(item => item.ordinal)).toEqual([0, 2]);
        expect(saved.manualItems).toEqual(document.manualItems);
      });
      checks.push('cards-selection-failure-retry');

      await test.step('selector read error is retryable without replacing saved data', async () => {
        const observe = async () => {
          readRecovery.dialogPresent = await shoppingDialog().count() === 1;
          readRecovery.alertPresent = await shoppingDialog().getByRole('alert').count() > 0;
          const retry = shoppingDialog().getByRole('button', { name: 'Retry', exact: true });
          readRecovery.retryEnabled = await retry.count() === 1 ? await retry.isEnabled() : null;
          if (await yieldControl().count() === 1) {
            const value = await yieldControl().inputValue();
            readRecovery.restoredYield = /^[0-9]{1,4}$/.test(value) ? Number(value) : null;
          }
          const ingredients = await shoppingDialog().getByRole('checkbox', {
            name: /ingredient [1-4]$/,
          }).all();
          if (ingredients.length) {
            const selected = await Promise.all(ingredients.map(control => control.isChecked()));
            readRecovery.selectedIngredientCount = selected.filter(Boolean).length;
          }
        };
        try {
          stage = 'read-recovery: baseline read';
          const before = await readShopping();
          stage = 'read-recovery: intercept and reload';
          await page.route('**/rest/v1/shopping_list*', route => {
            readRecovery.interceptions++;
            return route.fulfill({ status: 503, contentType: 'application/json',
              body: '{"message":"Qualification read unavailable"}' });
          });
          await page.reload();
          stage = 'read-recovery: reopen selector';
          const trigger = await cardMenu(main, 'Add to shopping list');
          stage = 'read-recovery: expect read-error alert';
          // SDK: 3 query attempts x (1s + 2s + 4s), plus Query's 1s + 2s = 24s.
          // Allow 16s for the 12 locally intercepted responses and UI settling.
          // Only this persistent-503 terminal-error assertion needs the 40s budget.
          await expect(shoppingDialog().getByRole('alert')).toContainText(
            'Could not load your shopping selections', { timeout: 40_000 });
          await observe();
          stage = 'read-recovery: remove fault and click Retry';
          await page.unroute('**/rest/v1/shopping_list*');
          await shoppingDialog().getByRole('button', { name: 'Retry', exact: true }).click();
          stage = 'read-recovery: expect saved yield and ingredient ordinals';
          await assertSaved();
          await observe();
          stage = 'read-recovery: expect bounds, cancel and trigger focus';
          await cancelFocus(trigger);
          readRecovery.triggerFocused = await trigger.evaluate(node => node === globalThis.document.activeElement);
          stage = 'read-recovery: expect unchanged persisted state';
          expect(await readShopping()).toEqual(before);
          stage = 'read-recovery: complete';
        } finally {
          // Fixed booleans/counts only. Observation must not replace the original exception.
          try { await observe(); } catch { /* Retain available safe observations. */ }
        }
      });
      checks.push('shopping-read-recovery');
      stage = 'browser acceptance';

      await test.step('lost real execute response reuses admission and applies once', async () => {
        const trigger = await cardMenu(main, 'Add to shopping list');
        stage = 'response loss: edit yield';
        await yieldControl().fill('6');
        stage = 'response loss: read current list';
        const before = await readShopping();
        let lost = false;
        const operations = new Set<string>();
        await page.route('**/api/shopping', async route => {
          const body: unknown = route.request().postDataJSON();
          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            throw new Error('Unexpected qualification command shape');
          }
          const command = body as Record<string, unknown>;
          if (typeof command.operationId === 'string') operations.add(command.operationId);
          if (command.phase === 'execute' && !lost) {
            lost = true;
            const response = await route.fetch();
            expect(response.ok()).toBe(true);
            return route.abort('failed');
          }
          return route.continue();
        });
        stage = 'response loss: submit';
        await submit(2, 'Update');
        stage = 'response loss: selector closed';
        await expect(shoppingDialog()).toHaveCount(0);
        stage = 'response loss: focus returned';
        await expect(trigger).toBeFocused();
        stage = 'response loss: verify one operation';
        await page.unroute('**/api/shopping');
        expect(lost).toBe(true);
        expect(operations.size).toBe(1);
        stage = 'response loss: verify saved selection';
        const after = await readShopping();
        expect(after.contentRevision).toBe(before.contentRevision + 1);
        expect(after.document.recipeEntries[main.id].selectedServings).toBe(6);
        expect(after.document.recipeEntries[main.id].ingredients).toHaveLength(2);
        await cardMenu(main, 'Add to shopping list');
        stage = 'response loss: restore yield';
        await yieldControl().fill('5');
        stage = 'response loss: submit';
        await submit(2, 'Update');
        stage = 'response loss: selector closed';
        await expect(shoppingDialog()).toHaveCount(0);
        stage = 'response loss: focus returned';
        await expect(trigger).toBeFocused();
      });
      checks.push('shopping-response-loss-dedup');

      await test.step('detail and print entry preserve selection and trigger focus', async () => {
        stage = 'detail: open Edit menu action';
        const editTrigger = await cardMenu(main, 'Edit recipe');
        stage = 'detail: Edit dialog visible';
        await expect(page.getByRole('dialog', { name: 'Edit Recipe', exact: true })).toBeVisible();
        stage = 'detail: cancel Edit dialog';
        await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
        stage = 'detail: Edit trigger focus restored';
        await expect(editTrigger).toBeFocused();
        stage = 'detail: open Print menu action';
        await cardMenu(main, 'Print recipe');
        stage = 'detail: page visible';
        await expect(page.getByTestId('recipe-detail-page')).toBeVisible();
        stage = 'detail: recipe heading visible';
        await expect(page.getByRole('heading', { level: 1, name: main.name })).toBeVisible();
        stage = 'detail: recipe details and keyboard return';
        const detail = page.getByTestId('recipe-detail-page');
        const more = detail.getByRole('button', { name: 'More', exact: true });
        await more.click();
        await page.getByRole('menuitem', { name: 'Recipe details' }).click();
        const metadata = page.getByRole('dialog', { name: 'Recipe details' });
        await expect(metadata).toContainText('Original yield');
        await page.keyboard.press('Escape');
        await expect(more).toBeFocused();
        stage = 'detail: verify original yield';
        const yieldGroup = detail.getByRole('group', { name: 'Adjust yield' });
        await expect(yieldGroup).toContainText('4 servings');
        for (let index = 0;index < 5;index++) {
          stage = 'detail: increase displayed yield';
          await page.getByRole('button', { name: 'Increase yield', exact: true }).click();
        }
        stage = 'detail: verify displayed yield';
        await expect(yieldGroup).toContainText('9 servings');
        const trigger = page.getByRole('button', { name: 'Add to Shopping List', exact: true });
        stage = 'detail: open Shopping selector';
        await trigger.click();
        stage = 'detail: saved Shopping selection';
        await assertSaved();
        stage = 'detail: cancel Shopping selector';
        await cancelFocus(trigger);
        stage = 'detail: page geometry';
        await geometry(page);
      });
      checks.push('detail-saved-selection');

      await test.step('Planner/Dashboard saved selector and cooked inclusion', async () => {
        stage = 'planner: navigate';
        await page.goto('/planner');
        const trigger = page.getByRole('button', {
          name: `Add ${main.name} ingredients to Shopping`, exact: true,
        });
        stage = 'planner: open meal Shopping selector';
        await trigger.click();
        stage = 'planner-dashboard: saved Shopping selection';
        await assertSaved();
        stage = 'planner: cancel meal selector';
        await cancelFocus(trigger);
        const fullWeek = page.getByRole('button', {
          name: 'Shop week: add planned meal ingredients to shopping', exact: true,
        });
        stage = 'planner: focus full-week Shopping trigger';
        await fullWeek.focus();
        stage = 'planner: open full-week selector with keyboard';
        await page.keyboard.press('Enter');
        await expect(shoppingDialog().getByRole('button', { name: 'By aisle', exact: true }))
          .toHaveAttribute('aria-pressed', 'true');
        // The two new meals share purchases with the saved main recipe.
        // Explicitly include those purchases before inspecting the per-recipe quantities.
        const listed = shoppingDialog().getByRole('button', { name: 'Check all in On list', exact: true });
        await expect(listed).toBeVisible();
        await listed.click();
        await shoppingDialog().getByRole('button', { name: 'By recipe', exact: true }).click();
        const savedMeal = shoppingDialog().getByRole('checkbox', { name: main.name, exact: true });
        await expect(savedMeal).not.toBeChecked();
        await savedMeal.check();
        stage = 'planner: full-week main saved yield';
        await expect(yieldControl()).toHaveValue('5');
        stage = 'planner: full-week cooked yield';
        await expect(shoppingDialog().getByRole('spinbutton', {
          name: `Selected yield for ${cooked.name}`, exact: true,
        })).toHaveValue('8');
        stage = 'planner: full-week selector geometry';
        await geometry(page, shoppingDialog());
        stage = 'planner: submit full-week Shopping selection';
        // Main retains two selected ordinals; cooked and unassigned each include all four.
        await submit(10);
        stage = 'planner: full-week selector closed';
        await expect(shoppingDialog()).toHaveCount(0);
        stage = 'planner: cooked contribution persisted';
        expect((await readShopping()).document.recipeEntries[cooked.id].selectedServings).toBe(8);
        stage = 'dashboard: navigate';
        await page.goto('/dashboard');
        const dashboardTrigger = page.getByRole('region', {
          name: 'Today’s meals', exact: true,
        }).getByRole('button', {
          name: `Meal actions for ${main.name}`, exact: true,
        });
        stage = 'dashboard: unique Today meal menu';
        await expect(dashboardTrigger).toHaveCount(1);
        stage = 'dashboard: open meal menu';
        await dashboardTrigger.click();
        stage = 'dashboard: select Shopping menu action';
        await page.getByRole('menuitem', { name: 'Add to shopping', exact: true }).click();
        stage = 'planner-dashboard: saved Shopping selection';
        await assertSaved();
        stage = 'dashboard: cancel meal selector';
        await cancelFocus(dashboardTrigger);
      });
      checks.push('planner-dashboard-focus');

      await test.step('return week survives detail/back/reload and failed plan read', async () => {
        stage = 'return week: navigate Planner';
        await page.goto('/planner');
        stage = 'return week: select next week';
        await page.getByRole('button', { name: 'Next week', exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`/planner\\?week=${fixtureWeek(7)}$`));
        const selectedURL = page.url();
        stage = 'return week: open recipe detail';
        await page.locator('.planner-meal-title').filter({ hasText: main.name }).click();
        stage = 'return week: detail visible';
        await expect(page.getByTestId('recipe-detail-page')).toBeVisible();
        stage = 'return week: back to Planner';
        await page.getByRole('button', { name: 'Back to planner', exact: true }).click();
        stage = 'return week: returned URL';
        await expect(page).toHaveURL(selectedURL);
        stage = 'return week: reload returned week';
        await page.reload();
        stage = 'return week: returned meals visible';
        await expect(page.locator('.planner-meal-card')).toHaveCount(3);
        stage = 'return week: read saved plan';
        const before = await readPlan(fixtureWeek(7));
        stage = 'return week: inject failed plan read';
        await page.route('**/rest/v1/weekly_plans*', route => route.fulfill({
          status: 503,
          contentType: 'application/json', body: '{"message":"Qualification plan unavailable"}'
        }));
        stage = 'return week: reload failed read';
        await page.reload();
        stage = 'return week: read error visible';
        // Four Query attempts each exhaust the SDK's 1s/2s/4s backoff;
        // Query adds another 1s/2s/4s. Measured terminal error: 35.28s.
        await expect(page.getByText("Couldn't load this week's plan.", { exact: false }))
          .toBeVisible({ timeout: 45_000 });
        stage = 'return week: no Add meal on read failure';
        await expect(page.getByRole('button', { name: 'Add meal', exact: true })).toHaveCount(0);
        stage = 'return week: restore plan reads';
        await page.unroute('**/rest/v1/weekly_plans*');
        stage = 'return week: retry plan read';
        await page.getByRole('button', { name: 'Retry', exact: true }).click();
        stage = 'return week: recovered meals visible';
        await expect(page.locator('.planner-meal-card')).toHaveCount(3);
        stage = 'return week: recovered URL';
        await expect(page).toHaveURL(selectedURL);
        stage = 'return week: recovered plan unchanged';
        expect(await readPlan(fixtureWeek(7))).toEqual(before);
        stage = 'Today: return to current week without filtering days';
        await page.getByRole('button', { name: 'Today', exact: true }).click();
        await expect(page).toHaveURL(/\/planner$/);
        await expect(page.locator('[data-day-date]')).toHaveCount(7);
        await expect(page.locator(`[data-day-date="${fixtureNow.toISOString().slice(0, 10)}"]`))
          .toBeFocused();
      });
      checks.push('planner-return-week-read-retry');

      await test.step('real Planner move, cooked Undo, remove Undo, swap retry', async () => {
        await page.goto('/planner');
        const duplicateBefore = await readPlan();
        await page.getByRole('button', { name: 'Add meal', exact: true }).click();
        await page.getByRole('dialog').getByRole('textbox', { name: 'Search recipes to add' })
          .fill(main.name);
        await page.getByRole('dialog').getByRole('button').filter({ hasText: main.name }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Add to plan', exact: true })
          .click();
        await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
        expect(await readPlan()).toEqual(duplicateBefore);
        await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
        const meal = () => page.locator('.planner-meal-card').filter({ hasText: main.name });
        await meal().getByRole('button', { name: `More actions for ${main.name}`, exact: true }).click();
        await page.getByRole('menuitem', { name: 'Move meal', exact: true }).click();
        const moveDay = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][(today + 1) % 7];
        await page.getByRole('menuitem', { name: new RegExp(`^${moveDay}, `) }).click();
        await expect.poll(async () => {
          const assignments = (await readPlan()).day_assignment_recipe_uuids;
          if (!assignments || typeof assignments !== 'object' || Array.isArray(assignments)) {
            throw new Error('Expected canonical assignment map');
          }
          return assignments[main.id];
        }).not.toBe(today);
        await meal().getByRole('button', { name: `Mark ${main.name} as cooked`, exact: true })
          .click();
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect.poll(async () => (await readPlan()).made_recipe_uuids).toEqual([cooked.id]);
        await meal().getByRole('button', { name: `More actions for ${main.name}`, exact: true }).click();
        await page.getByRole('menuitem', { name: `Remove ${main.name} from plan`, exact: true })
          .click();
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect.poll(async () => (await readPlan()).recipe_uuids).toContain(main.id);
        const before = await readPlan();
        await meal().getByRole('button', { name: `Swap ${main.name}`, exact: true }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('textbox', { name: 'Search recipes to swap', exact: true })
          .fill(replacement.name);
        await page.route('**/rest/v1/rpc/replace_planned_recipe', route => route.fulfill({
          status: 503, contentType: 'application/json',
          body: '{"message":"Qualification swap unavailable"}',
        }));
        await dialog.getByRole('button', { name: `Swap with ${replacement.name}`, exact: true })
          .click();
        await expect(dialog.getByRole('alert')).toBeVisible();
        expect(await readPlan()).toEqual(before);
        await page.unroute('**/rest/v1/rpc/replace_planned_recipe');
        await dialog.getByRole('button', { name: `Swap with ${replacement.name}`, exact: true })
          .click();
        await expect(dialog).toHaveCount(0);
        await expect.poll(async () => (await readPlan()).recipe_uuids).toContain(replacement.id);
        expect((await readPlan()).recipe_uuids).not.toContain(main.id);
        await geometry(page);
      });
      checks.push('planner-move-cook-remove-swap');

      await test.step('global history Undo fails, retries only its captured row, prevents overlap',
        async () => {
          await page.goto('/recipes');
          const planBefore = await readPlan();
          const before = await readHistory();
          await cardMenu(main, 'Mark made');
          await expect.poll(async () => (await readHistory()).length).toBe(before.length + 1);
          const added = (await readHistory()).find(row => !before.some(old => old.id === row.id));
          if (!added) throw new Error('Expected exact created history identity');
          await page.route('**/rest/v1/recipe_history*', route => {
            if (route.request().method() !== 'DELETE') return route.continue();
            return route.fulfill({
              status: 503, contentType: 'application/json',
              body: '{"message":"Qualification Undo unavailable"}'
            });
          });
          await page.getByRole('button', { name: 'Undo', exact: true }).click();
          await expect(page.getByRole('button', { name: 'Retry Undo', exact: true })).toBeVisible();
          expect((await readHistory()).some(row => row.id === added.id)).toBe(true);
          stage = 'history: seed newer exact row as its authenticated owner';
          const newer = await primary.client.from('recipe_history').insert({
            user_id: primary.id, recipe_uuid: main.id,
          }).select('id').single();
          requireResult(newer.error, newer.data, 'seed newer exact history row');
          await page.unroute('**/rest/v1/recipe_history*');
          let deletes = 0;
          const pending = new Promise<void>(resolve => { releasePending = resolve; });
          await page.route('**/rest/v1/recipe_history*', async route => {
            if (route.request().method() !== 'DELETE') return route.continue();
            deletes++;
            const url = new URL(route.request().url());
            expect(url.searchParams.get('id')).toBe(`eq.${added.id}`);
            expect(url.searchParams.get('user_id')).toBe(`eq.${primary.id}`);
            await pending;
            return route.continue();
          });
          const retry = page.getByRole('button', { name: 'Retry Undo', exact: true });
          await retry.click();
          await expect(page.getByRole('button', { name: 'Retrying Undo…', exact: true }))
            .toBeDisabled();
          await page.keyboard.press('Enter');
          await page.keyboard.press('Enter');
          expect(deletes).toBe(1);
          releasePending!();
          await expect.poll(async () => (await readHistory()).some(row => row.id === added.id))
            .toBe(false);
          expect((await readHistory()).some(row => row.id === newer.data!.id)).toBe(true);
          expect(await readPlan()).toEqual(planBefore);
          await page.unroute('**/rest/v1/recipe_history*');
        });
      checks.push('history-exact-undo-retry');

      await test.step('server stale-source rejection retains draft/list', async () => {
        await cardMenu(main, 'Add to shopping list');
        await assertSaved();
        const before = await readShopping();
        const updated = await admin.from('recipes').update({ servings: 7 })
          .eq('recipe_uuid', main.id)
          .eq('user_id', primary.id);
        requireResult(updated.error, true, 'change disposable recipe behind cached selector');
        await submit(2, 'Update');
        await expect(shoppingDialog().getByRole('alert')).toBeVisible();
        await expect(yieldControl()).toHaveValue('5');
        expect(await readShopping()).toEqual(before);
        await shoppingDialog().getByRole('button', { name: 'Cancel', exact: true }).click();
        await page.reload();
        await cardMenu(main, 'Add to shopping list');
        await expect(shoppingDialog()).toBeVisible();
        await geometry(page, shoppingDialog());
        await shoppingDialog().getByRole('button', { name: 'Cancel', exact: true }).click();
      });
      checks.push('shopping-stale-source');
      stage = 'recipe sort and imported metadata';
      await page.goto('/recipes');
      const sortControl = () => page.getByRole('combobox', { name: 'Sort recipes' });
      await sortControl().click();
      await page.getByRole('option', { name: 'Name (A-Z)', exact: true }).click();
      await expect(page).toHaveURL(/\/recipes\?sort=name$/);
      await page.goto('/planner');
      await page.goto('/recipes');
      await expect(sortControl()).toContainText('Name (A-Z)');
      await expect(page).toHaveURL(/\/recipes\?sort=name$/);
      await page.reload();
      await expect(sortControl()).toContainText('Name (A-Z)');
      await expect(page).toHaveURL(/\/recipes\?sort=name$/);
      const reopened = await context.newPage();
      await reopened.goto('/recipes');
      await expect(reopened.getByRole('combobox', { name: 'Sort recipes' })).toContainText('Name (A-Z)');
      await reopened.close();
      await sortControl().click();
      await page.getByRole('option', { name: 'Recently Made', exact: true }).click();
      await expect(page).toHaveURL(/\/recipes$/);
      await page.goto('/recipes');
      await expect(sortControl()).toContainText('Recently Made');
      await page.getByRole('button', { name: 'Add recipe', exact: true }).click();
      const importDialog = page.getByRole('dialog').first();
      const importedName = 'Qualification Thai Basil Fried Rice';
      await importDialog.getByLabel('Recipe text', { exact: true }).fill(
        `# ${importedName}\nServings: 4\nCategory: Chicken\nTags: Asian, Family\n` +
        'Prep Time: 20 minutes\nCook Time: 20 minutes\n\n## Ingredients\n1 cup rice\n\n## Instructions\n1. Cook.'
      );
      await importDialog.getByRole('button', { name: 'Review recipe', exact: true }).click();
      await expect(importDialog.getByTestId('replacement-review')).toContainText('chicken');
      await importDialog.getByText('Photo, tags & other details', { exact: false }).click();
      await expect(importDialog.getByTestId('replacement-review')).toContainText('Asian, Family');
      await importDialog.getByRole('button', { name: 'Save Recipe', exact: true }).click();
      await expect(importDialog).toBeHidden();
      const readImported = async () => {
        const result = await primary.client.from('recipes').select('*')
          .eq('user_id', primary.id).eq('name', importedName).single();
        requireResult(result.error, result.data, 'read imported metadata');
        return result.data!;
      };
      const imported = await readImported();
      expect(imported.category).toBe('chicken');
      expect(imported.tags).toEqual(['Asian', 'Family']);
      await page.goto(`/recipes/${imported.recipe_uuid}?from=recipes`);
      await page.getByTestId('recipe-detail-page').getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Edit recipe', exact: true }).click();
      await importDialog.getByRole('tab', { name: 'Replace text', exact: true }).click();
      await importDialog.getByLabel('Recipe text', { exact: true }).fill(
        `# ${importedName}\nServings: 4\nCategory: Beef\nTags: Quick\n\n## Ingredients\n1 cup rice\n6 g salt\n2 tbsp olive oil\n\n## Instructions\n1. Mix rice, salt and olive oil. Fold in 4 egg whites. Form approximately 8–12 meatballs.\n2. Rest for 3 minutes.`
      );
      await importDialog.getByRole('button', { name: 'Review changes', exact: true }).click();
      const preview = importDialog.getByTestId('replacement-review');
      await expect(preview).toContainText('Quick');
      await expect(preview.locator('[data-ingredient-group] li strong')).toHaveText(['1 cup', '6 g', '2 tbsp']);
      await preview.getByRole('button', { name: 'Edit instructions', exact: true }).click();
      await importDialog.getByLabel('Instruction group 1 step 2', { exact: true }).fill('Rest for 2 minutes.');
      await importDialog.getByRole('button', { name: 'Return to preview', exact: true }).click();
      await expect(preview).toContainText('Rest for 2 minutes.');
      expect((await readImported()).category).toBe('chicken');
      await importDialog.getByRole('button', { name: 'Save changes', exact: true }).click();
      await expect(importDialog).toBeHidden();
      expect((await readImported()).category).toBe('beef');
      expect((await readImported()).tags).toEqual(['Quick']);
      await page.reload();
      stage = 'detail: inline quantity after replacement and reload';
      const replaced = page.getByTestId('recipe-detail-page');
      await replaced.getByRole('link', { name: 'Instructions', exact: true }).click();
      const inline = replaced.locator('.detail-step-text strong');
      await expect(inline).toHaveText(['1 cup', '6 g', '2 tbsp', '4', '8–12']);
      const scaled = ['1¼ cups', '7.5 g', '2½ tbsp'];
      await replaced.getByRole('button', { name: 'Increase yield' }).click();
      await expect(inline).toHaveText([...scaled, '5', '10–15']);
      await expect(replaced.locator('.detail-step-text').first()).toContainText('Fold in 5 egg whites. Form approximately 10–15 meatballs.');
      await replaced.getByRole('link', { name: 'Ingredients', exact: true }).click();
      await expect(replaced.locator('.detail-amount')).toHaveText(scaled);
      stage = 'guided cooking: replacement, timer, resume, history and Undo';
      const historyBeforeCooking = await readHistory();
      await replaced.getByRole('button', { name: 'Start cooking', exact: true }).click();
      const guide = page.locator('.cooking-guide');
      await expect(guide.locator('.cooking-direction strong')).toHaveText([...scaled, '5', '10–15']);
      await expect(guide.locator('.cooking-direction')).toContainText('5 egg whites');
      await expect(guide.getByText('egg whites', { exact: true })).toBeVisible();
      await expect(guide.locator('.detail-amount')).toHaveText([...scaled, '5']);
      await guide.getByRole('button', { name: 'Next step' }).click();
      await guide.getByRole('button', { name: 'Start timer for 2 minutes' }).click();
      await guide.getByRole('button', { name: 'Recipe', exact: true }).click();
      await expect(replaced.getByRole('timer')).toBeVisible();
      await page.reload();
      await replaced.getByRole('button', { name: 'Resume cooking' }).click();
      await expect(guide.getByRole('timer')).toBeVisible();
      await expect(guide.locator('.cooking-direction')).toContainText('Rest for');
      await guide.getByRole('button', { name: 'Previous', exact: true }).click();
      await expect(guide.locator('.detail-amount')).toHaveText([...scaled, '5']);
      await guide.getByRole('button', { name: 'Next step' }).click();
      expect(await readHistory()).toEqual(historyBeforeCooking);
      await guide.getByRole('button', { name: 'Mark made', exact: true }).click();
      await expect(guide).toBeHidden();
      const undoCooking = page.getByRole('button', { name: 'Undo', exact: true });
      await expect(undoCooking).toBeVisible();
      expect((await readHistory()).filter(row => row.recipe_uuid === imported.recipe_uuid)).toHaveLength(1);
      await undoCooking.click();
      await expect.poll(readHistory).toEqual(historyBeforeCooking);
      await page.getByTestId('recipe-detail-page').getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Edit recipe', exact: true }).click();
      await importDialog.getByRole('tab', { name: 'Replace text', exact: true }).click();
      await importDialog.getByLabel('Recipe text', { exact: true }).fill(
        `# ${importedName}\n\n## Ingredients\n1 cup rice\n\n## Instructions\n1. Serve.`
      );
      await importDialog.getByRole('button', { name: 'Review changes', exact: true }).click();
      await importDialog.getByRole('button', { name: 'Save changes', exact: true }).click();
      await expect(importDialog).toBeHidden();
      expect((await readImported()).category).toBe('beef');
      expect((await readImported()).tags).toEqual(['Quick']);
      stage = 'detail: partial replacement retains instructions and packet quantities';
      await replaced.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Edit recipe', exact: true }).click();
      await importDialog.getByRole('tab', { name: 'Replace text', exact: true }).click();
      await importDialog.getByLabel('Recipe text', { exact: true }).fill(
        `# ${importedName}\n\n## Ingredients\n1 packet of active dry yeast\n2 (7 g) packets of seasoning`
      );
      await importDialog.getByRole('button', { name: 'Review changes', exact: true }).click();
      await expect(preview).toContainText('Existing instructions kept.');
      await expect(preview).not.toContainText('No instructions found');
      await expect(preview).toContainText('Serve.');
      await expect(preview.locator('[data-ingredient-group] li strong')).toHaveText(['1 packet', '2 (7 g) packets']);
      await importDialog.getByRole('button', { name: 'Save changes', exact: true }).click();
      await expect(importDialog).toBeHidden();
      const partial = await readImported();
      expect(partial.instruction_sections).toMatchObject([{ steps: ['Serve.'] }]);
      expect(partial.ingredient_sections).toMatchObject([{ ingredients: [
        { item: 'active dry yeast', unit: 'packet', amount: 1 },
        { item: 'seasoning', unit: '(7 g) packets', amount: 2 },
      ] }]);
      checks.push('recipe-sort-and-import-metadata');

      await test.step('shopping checkoffs preserve touch targets through a delayed save', async () => {
        stage = 'shopping checkoffs: open owned list and add fixture rows';
        await page.goto('/shopping');
        const names = ['qualification plum', 'qualification pear', 'qualification peach', 'qualification radish'];
        const addForm = page.getByRole('form', { name: 'Add shopping item', exact: true });
        await addForm.getByRole('textbox', { name: 'Item name', exact: true }).fill(names.join(', '));
        await addForm.getByRole('button', { name: 'Add item', exact: true }).click();
        const manualIds = new Map<string, string>();
        await expect.poll(async () => {
          const state = await readShopping();
          for (const item of state.document.manualItems) {
            if (names.includes(item.displayName)) manualIds.set(item.displayName, item.id);
          }
          return manualIds.size;
        }).toBe(names.length);
        const projectedBefore = projectShoppingDocument((await readShopping()).document, []).items;
        const watched = names.map(name => {
          const id = manualIds.get(name);
          const row = projectedBefore.find(item => item.manualId === id || item.requirements?.some(part => part.manualId === id));
          if (!row) throw new Error('Shopping fixture row was not projected');
          return row.rowRef;
        });
        const buttons = watched.map(ref => page.getByTestId(`shopping-row-${ref}`).locator('[data-checkbox]'));
        for (const button of buttons) await expect(button).toBeVisible();
        await page.evaluate(() => globalThis.document.fonts.ready.then(() => undefined));
        // Center the four adjacent rows above mobile bottom navigation.
        await buttons[1].evaluate(button => button.scrollIntoView({ block: 'center' }));
        const positions = () => page.locator('[data-shopping-row-id] [data-checkbox]').evaluateAll(
          nodes => Object.fromEntries(nodes.map(node => [
            node.closest<HTMLElement>('[data-shopping-row-id]')!.dataset.shoppingRowId,
            node.getBoundingClientRect().top,
          ]))
        );
        const baseline = await positions();
        const unchanged = async () => {
          const actual = await positions();
          for (const key of watched) expect(actual[key]).toBeCloseTo(baseline[key], 0);
        };
        const before = await readShopping();
        let release!: () => void;
        const pending = new Promise<void>(resolve => { release = resolve; });
        await page.route('**/api/shopping', async route => {
          await pending;
          await route.continue();
        });
        try {
          stage = 'shopping checkoffs: rapid positional taps while saving is held';
          const boxes = await Promise.all(buttons.map(button => button.boundingBox()));
          for (const index of [0, 1, 2]) {
            const box = boxes[index];
            if (!box) throw new Error('Shopping checkoff target unavailable');
            const x = box.x + box.width / 2;
            const y = box.y + box.height / 2;
            if (viewport.width < 768) await page.touchscreen.tap(x, y);
            else await page.mouse.click(x, y);
          }
          await expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
          await expect(buttons[1]).toHaveAttribute('aria-pressed', 'true');
          await expect(buttons[2]).toHaveAttribute('aria-pressed', 'true');
          await expect(buttons[3]).toHaveAttribute('aria-pressed', 'false');
          await unchanged();
        } finally {
          release();
        }
        stage = 'shopping checkoffs: confirm persisted check state and stable position';
        for (const button of buttons) await expect(button).not.toHaveAttribute('aria-busy', 'true');
        await expect.poll(async () => (await readShopping()).contentRevision).toBe(before.contentRevision + 3);
        const after = await readShopping();
        const projected = projectShoppingDocument(after.document, []).items;
        expect(watched.map(id => projected.find(row => row.rowRef === id)?.checked))
          .toEqual([true, true, true, false]);
        await unchanged();
        await page.unroute('**/api/shopping');

        stage = 'shopping checkoffs: undo a saved check without moving its row';
        if (viewport.width < 768) await buttons[1].tap();
        else await buttons[1].click();
        await expect(buttons[1]).toHaveAttribute('aria-pressed', 'false');
        await expect(buttons[1]).not.toHaveAttribute('aria-busy', 'true');
        await expect.poll(async () => {
          const saved = await readShopping();
          return projectShoppingDocument(saved.document, []).items.find(row => row.rowRef === watched[1])?.checked;
        }).toBe(false);
        await unchanged();

        if (viewport.width < 768) {
          stage = 'shopping checkoffs: mobile jump dropdown and scroll';
          const jump = page.getByLabel('Jump to', { exact: true });
          const categories = await jump.locator('option').evaluateAll(nodes =>
            nodes.map(node => (node as HTMLOptionElement).value)
          );
          expect(categories.length).toBeGreaterThan(1);
          for (const key of categories.slice(-2).reverse()) {
            // A native select fires change only when a different option is chosen.
            if (await jump.inputValue() === key) await jump.selectOption(categories.find(value => value !== key)!);
            await jump.selectOption(key);
            await expect(page.getByTestId(`shopping-category-${key}`)).toBeInViewport();
          }
        }
        stage = 'shopping checkoffs: an explicitly hidden row stays visible after a new check';
        await page.getByRole('button', { name: /^Hide \d+ done$/ }).click();
        await expect(buttons[0]).toHaveCount(0);
        await page.getByRole('button', { name: 'List actions' }).click();
        await page.getByRole('menuitem', { name: 'Organize items', exact: true }).click();
        await expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
        await buttons[0].click();
        await expect(buttons[0]).toHaveAttribute('aria-pressed', 'false');
        await expect(buttons[0]).not.toHaveAttribute('aria-busy', 'true');
        await page.getByRole('button', { name: 'Done', exact: true }).click();
        await expect(buttons[0]).toHaveAttribute('aria-pressed', 'false');
        await buttons[0].click();
        await expect(buttons[0]).not.toHaveAttribute('aria-busy', 'true');
        await expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
        await expect(buttons[2]).toHaveCount(0);
      });
      checks.push('shopping-stable-checkoffs');
      expect(checks).toEqual(requiredChecks);
      expect(externalRequests).toBe(0);
      witnessStatus = await snapshot(witness) === witnessBefore ? 'unchanged' : 'changed';
      expect(witnessStatus).toBe('unchanged');
      mkdirSync(directory, { recursive: true });
      await page.screenshot({
        path: path.join(directory, `${artifact}.png`), fullPage: true,
        animations: 'disabled', mask: [page.getByText(primary.email, { exact: true })]
      });
      passed = true;
    } catch (error) {
      primaryFailure = { error };
    } finally {
      try {
        // Reserve bounded teardown time even after an assertion failure/step timeout.
        info.setTimeout(info.timeout + 120_000);
        releasePending?.();
        for (const context of contexts) {
          try { await context.close(); } catch { cleanupComplete = false; }
        }
        if (owners[1] && witnessBefore) {
          try {
            witnessStatus = await snapshot(owners[1]) === witnessBefore ? 'unchanged' : 'changed';
          } catch { witnessStatus = 'snapshot-read-failed'; }
        }
        for (const value of owners) {
          let absent = false;
          try { absent = await cleanup(value, run); } catch { /* Continue other owned cleanup. */ }
          cleanupResults.push({ ownerId: value.id, absent });
          cleanupComplete = cleanupComplete && absent;
        }
        mkdirSync(directory, { recursive: true });
        writeFileSync(path.join(directory, `${artifact}.json`), JSON.stringify({
          schema: 2, sha: process.env.COMBINED_UI_EXPECTED_SHA, runId: process.env.GITHUB_RUN_ID,
          attempt: process.env.GITHUB_RUN_ATTEMPT, engine: info.project.name, viewport, checks,
          scope: 'full',
          fullAcceptance: passed && witnessStatus === 'unchanged' &&
            cleanupComplete && owners.length === 2,
          result: passed && witnessStatus === 'unchanged' && cleanupComplete && owners.length === 2
            ? 'PASS' : 'FAIL',
          readRecovery,
          stage, primaryFailure: primaryFailure !== undefined,
          failureDiagnostic: primaryFailure
            ? boundedFailureDiagnostic(primaryFailure.error, stage) : null,
          setupError: primaryFailure?.error instanceof SetupFailure
            ? { operation: primaryFailure.error.operation, code: primaryFailure.error.code }
            : { operation: 'unknown', code: 'unknown' },
          witnessStatus, cleanupComplete, owners: cleanupResults,
          limitation: 'Injected browser faults; WebKit HTTP CSP accommodation; no sharing or URL import',
        }, null, 2));
        if (!cleanupComplete || owners.length !== 2) {
          throw new Error('Qualification cleanup/owner acquisition incomplete');
        }
        if (witnessStatus !== 'unchanged') {
          throw new Error(`Qualification witness status: ${witnessStatus}`);
        }
      } catch (error) {
        teardownFailure = { error };
      }
      finishQualification(primaryFailure, teardownFailure);
    }
  });
}
