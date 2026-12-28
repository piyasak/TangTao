import type { ReactNode } from 'react'
import { LogoutButton, OpsNav } from './shell'
/** 224px sidebar from 1024px; below that the same links wrap above the content. */
export function OpsShell({ title, who, items, children }: { title: string; who: string; items: { href: string; label: string; count?: number }[]; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-[1360px] lg:grid lg:grid-cols-[224px_minmax(0,1fr)]">
      <header className="border-b border-line bg-white p-3 lg:min-h-[calc(100dvh-4rem)] lg:border-b-0 lg:border-r">
        <div className="mb-2 flex items-center justify-between gap-2 px-1 lg:flex-col lg:items-start"><p><span className="text-[1.1875rem] font-bold text-herb">ตั้งเตา</span><span className="block text-label text-muted">{title} · {who}</span></p><LogoutButton /></div>
        <OpsNav items={items} />
      </header>
      <main id="main" className="min-w-0 p-4 pb-12 lg:p-6">{children}</main>
    </div>
  )
}
