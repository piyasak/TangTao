import { metresBetween, type Pin, pinOf } from '@/domain/geo'
import type { Section } from '@/domain/labels'
import { applyBp } from '@/domain/money'
import { priceOrder } from '@/domain/pricing'
import { clock, type Tx } from '../db'

export interface CatalogQuery { area?: string; category?: string; people: number; budgetSatang?: number | null; fulfillment: 'delivery' | 'pickup'; stove: boolean; slotAt?: string | null; menuId?: string | null; branchSlug?: string | null; /** Measure from here. Without an area, stores in every area are then compared. */ near?: Pin | null }
export interface SetOption {
  menuId: string; branchId: string; branchSlug: string; branchName: string; branchPhone: string; menuName: string; description: string; category: string; /** 'set' has one price for the whole set, whatever the number of people. */ per: 'person' | 'set'; /** Meat for one person, or in one whole set. */ grams: number; unitSatang: number
  slotId: string | null; slotAt: string | null; slotsLeft: number; freeStoves: number; returnDue: string | null
  perPersonSatang: number | null; mealSatang: number; depositSatang: number; totalSatang: number
  /** Straight line, when we know where the customer is. */
  distanceM: number | null
  pickup: boolean
  /** Items this store also sells one by one. */
  extras: number
  photo: { id: string; ai: 'made' | 'improved' | null } | null
  overBudget: boolean; unavailable: null | 'sold_out' | 'no_stove' | 'no_slot' | 'no_delivery' | 'no_pickup' | 'too_far'
  nextSlot: { id: string; at: string } | null
}

interface SlotRow { id: string; branch_id: string; starts_at: Date; left: number; stoves: number; return_due: Date }

export async function upcomingSlots(tx: Tx, branchIds: string[], now: Date): Promise<SlotRow[]> {
  if (!branchIds.length) return []
  return tx.q<SlotRow>(
    `select s.id, s.branch_id, s.starts_at, greatest(app.slots_left(s.id, $2), 0) as left, app.return_due(s.starts_at, b.return_time) as return_due,
       (select count(*)::int from app.free_equipment(b.id, tstzrange(s.starts_at, app.return_due(s.starts_at, b.return_time) + make_interval(mins => b.cleaning_minutes)), $2)) as stoves
     from slots s join branches b on b.id = s.branch_id
     where s.branch_id = any($1::uuid[]) and s.active and s.cutoff_at > $2 and s.starts_at < $2::timestamptz + interval '7 days' order by s.starts_at`,
    [branchIds, now])
}

