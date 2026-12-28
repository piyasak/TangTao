import { redirect } from 'next/navigation'
import { getDb } from '@/server/db'
import { ensureVisitor } from '@/server/session'
import { recordTouch } from '@/server/services/partners'
/** A store's own link: orders from here use the direct-channel rate. */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const visitor = await ensureVisitor()
  const t = /^[a-z0-9-]{2,60}$/.test(slug) ? await (await getDb()).tx(tx => recordTouch(tx, visitor, { branchSlug: slug })) : null
  redirect(t ? `/shop?store=${t.branchSlug}` : '/shop')
}
