import type { ReactNode } from 'react'
import { OpsShell } from '@/components/ops-shell'
import { pageActor } from '@/server/page'
export const metadata = { title: 'ร้านค้า' }
export default async function Layout({ children }: { children: ReactNode }) {
  const a = await pageActor('merchant', '/merchant')
  return <OpsShell title="ร้านค้า" who={a.name} items={[{ href: '/merchant', label: 'คิววันนี้' }, { href: '/merchant/setup', label: 'ตั้งร้านและเมนู' }, { href: '/merchant/money', label: 'รายได้ร้าน' }]}>{children}</OpsShell>
}
