// Narrow port of the rational and authored-display rules at 9d370e3.
// Fixtures use explicit lexemes. No inference from free text or unit conversion.
export type Measure =
  | {
      amount: string
      end?: string
      unit?: string
      packageSize?: string
      authored?: string
      qualifier?: string
    }
  | { wording: string; fixed?: boolean }

const glyphs: Record<string, string> = {
  '1/2': '½',
  '1/4': '¼',
  '3/4': '¾',
  '1/3': '⅓',
  '2/3': '⅔',
  '1/8': '⅛',
  '3/8': '⅜',
  '5/8': '⅝',
  '7/8': '⅞',
}
function parse(value: string) {
  const fraction = Object.entries(glyphs).find(([, symbol]) => value.endsWith(symbol))
  const text = fraction ? (value.slice(0, -1) + ' ' + fraction[0]).trim() : value
  const mixed = /^(?:(\d{1,8}) )?(\d{1,12})\/(\d{1,12})$/.exec(text)
  if (mixed) {
    const d = BigInt(mixed[3])
    return [BigInt(mixed[1] || 0) * d + BigInt(mixed[2]), d] as const
  }
  if (!/^\d{1,8}(?:\.\d{1,8})?$/.test(text)) throw Error('Invalid measure')
  const [whole, decimal = ''] = text.split('.')
  return [BigInt(whole + decimal), 10n ** BigInt(decimal.length)] as const
}
// Only accept legacy amounts our scaler can parse and display without guessing.
export function isScalableAmount(value: string) {
  try {
    scale(value, 1, 1)
    return true
  } catch {
    return false
  }
}
function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) {
    const r = a % b
    a = b
    b = r
  }
  return a
}
export function scale(value: string, base: number, target: number, preserve = true) {
  const [top, bottom] = parse(value)
  if (top <= 0n || bottom <= 0n) throw Error('Invalid measure')
  const a = top * BigInt(target),
    b = bottom * BigInt(base)
  return displayFraction(a, b, preserve && base === target ? value : undefined)
}
function displayFraction(a: bigint, b: bigint, original?: string) {
  const common = gcd(a, b),
    n = a / common,
    d = b / common
  if (n > 999999999999n || d > 999999999999n || n > 100000000n * d)
    throw Error('Measure outside supported range')
  if (original !== undefined) return original
  if (n % d === 0n) return String(n / d)
  const key = String(n % d) + '/' + String(d)
  const whole = n / d ? String(n / d) : ''
  return glyphs[key] ? whole + glyphs[key] : [whole, key].filter(Boolean).join(' ')
}
export function formatMeasure(
  measure: Measure,
  base: number,
  target: number,
  preserveAuthored = true
) {
  if (
    !Number.isInteger(base) ||
    base < 1 ||
    base > 10000 ||
    !Number.isInteger(target) ||
    target < 1 ||
    target > 100
  )
    throw Error('Invalid yield')
  if ('wording' in measure) {
    if (measure.fixed && target !== base) throw Error('Unparsed quantity')
    return measure.wording
  }
  const start = scale(measure.amount, base, target, preserveAuthored)
  const scaled = measure.end
    ? start + '–' + scale(measure.end, base, target, preserveAuthored)
    : start
  const amount =
    preserveAuthored && base === target && measure.authored
      ? measure.authored
      : [measure.qualifier, scaled].filter(Boolean).join(' ')
  const fixed = measure.packageSize ? '(' + measure.packageSize + ')' : ''
  const unit = measure.unit || ''
  let suffix = ''
  if (['cup', 'can', 'clove', 'slice'].includes(unit)) {
    const [n, d] = parse(measure.end ?? measure.amount)
    if (n * BigInt(target) > d * BigInt(base)) suffix = 's'
  }
  return [amount, fixed, unit + suffix].filter(Boolean).join(' ')
}
export function scaleAll(items: Measure[], base: number, target: number) {
  return items.map((item) => formatMeasure(item, base, target))
}

export function sumAmounts(values: string[]) {
  let numerator = 0n,
    denominator = 1n
  for (const value of values) {
    const [n, d] = parse(value)
    if (n <= 0n || d <= 0n) throw Error('Invalid amount')
    const sum = numerator * d + n * denominator
    const factor = gcd(sum, denominator * d)
    numerator = sum / factor
    denominator = (denominator * d) / factor
  }
  return displayFraction(numerator, denominator)
}
export function scaleMeasure(m: Measure, base: number, target: number): Measure {
  if (base === target) return m
  formatMeasure(m, base, target)
  if ('wording' in m) return m
  return {
    ...m,
    authored: undefined,
    amount: scale(m.amount, base, target),
    end: m.end ? scale(m.end, base, target) : undefined,
  }
}
export function rationalAmount(value: string) {
  const [n, d] = parse(value)
  if (n <= 0n || d <= 0n) throw Error('Invalid quantity')
  const factor = gcd(n, d)
  return { numerator: String(n / factor), denominator: String(d / factor) }
}
