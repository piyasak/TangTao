import type { ReactNode } from 'react'
import { OpsShell } from '@/components/ops-shell'
import { now, pageActor, readAs } from '@/server/page'
export const metadata = { title: 'ผู้ดูแล' }
export default async function Layout({ children }: { children: ReactNode }) {
  const a = await pageActor('founder', '/admin')
  const at = await now()
  const n = await readAs(a, tx => tx.one(`select (select count(*)::int from tickets where status <> 'resolved' and needs_founder) as cases, (select count(*)::int from proposals where status = 'proposed' and expires_at > $1) as approvals,
    (select count(*)::int from merchants where status = 'submitted') as stores, (select count(*)::int from jobs where status = 'dead') + (select count(*)::int from outbox where status = 'dead') as dead`, [at]))
  return <OpsShell title="Founder" who={a.name} items={[{ href: '/admin', label: 'งานที่ต้องตัดสินใจ', count: n.cases }, { href: '/admin/approvals', label: 'คิวอนุมัติ', count: n.approvals }, { href: '/admin/grok', label: 'ผู้ช่วย Grok' }, { href: '/admin/orders', label: 'ออเดอร์' }, { href: '/admin/stores', label: 'ร้านค้า', count: n.stores }, { href: '/admin/finance', label: 'การเงิน' }, { href: '/admin/jobs', label: 'งานอัตโนมัติ', count: n.dead }, { href: '/admin/audit', label: 'ประวัติ' }]}>{children}</OpsShell>
}
