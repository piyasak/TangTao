'use client'
import { Button, Notice } from '@/components/ui'
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <main id="main" className="mx-auto max-w-[530px] space-y-4 p-4"><Notice tone="bad" title="โหลดหน้านี้ไม่สำเร็จ">ยังไม่มีรายการใดถูกเปลี่ยน ลองใหม่ได้เลย</Notice><Button tone="herb" full onClick={reset}>ลองใหม่</Button></main>
}
