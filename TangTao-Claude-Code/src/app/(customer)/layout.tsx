import { ReceiptText } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { LogoutButton } from '@/components/shell'
import { buttonStyle } from '@/components/ui'
import { getActor } from '@/server/session'
export default async function CustomerLayout({ children }: { children: ReactNode }) {
  const actor = await getActor()
  return (
    <>
      <header className="border-b border-line bg-white"><div className="mx-auto flex max-w-[1080px] items-center justify-between gap-2 px-4 py-1.5"><Link href="/shop" className="flex min-h-12 items-center text-heading font-bold text-chili">ตั้งเตา</Link><div className="flex items-center"><Link href="/orders" className={buttonStyle({ tone: 'quiet' })}><ReceiptText aria-hidden className="size-5" />ออเดอร์ของฉัน</Link>{actor && <LogoutButton />}</div></div></header>
      {children}
    </>
  )
}