/** Public catalog. Returns no private merchant data, so it runs for anonymous visitors too. */
export async function searchCatalog(tx: Tx, query: CatalogQuery) {
  const now = await clock(tx)
  const areas = await tx.q<{ slug: string; name_th: string; lat: number | null; lng: number | null }>('select slug, name_th, lat, lng from areas where active order by name_th')
  const area = areas.find(a => a.slug === query.area) ?? areas.find(a => a.slug === 'rangsit') ?? areas[0]
  const menus = await tx.q(
    `select m.id, m.name, m.description, m.category, m.grams_per_person, m.price_satang, m.price_per, m.version, b.id as branch_id, b.slug as branch_slug, b.name as branch_name, b.phone,
       b.delivery_fee_satang, b.deposit_satang, b.delivery_enabled, b.pickup_enabled, b.lat, b.lng, b.delivery_radius_m,
       (select count(*)::int from menus x where x.branch_id = b.id and x.kind = 'addon' and x.active) as extras, ph.id as photo_id, ph.ai as photo_ai
     from menus m left join menu_photos ph on ph.id = m.photo_id join branches b on b.id = m.branch_id join merchants me on me.id = b.merchant_id
       join merchant_payment_accounts pa on pa.merchant_id = me.id and pa.status = 'ready' join areas a on a.id = b.area_id
     where m.kind = 'set' and m.active and b.is_open and not b.paused_by_ops and me.status = 'approved' and a.active and ($1::text is null or a.slug = $1)
       and ($2::text is null or m.category = $2) and ($3::uuid is null or m.id = $3) and ($4::text is null or b.slug = $4) order by m.price_satang, m.id`,
    [query.near && !query.area ? null : area?.slug ?? '', query.category ?? null, query.menuId ?? null, query.branchSlug ?? null])
  const slots = await upcomingSlots(tx, [...new Set(menus.map(m => m.branch_id as string))], now)
  const times = [...new Set(slots.map(s => new Date(s.starts_at).toISOString()))].sort()
  const slotAt = query.slotAt && times.includes(new Date(query.slotAt).toISOString()) ? new Date(query.slotAt).toISOString() : (times[0] ?? null)

  const options: SetOption[] = menus.map(m => {
    const mine = slots.filter(s => s.branch_id === m.branch_id)
    const slot = mine.find(s => new Date(s.starts_at).toISOString() === slotAt) ?? null
    const usable = (s: SlotRow) => s.left > 0 && (!query.stove || s.stoves > 0)
    const b = priceOrder({
      lines: [{ menuId: m.id, menuVersion: m.version, name: m.name, kind: 'set', ...(m.price_per === 'set' ? { per: 'set' as const, qty: 1 } : { qty: query.people }), unitSatang: m.price_satang }],
      fulfillment: query.fulfillment, deliveryFeeSatang: m.delivery_fee_satang, stove: query.stove, depositSatang: m.deposit_satang,
    })
    const pin = pinOf(m), distanceM = query.near && pin ? metresBetween(query.near, pin) : null
    const unavailable = query.fulfillment === 'delivery' && !m.delivery_enabled ? 'no_delivery' : query.fulfillment === 'pickup' && !m.pickup_enabled ? 'no_pickup'
      : query.fulfillment === 'delivery' && distanceM !== null && distanceM > m.delivery_radius_m ? 'too_far' : !slot ? 'no_slot' : slot.left < 1 ? 'sold_out' : query.stove && slot.stoves < 1 ? 'no_stove' : null
    const later = mine.filter(s => usable(s) && s !== slot)
    const next = unavailable && unavailable !== 'too_far' ? later.find(s => slotAt && new Date(s.starts_at) > new Date(slotAt)) ?? later[0] : undefined
    return {
      menuId: m.id, branchId: m.branch_id, branchSlug: m.branch_slug, branchName: m.branch_name, branchPhone: m.phone, menuName: m.name, description: m.description, category: m.category,
      per: m.price_per, grams: m.grams_per_person, unitSatang: m.price_satang, slotId: slot?.id ?? null, slotAt: slot ? new Date(slot.starts_at).toISOString() : null,
      slotsLeft: slot?.left ?? 0, freeStoves: slot?.stoves ?? 0, returnDue: slot ? new Date(slot.return_due).toISOString() : null,
      perPersonSatang: b.perPersonSatang, mealSatang: b.mealSatang, depositSatang: b.depositSatang, totalSatang: b.totalSatang,
      distanceM, pickup: m.pickup_enabled, extras: m.extras, photo: m.photo_id ? { id: m.photo_id, ai: m.photo_ai } : null, overBudget: !!query.budgetSatang && b.mealSatang > query.budgetSatang, unavailable, nextSlot: next ? { id: next.id, at: new Date(next.starts_at).toISOString() } : null,
    }
  })
  const rank = (o: SetOption) => (o.unavailable ? 2 : 0) + (o.overBudget ? 1 : 0)
  // One whole set and a meal for everyone are not the same amount of food, so they are not compared on price.
  options.sort((a, b) => rank(a) - rank(b) || (a.distanceM ?? 0) - (b.distanceM ?? 0) || Number(a.per === 'set') - Number(b.per === 'set') || a.mealSatang - b.mealSatang || a.menuId.localeCompare(b.menuId))
  return { now: now.toISOString(), areas, area, times, slotAt, options }
}

/** One store's own page: where it is and what it sells one by one. Only for stores the shop itself would show. */
export async function storePage(tx: Tx, slug: string) {
  const store = await tx.maybe(
    `select b.id, b.name, b.lat, b.lng, b.delivery_enabled, b.pickup_enabled, b.delivery_fee_satang, b.delivery_radius_m from branches b join merchants me on me.id = b.merchant_id
       join merchant_payment_accounts pa on pa.merchant_id = me.id and pa.status = 'ready' join areas a on a.id = b.area_id
     where b.slug = $1 and b.is_open and not b.paused_by_ops and me.status = 'approved' and a.active`, [slug])
  if (!store) return null
  const items = await tx.q<{ id: string; name: string; price_satang: number; section: Section; photo_id: string | null; photo_ai: 'made' | 'improved' | null }>(
    `select m.id, m.name, m.price_satang, m.section, m.photo_id, p.ai as photo_ai from menus m left join menu_photos p on p.id = m.photo_id where m.branch_id = $1 and m.kind = 'addon' and m.active order by m.price_satang, m.name`, [store.id])
  return { name: store.name as string, pin: pinOf(store), delivery: store.delivery_enabled as boolean, pickup: store.pickup_enabled as boolean, feeSatang: store.delivery_fee_satang as number, radiusM: store.delivery_radius_m as number,
    items: items.map(i => ({ id: i.id, name: i.name, priceSatang: i.price_satang, section: i.section, photo: i.photo_id ? { id: i.photo_id, ai: i.photo_ai } : null })) }
}

/** What an affiliate can expect from one set, before any order exists. */
export const estimateShare = (foodSatang: number, bp: number) => applyBp(foodSatang, bp)
