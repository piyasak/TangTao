import { notFound } from 'next/navigation'
import { PageTitle } from '@/components/ui'
import { isDemo } from '@/server/config'
import { PERSONAS } from '@/server/demo/fixtures'
import { DemoRoles } from './roles'
export const metadata = { title: 'เลือกบทบาททดลอง' }
export default function DemoPage() {
  if (!isDemo()) notFound()
  return <main id="main" className="mx-auto max-w-[760px] p-4 pb-10"><PageTitle title="เลือกบทบาททดลอง">ทุกบทบาทใช้ฐานข้อมูลเดียวกัน สั่งจากหน้าลูกค้าแล้วสลับไปดูที่ร้านได้ทันที</PageTitle><DemoRoles people={PERSONAS.map(({ key, label, name, about }) => ({ key, label, name, about }))} /></main>
}
