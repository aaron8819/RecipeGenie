// The service can return fewer rows than requested. Read until empty or all requested keys are present.
export async function readPages<T>(
  page: (offset: number) => Promise<T[]>,
  key: (row: T) => unknown,
  maximum = Infinity
) {
  const result: T[] = []
  const seen = new Set<unknown>()
  while (result.length < maximum) {
    const rows = await page(result.length)
    if (!rows.length) break
    for (const row of rows) {
      const id = key(row)
      if (id == null || seen.has(id)) throw Error('Missing or repeated page identity')
      seen.add(id)
      result.push(row)
    }
  }
  return result
}
