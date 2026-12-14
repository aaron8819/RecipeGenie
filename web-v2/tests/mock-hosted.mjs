// In-memory transport only. No socket, real credentials or fetch fallback.
const projectRef = 'abcdefghijklmnopqrst'
const origin = 'https://' + projectRef + '.supabase.co'
const owner = 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa'
const other = 'bbbbbbbb-bbbb-4000-8000-bbbbbbbbbbbb'
const publishableKey = 'sb_publishable_synthetic_example_only'
const sessions = new Map()
const reject = (status) => new Response(null, { status })
async function send(input, init) {
  const req = new Request(input, init)
  const url = new URL(req.url)
  if (
    url.origin !== origin ||
    req.headers.get('apikey') !== publishableKey ||
    req.redirect !== 'error' ||
    req.cache !== 'no-store' ||
    req.credentials !== 'omit'
  )
    throw Error('Unexpected transport')
  if (
    url.pathname === '/auth/v1/token' &&
    url.search === '?grant_type=password' &&
    req.method === 'POST'
  ) {
    const { email, password } = await req.json()
    if (password !== 'test-only' || !email.endsWith('@example.test')) return reject(400)
    const scenario = email.split('@')[0]
    if (scenario === 'offline') return reject(503)
    const seconds = scenario === 'short' ? 6 : 600
    const claims = {
      iss: origin + '/auth/v1',
      sub: owner,
      session_id: crypto.randomUUID(),
      role: 'authenticated',
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + seconds,
    }
    const token =
      'test.' +
      Buffer.from(JSON.stringify(claims)).toString('base64url') +
      '.' +
      crypto.randomUUID()
    sessions.set('Bearer ' + token, { scenario, checks: 0, failed: false })
    return Response.json({ access_token: token, expires_in: seconds })
  }
  const state = sessions.get(req.headers.get('Authorization'))
  if (!state || req.method !== 'GET') return reject(401)
  if (url.pathname === '/auth/v1/user') {
    state.checks++
    if (state.scenario === 'revoked' && state.checks > 2) return reject(401)
    return Response.json({ id: state.scenario === 'foreign' ? other : owner })
  }
  const q = url.searchParams
  if (!state.checks || q.get('user_id') !== 'eq.' + owner || !url.pathname.startsWith('/rest/v1/'))
    return reject(403)
  if (Number(q.get('offset')) || q.has('or')) return Response.json([])
  const row = (data) => Response.json([{ user_id: owner, ...data }])
  switch (url.pathname.slice('/rest/v1/'.length)) {
    case 'recipes':
      if (state.scenario === 'retry' && !state.failed) {
        state.failed = true
        return reject(503)
      }
      return row({
        recipe_uuid: owner,
        name: 'Orchard pie',
        category: 'Dessert',
        servings: 4,
        total_time_minutes: 40,
        tags: [],
        favorite: false,
        notes: ['Serve warm'],
        ingredient_sections: [
          { label: null, ingredients: [{ item: 'apples', amount: 3, unit: '' }] },
        ],
        instruction_sections: [{ label: null, steps: ['Bake until golden.'] }],
      })
    case 'recipe_history':
      return row({ id: 1, recipe_uuid: owner, date_made: new Date().toISOString() })
    case 'user_config':
      return row({ week_start_day: 1 })
    case 'weekly_plans':
      return row({
        week_date: q.get('week_date').slice(3),
        recipe_uuids: [owner],
        day_assignment_recipe_uuids: { [owner]: 1 },
        made_recipe_uuids: [],
        scale: 1,
      })
    case 'plan_templates':
      return row({
        id: 1,
        name: 'Orchard week',
        recipe_uuids: [owner],
        day_assignment_recipe_uuids: { [owner]: 1 },
      })
    case 'shopping_list':
      return row({
        document: {
          schemaVersion: 3,
          preferences: {},
          order: [],
          recipeEntries: {},
          itemOverrides: {},
          manualItems: [
            {
              id: 'm',
              displayName: 'Apples',
              quantity: { amount: 3, unit: '' },
              bucket: 'items',
              checked: false,
            },
          ],
        },
      })
    case 'pantry_items':
      return row({ id: 'p', item: 'Cinnamon' })
    default:
      throw Error('Unexpected data request')
  }
}
globalThis.rgRehearsal = { target: { projectRef, origin, owner, publishableKey }, send }
