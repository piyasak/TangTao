import type { Section } from './labels'

export const SLICE_GRAMS = 25, PLATTER_GRAMS = 500, MAX_DISHES = 16
export interface TableItem { id: string; section: Section; qty: number }
export interface TableState { category: string; people: number; gramsPerPerson: number; extras: TableItem[] }
/** What stands on the table. Meat is counted from the set's real weight; vegetables and bowls are only there for the picture. */
export function layTable(s: TableState) {
  const grams = s.people * s.gramsPerPerson
  const platters: number[] = []
  for (let left = Math.round(grams / SLICE_GRAMS); left > 0; left -= PLATTER_GRAMS / SLICE_GRAMS) platters.push(Math.min(left, PLATTER_GRAMS / SLICE_GRAMS))
  const all = s.extras.flatMap(x => Array.from({ length: x.qty }, (_, i) => ({ key: `${x.id}:${i}`, section: x.section })))
  return { grams, platters, baskets: Math.ceil(s.people / 4), dishes: all.slice(0, MAX_DISHES), hidden: Math.max(0, all.length - MAX_DISHES) }
}
