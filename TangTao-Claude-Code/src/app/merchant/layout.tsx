import { ReceiptText, UtensilsCrossed, Wallet } from 'lucide-react'
import type { ReactNode } from 'react'
import { OpsShell } from '@/components/ops-shell'
import { pageActor } from '@/server/page'
export const metadata = { title: 'ร้านค้า' }
export default async function Layout({ children }: { children: ReactNode }) {
  const a = await pageActor('merchant', '/merchant')
  return <OpsShell title="ร้านค้า" who={a.name} items={[{ href: '/merchant', label: 'คิววันนี้', icon: <ReceiptText aria-hidden className="size-5 shrink-0" /> }, { href: '/merchant/setup', label: 'ตั้งร้านและเมนู', short: 'ร้านและเมนู', icon: <UtensilsCrossed aria-hidden className="size-5 shrink-0" /> }, { href: '/merchant/money', label: 'รายได้ร้าน', short: 'รายได้', icon: <Wallet aria-hidden className="size-5 shrink-0" /> }]}>{children}</OpsShell>
}
