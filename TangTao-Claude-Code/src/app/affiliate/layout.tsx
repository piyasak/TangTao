import { Link2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { OpsShell } from '@/components/ops-shell'
import { pageActor } from '@/server/page'
export const metadata = { title: 'Affiliate' }
export default async function Layout({ children }: { children: ReactNode }) {
  const a = await pageActor('affiliate', '/affiliate')
  return <OpsShell title="Affiliate" who={a.name} items={[{ href: '/affiliate', label: 'ลิงก์และค่าตอบแทน', icon: <Link2 aria-hidden className="size-5 shrink-0" /> }]}>{children}</OpsShell>
}
