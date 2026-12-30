import type { ApiError } from '@/components/action'

export interface Liff {
  init(o: { liffId: string }): Promise<void>; isLoggedIn(): boolean; isInClient(): boolean; logout(): void
  login(o?: { redirectUri: string }): void; getIDToken(): string | null; getDecodedIDToken(): { exp?: number } | null
}
interface Page { returning: boolean; now: number; send(idToken: string): Promise<{ ok: true } | { ok: false; error: ApiError }>; leave(): void; reload(): void; here: string }
export type Outcome = { state: 'done' } | { state: 'leaving' } | { state: 'error'; error: ApiError }

/**
 * LIFF keeps a person "logged in" for longer than their ID token lives and goes on returning the old one, which LINE's
 * server refuses. An old or refused token is thrown away and asked for again, once: `returning` stops it from going round.
 */
export async function lineSignIn(liff: Liff, page: Page): Promise<Outcome> {
  const login = (): Outcome => { page.leave(); liff.login({ redirectUri: page.here }); return { state: 'leaving' } }
  // Inside LINE, login() is not available: opening the page again signs in by itself.
  const renew = (): Outcome => { liff.logout(); if (!liff.isInClient()) return login(); page.leave(); page.reload(); return { state: 'leaving' } }
  if (!liff.isLoggedIn()) return login()
  const idToken = liff.getIDToken()
  // LINE returns nothing when the channel does not have the openid scope.
  if (!idToken) return { state: 'error', error: { code: 'DISABLED', message: 'LINE ยังไม่ส่งข้อมูลยืนยันตัวตนให้ร้าน กรุณาปิดหน้านี้แล้วเปิดใหม่ หากยังไม่ได้ให้แจ้งผู้ดูแล' } }
  const exp = liff.getDecodedIDToken()?.exp
  if (!page.returning && exp && exp * 1000 < page.now + 30_000) return renew()
  const r = await page.send(idToken)
  if (r.ok) return { state: 'done' }
  return r.error.code === 'UNAUTHENTICATED' && !page.returning ? renew() : { state: 'error', error: r.error }
}
