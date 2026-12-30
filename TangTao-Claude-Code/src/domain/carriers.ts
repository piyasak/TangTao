/** Who carries the food. The store books and pays an outside rider in that company's own app; we never book for it. */
export const CARRIERS = {
  own: { label: 'ร้านส่งเอง', site: null, tracking: [] },
  lalamove: { label: 'Lalamove', site: 'https://web.lalamove.com/?location=TH', tracking: ['lalamove.com'] },
  grab: { label: 'GrabExpress', site: 'https://www.grab.com/th/express/', tracking: ['grab.com'] },
  lineman: { label: 'LINE MAN Messenger', site: 'https://lmwn.com/lineman/messenger/', tracking: ['lmwn.com', 'lineman.line.me'] },
  skootar: { label: 'SKOOTAR', site: 'https://www.skootar.com/', tracking: ['skootar.com'] },
  other: { label: 'ไรเดอร์เจ้าอื่น', site: null, tracking: [] },
} as const satisfies Record<string, { label: string; site: string | null; tracking: readonly string[] }>
export type Carrier = keyof typeof CARRIERS
export const CARRIER_KEYS = Object.keys(CARRIERS) as [Carrier, ...Carrier[]]
export const carrierTh = (c: string | null) => (c && c in CARRIERS ? CARRIERS[c as Carrier].label : 'ยังไม่ระบุ')

/** Customers open this link, so it must be https and belong to the company the store chose. */
export function trackingAllowed(carrier: Carrier, url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && CARRIERS[carrier].tracking.some((d: string) => u.hostname === d || u.hostname.endsWith(`.${d}`))
  } catch { return false }
}
/** Lalamove documents pickup and dropoff as text addresses. The store still checks the pins, price and vehicle there. */
export function bookingLink(carrier: Carrier, r: { pickup: string; dropoff: string }): string | null {
  const { site } = CARRIERS[carrier]
  if (carrier !== 'lalamove' || !site) return site
  const u = new URL(site)
  u.searchParams.set('pickup', r.pickup); u.searchParams.set('dropoff', r.dropoff)
  return u.toString()
}
