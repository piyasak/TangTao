import Link from 'next/link'
import { buttonStyle } from '@/components/ui'
import type { Actor } from '@/server/core'
import type { Tx } from '@/server/db'
/** The branch comes from the URL but is always checked against the member's own branches. */
export async function myBranch(tx: Tx, actor: Actor, wanted?: string) {
  const ids = actor.roles.filter(r => r.role === 'merchant').map(r => r.branchId)
  const rows = await tx.q('select b.*, b.return_time::text as return_time, m.status as merchant_status, m.review_reason, m.name as merchant_name, a.lat as area_lat, a.lng as area_lng from branches b left join areas a on a.id = b.area_id join merchants m on m.id = b.merchant_id where b.id = any($1::uuid[]) order by b.name', [ids])
  return { branch: rows.find(b => b.id === wanted) ?? rows[0]!, all: rows }
}
export function BranchPicker({ all, current, path }: { all: { id: string; name: string }[]; current: string; path: string }) {
  if (all.length < 2) return null
  return <nav aria-label="เลือกสาขา" className="mb-3 flex flex-wrap gap-2">{all.map(b => <Link key={b.id} href={`${path}?branch=${b.id}`} aria-current={b.id === current ? 'page' : undefined} className={buttonStyle({ tone: b.id === current ? 'herb' : 'plain' })}>{b.name}</Link>)}</nav>
}
