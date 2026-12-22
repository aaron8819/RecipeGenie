// Local fixture only. Load with the web tsconfig and a TypeScript loader.
// The private loopback host supplies the public key and a service-only Shopping RPC adapter.
const ROOT = require('node:path').resolve(__dirname, '..')
const { createHash, randomUUID } = require('node:crypto')
const lib = (name) => require(ROOT + '/web/src/lib/' + name + '.ts')
const { planShoppingCommand } = lib('shopping-command-planner')
const { readShoppingCommand, canonicalShoppingPayload } = lib('shopping-command')
const { shoppingDocumentToList } = lib('shopping-view')
const { readShoppingCompatibility } = lib('shopping-compatibility')
const { createEmptyShoppingDocument } = lib('shopping-document')
const { categorizeIngredient } = lib('shopping-categories')
const { manualShoppingQuantity } = lib('shopping-manual-rules')
const { parseDraft } = require(ROOT + '/web-v2/src/features/shopping/quick-add.ts')
const { rationalAmount } = require(ROOT + '/web-v2/src/domain/quantities/quantity.ts')
function display({ amount, unit }) {
  if (amount === null) return unit || ''
  if (unit === 'tsp' && amount >= 12 && amount % 6 === 0) return amount / 48 + ' cup'
  if (unit === 'oz' && amount >= 16 && amount % 4 === 0) return amount / 16 + ' lb'
  return [amount, unit].filter(Boolean).join(' ')
}
module.exports = async (req, res, apiKey, rpc) => {
  const send = (data, code = 200) =>
    res
      .writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      .end(JSON.stringify(data))
  try {
    if (
      req.method !== 'POST' ||
      req.headers.apikey !== apiKey ||
      !req.headers.authorization?.startsWith('Bearer ')
    )
      return send({}, 403)
    const headers = {
      authorization: req.headers.authorization,
      'content-type': 'application/json',
      prefer: 'return=representation',
    }
    async function request(url, options = {}) {
      const r = await fetch('http://127.0.0.1:' + url, {
        headers,
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
      if (!r.ok) throw Error('local ' + r.status + ' ' + url.split('?')[0])
      return r.json()
    }
    const user = await request('55538/user')
    if (!['willow-a@example.test', 'willow-b@example.test'].includes(user.email))
      return send({}, 403)
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 16000) return send({}, 400)
    }
    const input = JSON.parse(body),
      owner = user.id
    if (input.owner !== owner) return send({}, 403)
    const rest = (table, more = '', options) =>
      request('55539/' + table + '?user_id=eq.' + owner + more, options)
    async function read() {
      const [[row], pantry] = await Promise.all([
        rest('shopping_list'),
        rest('pantry_items', '&order=item.asc&limit=1000'),
      ])
      if (
        pantry.length >= 1000 ||
        pantry.some((p) => p.user_id !== owner) ||
        (row && row.user_id !== owner)
      )
        throw Error('invalid owner')
      const state = row
        ? readShoppingCompatibility(row.document, row.content_revision).state
        : { document: createEmptyShoppingDocument(), contentRevision: 0 }
      const list = shoppingDocumentToList(owner, state, pantry)
      return {
        row,
        entries: state.document.recipeEntries,
        pantry,
        list,
        revision: state.contentRevision,
        initialized: state.document.schemaVersion === 4,
      }
    }
    let current = await read()
    const view = () => ({
      revision: current.revision,
      finished:
        current.revision > 0 &&
        current.row?.trip_revision === current.revision &&
        !current.list.items.length &&
        !current.list.source_recipes.length &&
        !current.list.already_have.length,
      sources: Object.values(current.entries).map((e) => ({
        id: e.recipeId,
        title: e.recipeName,
        version: e.sourceEvidence?.sourceRevision,
        ordinals: e.sourceEvidence?.occurrences.map((o) => o.ordinal),
        scale: Number(e.scaleV1.numerator) / Number(e.scaleV1.denominator),
      })),
      covered: current.list.already_have.map((i) => i.item),
      pantry: current.pantry.map(({ id, item }) => ({ id, item })),
      items: current.list.items.map(({ rowId, item, quantityParts, checked }) => ({
        id: rowId,
        item,
        amount: quantityParts
          .map((q) => display(q))
          .filter(Boolean)
          .join(' + '),
        checked,
      })),
    })
    async function run(mutation, coverage, sourceSelections) {
      const command = readShoppingCommand(
        JSON.parse(
          JSON.stringify({
            protocol: 1,
            observedRevision: current.revision,
            mutation,
            tripId: current.row?.trip_id,
            sourceSelections,
            ...(mutation.type === 'complete' ? { clearUndoRequired: true } : {}),
            ...(mutation.type === 'removeRecipe'
              ? {
                  observedSelections: {
                    [mutation.recipeId]:
                      current.entries[mutation.recipeId]?.sourceEvidence?.version ?? null,
                  },
                }
              : {}),
            ...(mutation.type === 'upsertRecipes'
              ? {
                  observedSelections: Object.fromEntries(
                    mutation.entries.map((e) => [
                      e.recipeId,
                      current.entries[e.recipeId]?.sourceEvidence?.version ?? null,
                    ])
                  ),
                }
              : {}),
            ...(coverage ? { inspectedCoverage: coverage } : {}),
          })
        )
      )
      if (!command) throw Error('input')
      const args = {
        p_owner: owner,
        p_operation: randomUUID(),
        p_hash: createHash('sha256').update(canonicalShoppingPayload(command)).digest('hex'),
      }
      const admission = await rpc('admit', { ...args, p_recover: false })
      if (admission.status !== 'Admitted') throw Error('admit ' + admission.status)
      const ticket = { ...args, p_sequence: admission.sequence }
      const ctx = await rpc('command_context', ticket)
      if (ctx.status !== 'Pending') throw Error('context')
      const plan = planShoppingCommand(ctx, command)
      const result = await rpc('commit', {
        ...ticket,
        p_revision: ctx.row?.content_revision ?? null,
        p_dependency: ctx.dependencyRevision,
        p_document: plan.document,
        p_outcome: plan.outcome,
        p_action:
          mutation.type === 'undoClear'
            ? 'restoreContent'
            : ['initialize', 'pantry', 'complete'].includes(mutation.type)
            ? mutation.type
            : 'mutation',
        p_pantry_item: plan.pantryItem,
        p_recipe: null,
      })
      if (!['Applied', 'Unchanged'].includes(result.status))
        throw Error('commit ' + result.status + ' ' + plan.outcome)
      current = await read()
    }
    if (input.kind === 'read') return send(view())
    if (input.revision !== current.revision) return send({}, 409)
    if (input.kind === 'complete' || input.kind === 'undoClear') {
      if (!current.initialized || (input.kind === 'undoClear' && !view().finished))
        return send({}, 409)
      await run({ type: input.kind })
    } else if (input.kind === 'detach') {
      if (!current.list.source_recipes.includes(input.id)) return send({}, 409)
      await run({ type: 'removeRecipe', recipeId: input.id })
    } else if (input.kind === 'meals') {
      if (
        !Array.isArray(input.ids) ||
        !input.ids.length ||
        input.ids.length > 30 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(input.week)
      )
        return send({}, 400)
      const [week] = await rest('weekly_plans', '&week_date=eq.' + input.week)
      if (
        !week ||
        Number(week.scale) !== input.scale ||
        input.ids.some(
          (id) => !week.recipe_uuids.includes(id) || week.made_recipe_uuids.includes(id)
        )
      )
        return send({}, 409)
      const recipes = lib('recipe-identity').mapRecipeRows(
        await rest('recipes', '&recipe_uuid=in.(' + input.ids.join(',') + ')')
      )
      if (
        recipes.length !== input.ids.length ||
        recipes.some((r) => r.updated_at !== input.versions[r.id])
      )
        return send({}, 409)
      const { createSelectedShoppingEntry, getShoppingRecipeSnapshot } = lib('shopping-selection')
      const { getScalingBasis } = lib('recipe-quantity')
      const selections = recipes.map((r) => ({
        recipeId: r.id,
        contentSnapshot: getShoppingRecipeSnapshot(r),
        selectedYield: getScalingBasis(r.yield_metadata, r.servings) * week.scale,
        ingredientOrdinals: input.choices[r.id],
      }))
      const entries = recipes.map((r, i) => createSelectedShoppingEntry(r, selections[i]))
      if (!current.initialized) await run({ type: 'initialize' })
      await run({ type: 'upsertRecipes', entries }, undefined, selections)
      return send({ count: entries.length, skipped: 0 })
    } else if (input.kind === 'removeStock') {
      const stock = current.pantry.find((p) => p.id === input.id)
      if (!stock) return send({}, 409)
      await rest('pantry_items', '&id=eq.' + stock.id, { method: 'DELETE' })
    } else if (input.kind === 'stock' || input.kind === 'add') {
      if (typeof input.text !== 'string' || input.text.length > 3000) return send({}, 400)
      const existing =
        input.kind === 'stock'
          ? current.pantry.map((p) => p.item)
          : current.list.items.map((p) => p.item)
      const { added, duplicates } = parseDraft(input.text, existing)
      if (added.length > 30 || added.some((i) => i.name.length > 120)) return send({}, 400)
      if (input.kind === 'stock') {
        if (added.length)
          await request('55539/pantry_items', {
            method: 'POST',
            body: JSON.stringify(added.map((i) => ({ user_id: owner, item: i.name }))),
          })
      } else {
        if (added.length && !current.initialized) await run({ type: 'initialize' })
        for (const i of added) {
          const [, value, unit] = i.amount.match(/^([\d.\/ ¼½¾⅓⅔⅛⅜⅝⅞]+)(.*)$/) || ['', '', '']
          let amount = null
          if (value) {
            const q = rationalAmount(value.trim())
            amount = Number(q.numerator) / Number(q.denominator)
          }
          await run({
            type: 'addManualItem',
            item: {
              id: randomUUID(),
              displayName: i.name,
              quantity: manualShoppingQuantity(amount, unit.trim()),
              categoryKey: categorizeIngredient(i.name)[0],
              bucket: 'items',
              checked: false,
            },
          })
        }
      }
      return send({ count: added.length, skipped: duplicates.length })
    } else {
      if (!['check', 'pantry'].includes(input.kind)) return send({}, 409)
      if (!current.initialized) {
        await run({ type: 'initialize' })
        return send({}, 409)
      }
      const target = current.list.items.find((p) => p.rowId === input.id)
      if (!target) return send({}, 409)
      if (input.kind === 'check')
        await run(
          { type: 'setChecked', rowRef: target.rowId, checked: !target.checked },
          target.inspectedCoverage
        )
      else await run({ type: 'pantry', rowRef: target.rowId })
    }
    send({ count: 1, skipped: 0 })
  } catch {
    send({}, 503)
  }
}
