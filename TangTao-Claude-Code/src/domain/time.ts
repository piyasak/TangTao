/** Asia/Bangkok is UTC+7 with no daylight saving, so a fixed offset is exact. */
const OFFSET = 7 * 3_600_000
export const MINUTE = 60_000
export const DAY = 86_400_000

export const addMinutes = (d: Date, m: number) => new Date(d.getTime() + m * MINUTE)
export const bangkokDate = (d: Date) => new Date(d.getTime() + OFFSET).toISOString().slice(0, 10)
/** The instant of a Bangkok wall-clock time. */
export const bangkokAt = (date: string, time = '00:00') => new Date(`${date}T${time.slice(0, 5)}:00+07:00`)
export const shiftDate = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10)

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', ...o })
const T = fmt({ hour: '2-digit', minute: '2-digit', hour12: false })
const D = fmt({ day: 'numeric', month: 'short' })
const F = fmt({ day: 'numeric', month: 'short', year: 'numeric' })
export const timeTh = (d: Date | string) => T.format(new Date(d)).replace(':', '.') + ' น.'
export const dateTh = (d: Date | string) => D.format(new Date(d))
export const dateTimeTh = (d: Date | string) => `${dateTh(d)} ${timeTh(d)}`
export const fullDateTh = (d: Date | string) => F.format(new Date(d))
/** "วันนี้" and "พรุ่งนี้" read faster than a date. */
export const dayTh = (d: Date | string, now: Date) => { const day = bangkokDate(new Date(d)); return day === bangkokDate(now) ? 'วันนี้' : day === shiftDate(bangkokDate(now), 1) ? 'พรุ่งนี้' : new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(d)) }
