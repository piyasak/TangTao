import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { LogoutButton, type OpsItem, OpsNav } from './shell'
/** 224px sidebar from 1024px; below that one line on top and the links as tabs at the bottom. */
export function OpsShell({ title, who, items, children }: { title: string; who: string; items: OpsItem[]; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-[1360px] lg:grid lg:grid-cols-[224px_minmax(0,1fr)]">
      <header className="border-b border-line bg-white px-4 py-1 lg:min-h-[calc(100dvh-4rem)] lg:border-b-0 lg:border-r lg:p-3">
        <div className="flex items-center justify-between gap-2 lg:mb-2 lg:flex-col lg:items-start lg:px-1"><p className="flex min-w-0 items-baseline gap-2 lg:block"><span className="text-[1.1875rem] font-bold text-herb">ตั้งเตา</span><span className="truncate text-label text-muted lg:block lg:whitespace-normal">{title} · {who}</span></p><LogoutButton /></div>
        <OpsNav items={items} />
      </header>
      <main id="main" className={cn('min-w-0 p-4 lg:p-6 lg:pb-12', items.length > 1 ? 'pb-28' : 'pb-12')}>{children}</main>
    </div>
  )
}
