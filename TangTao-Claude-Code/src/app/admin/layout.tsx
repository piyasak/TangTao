import { Bot, History, ListChecks, ReceiptText, ShieldCheck, Store, Wallet, Workflow } from 'lucide-react'
import type { ReactNode } from 'react'
import { OpsShell } from '@/components/ops-shell'
import { now, pageActor, readAs } from '@/server/page'
export const metadata = { title: 'ผู้ดูแล' }
export default async function Layout({ children }: { children: ReactNode }) {
  const a = await pageActor('founder', '/admin')
  const at = await now()
  const n = await readAs(a, tx => tx.one(`select (select count(*)::int from tickets where status <> 'resolved' and needs_founder) as cases, (select count(*)::int from proposals where status = 'proposed' and expires_at > $1) as approvals,
    (select count(*)::int from merchants where status = 'submitted') as stores, (select count(*)::int from jobs where status = 'dead') + (select count(*)::int from outbox where status = 'dead') as dead`, [at]))
  return <OpsShell title="Founder" who={a.name} items={[{ href: '/admin', label: 'งานที่ต้องตัดสินใจ', short: 'งาน', icon: <ListChecks aria-hidden className="size-5 shrink-0" />, count: n.cases }, { href: '/admin/approvals', label: 'คิวอนุมัติ', short: 'อนุมัติ', icon: <ShieldCheck aria-hidden className="size-5 shrink-0" />, count: n.approvals }, { href: '/admin/grok', label: 'ผู้ช่วย Grok', short: 'Grok', icon: <Bot aria-hidden className="size-5 shrink-0" /> }, { href: '/admin/orders', label: 'ออเดอร์', icon: <ReceiptText aria-hidden className="size-5 shrink-0" /> }, { href: '/admin/stores', label: 'ร้านค้า', icon: <Store aria-hidden className="size-5 shrink-0" />, count: n.stores }, { href: '/admin/finance', label: 'การเงิน', icon: <Wallet aria-hidden className="size-5 shrink-0" /> }, { href: '/admin/jobs', label: 'งานอัตโนมัติ', icon: <Workflow aria-hidden className="size-5 shrink-0" />, count: n.dead }, { href: '/admin/audit', label: 'ประวัติ', icon: <History aria-hidden className="size-5 shrink-0" /> }]}>{children}</OpsShell>
}
