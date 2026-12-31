import { expect, it } from 'vitest'
import { layTable, MAX_DISHES, SLICE_GRAMS } from '@/domain/table'

it('lays out as much meat as the set really has', () => {
  for (const [people, gramsPerPerson] of [[1, 250], [2, 260], [4, 250], [12, 280]] as const) {
    const t = layTable({ category: 'grill', people, meatGrams: people * gramsPerPerson, extras: [] })
    expect(t.grams).toBe(people * gramsPerPerson)
    expect(Math.abs(t.platters.reduce((a, b) => a + b, 0) * SLICE_GRAMS - t.grams)).toBeLessThanOrEqual(SLICE_GRAMS / 2)
    expect(Math.max(...t.platters) - Math.min(...t.platters)).toBeLessThanOrEqual(1) // no plate with one lonely slice
  }
})
it('puts one dish on the table per item ordered, and says how many did not fit', () => {
  const t = layTable({ category: 'shabu', people: 2, meatGrams: 500, extras: [{ id: 'a', section: 'meat', qty: 2 }, { id: 'b', section: 'drink', qty: 20 }] })
  expect(t.dishes).toHaveLength(MAX_DISHES); expect(t.hidden).toBe(22 - MAX_DISHES); expect(new Set(t.dishes.map(d => d.key)).size).toBe(MAX_DISHES)
  expect(layTable({ category: 'grill', people: 1, meatGrams: 0, extras: [] }).platters).toEqual([])
})
