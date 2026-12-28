export const ATTRIBUTION_DAYS = 7
export const COMMISSION_HOLD_DAYS = 7
const DAY = 86_400_000

export interface Touch { clickId: string; kind: 'affiliate' | 'direct'; clickedAt: Date; linkId: string | null; affiliateId: string | null; linkActive: boolean; affiliateWorksForMerchant: boolean }
export type Channel = 'direct' | 'marketplace' | 'affiliate'

/** Last eligible touch wins, and every order gets exactly one channel. */
export function attribute(touches: Touch[], buyerId: string, at: Date): { channel: Channel; touch: Touch | null } {
  const eligible = touches
    .filter(t => t.clickedAt <= at && at.getTime() - t.clickedAt.getTime() <= ATTRIBUTION_DAYS * DAY)
    .filter(t => t.kind === 'direct' || (t.linkActive && t.affiliateId !== buyerId && !t.affiliateWorksForMerchant))
    .sort((a, b) => b.clickedAt.getTime() - a.clickedAt.getTime())
  const touch = eligible[0] ?? null
  return { channel: touch?.kind ?? 'marketplace', touch }
}

export const commissionPayableAt = (deliveredAt: Date) => new Date(deliveredAt.getTime() + COMMISSION_HOLD_DAYS * DAY)
