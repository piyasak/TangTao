import { expect, it, vi } from 'vitest'
import { type Liff, lineSignIn } from '@/lib/line-sign-in'

const NOW = Date.UTC(2026, 11, 30, 14, 46)
function setup(o: { loggedIn?: boolean; inClient?: boolean; ageMinutes?: number; returning?: boolean; refuse?: string } = {}) {
  const liff = { init: vi.fn(), isLoggedIn: () => o.loggedIn ?? true, isInClient: () => o.inClient ?? false, logout: vi.fn(), login: vi.fn(), getIDToken: () => 'token', getDecodedIDToken: () => ({ exp: NOW / 1000 + 3600 - (o.ageMinutes ?? 1) * 60 }) } satisfies Liff
  const page = { returning: o.returning ?? false, now: NOW, here: 'https://shop.example/login?next=%2Fshop', leave: vi.fn(), reload: vi.fn(), send: vi.fn(async () => o.refuse ? { ok: false as const, error: { code: o.refuse, message: 'x' } } : { ok: true as const }) }
  return { liff, page, run: () => lineSignIn(liff, page as never) }
}
it('signs in with a fresh token, and starts LINE login for a new visitor', async () => {
  const a = setup(); expect(await a.run()).toEqual({ state: 'done' }); expect(a.liff.logout).not.toHaveBeenCalled()
  const b = setup({ loggedIn: false }); expect(await b.run()).toEqual({ state: 'leaving' })
  expect(b.liff.login).toHaveBeenCalledWith({ redirectUri: b.page.here }); expect(b.page.send).not.toHaveBeenCalled()
})
it('replaces an old token without sending it', async () => {
  const a = setup({ ageMinutes: 90 }); expect(await a.run()).toEqual({ state: 'leaving' })
  expect(a.liff.logout).toHaveBeenCalledOnce(); expect(a.liff.login).toHaveBeenCalledOnce(); expect(a.page.leave).toHaveBeenCalledOnce(); expect(a.page.send).not.toHaveBeenCalled()
  const b = setup({ ageMinutes: 90, inClient: true }); await b.run()
  expect(b.page.reload).toHaveBeenCalledOnce(); expect(b.liff.login).not.toHaveBeenCalled()
})
it('asks again once when LINE refuses a token, then shows the error instead of going round', async () => {
  const a = setup({ refuse: 'UNAUTHENTICATED' }); expect(await a.run()).toEqual({ state: 'leaving' })
  const b = setup({ refuse: 'UNAUTHENTICATED', returning: true, ageMinutes: 90 }); expect(await b.run()).toMatchObject({ state: 'error' }); expect(b.liff.logout).not.toHaveBeenCalled()
  const c = setup({ refuse: 'DISABLED' }); expect(await c.run()).toMatchObject({ state: 'error', error: { code: 'DISABLED' } })
})
