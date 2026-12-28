/** All money is an integer number of satang. Rates are integer basis points (1% = 100). */
export function assertSatang(v: number): number {
  if (!Number.isSafeInteger(v)) throw new RangeError(`not an integer satang amount: ${v}`)
  return v
}

/** Half-up rounding for non-negative amounts, using integers only. */
export function applyBp(satang: number, bp: number): number {
  assertSatang(satang)
  if (satang < 0 || !Number.isInteger(bp) || bp < 0 || bp > 10_000) throw new RangeError('invalid base or rate')
  return Number((BigInt(satang) * BigInt(bp) + 5_000n) / 10_000n)
}

/** Average per person, rounded half up to one satang. */
export function perPerson(satang: number, people: number): number {
  if (!Number.isInteger(people) || people < 1) throw new RangeError('people must be >= 1')
  return Number((BigInt(assertSatang(satang)) * 2n + BigInt(people)) / (2n * BigInt(people)))
}

/** ฿1,026 or ฿181.50: never hides satang. */
export function formatBaht(satang: number): string {
  const abs = Math.abs(assertSatang(satang))
  const baht = Math.floor(abs / 100).toLocaleString('en-US')
  const rest = abs % 100
  return `${satang < 0 ? '−' : ''}฿${baht}${rest ? '.' + String(rest).padStart(2, '0') : ''}`
}
