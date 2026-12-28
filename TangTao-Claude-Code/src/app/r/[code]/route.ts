import { redirect } from 'next/navigation'
import { getDb } from '@/server/db'
import { ensureVisitor } from '@/server/session'
import { recordTouch } from '@/server/services/partners'
/** Affiliate link. Stores an anonymous visitor id only. */
export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const visitor = await ensureVisitor()
  const t = /^[\w-]{3,40}$/.test(code) ? await (await getDb()).tx(tx => recordTouch(tx, visitor, { code })) : null
  redirect(t?.menuId ? `/shop?set=${t.menuId}` : '/shop?link=expired')
}
