import { expect, it } from 'vitest'
import { aisleFor, parseDraft, parseItem } from './quick-add'

it('matches specific phrases and applies corrections first', () => {
  expect(aisleFor('chicken broth')).toBe('Pantry & spices')
  expect(aisleFor('Milk')).toBe('Dairy & chilled')
  expect(aisleFor('frozen green beans')).toBe('Frozen')
  expect(aisleFor('milk', { milk: 'Frozen' })).toBe('Frozen')
  expect(aisleFor('dish soap')).toBe('Household')
})
it('keeps product names and extracts optional quantities', () => {
  expect(parseItem('2% milk')).toEqual({ name: '2% milk', amount: '' })
  expect(parseItem('1 1/2 lb chicken')).toEqual({ name: 'chicken', amount: '1 1/2 lb' })
  expect(parseItem('2 bags of coffee')).toEqual({ name: 'coffee', amount: '2 bags' })
})
it('deduplicates pasted lines and current items', () => {
  expect(parseDraft('• 2 apples, APPLES\r\nGreen  beans, ', ['green beans'])).toEqual({
    added: [{ name: 'apples', amount: '2', aisle: 'Produce' }],
    duplicates: ['APPLES', 'Green  beans'],
  })
})
