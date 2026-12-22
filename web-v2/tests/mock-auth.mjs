// Playwright preload only. No listener, account or database on port 54321.
const original = globalThis.fetch
const accounts = ['apple', 'pear']
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.origin !== 'http://127.0.0.1:54321') return original(input, init)
  const req = new Request(input, init)
  if (url.pathname === '/auth/v1/token') {
    const { email, password } = await req.json()
    const user = accounts.find((a) => email === a + '@example.test')
    if (!user || password !== 'test-only') return new Response(null, { status: 400 })
    return Response.json({ access_token: 'mock-' + user })
  }
  const user = accounts.find((a) => req.headers.get('authorization') === 'Bearer mock-' + a)
  if (!user || req.method !== 'GET') return new Response(null, { status: 401 })
  const id = '00000000-0000-4000-8000-00000000000' + (accounts.indexOf(user) + 1)
  if (url.pathname === '/auth/v1/user') return Response.json({ id })
  if (url.searchParams.get('user_id') !== 'eq.' + id) return new Response(null, { status: 403 })
  if (url.pathname === '/rest/v1/user_config')
    return Response.json([{ user_id: id, week_start_day: 0 }])
  if (Number(url.searchParams.get('offset')) || url.searchParams.has('or')) return Response.json([])
  if (url.pathname === '/rest/v1/recipe_history')
    return Response.json([
      { id: 1, user_id: id, recipe_uuid: id, date_made: new Date().toISOString() },
    ])
  const filter = url.searchParams.get('recipe_uuid')
  if (filter && filter !== 'eq.' + id && filter !== 'in.(' + id + ')') return Response.json([])
  return Response.json([
    {
      user_id: id,
      recipe_uuid: id,
      name: user + ' pie',
      category: 'Dessert',
      servings: 4,
      total_time_minutes: 40,
      tags: [],
      favorite: false,
      notes: ['Private ' + user],
      ingredient_sections: [
        { label: null, ingredients: [{ item: user, amount: '1 1/2', unit: 'cup' }] },
      ],
      instruction_sections: [{ label: null, steps: ['Bake until golden.'] }],
    },
  ])
}
