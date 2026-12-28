import type { ReactNode } from 'react'
import { OpsShell } from '@/components/ops-shell'
import { pageActor } from '@/server/page'
export const metadata = { title: 'Agency' }
export default async function Layout({ children }: { children: ReactNode }) {
  const a = await pageActor('agency', '/agency')
  return <OpsShell title="Agency" who={a.name} items={[{ href: '/agency', label: 'ร้านที่ดูแล' }]}>{children}</OpsShell>
}
