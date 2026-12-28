import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { DemoBar, OfflineBar } from '@/components/shell'
import { dateTimeTh } from '@/domain/time'
import { isDemo } from '@/server/config'
import { now } from '@/server/page'
import { getActor } from '@/server/session'
import './globals.css'

export const metadata: Metadata = { title: { default: 'ตั้งเตา TangTao', template: '%s · ตั้งเตา' }, description: 'สั่งหมูกระทะ ชาบู แจ่วฮ้อน พร้อมยืมเตา เห็นราคาต่อคนก่อนจ่าย', robots: { index: false } }
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#faf7ef' }
export const dynamic = 'force-dynamic'

export default async function RootLayout({ children }: { children: ReactNode }) {
  const demo = isDemo()
  const actor = demo ? await getActor() : null
  return (
    <html lang="th" data-mode={demo ? 'demo' : 'pilot'}>
      <body className="font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-xl focus:bg-white focus:p-3">ข้ามไปเนื้อหา</a>
        <OfflineBar />
        {demo && <DemoBar now={dateTimeTh(await now())} name={actor?.name ?? null} />}
        {children}
      </body>
    </html>
  )
}
