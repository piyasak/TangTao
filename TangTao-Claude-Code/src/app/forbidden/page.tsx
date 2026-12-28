import Link from 'next/link'
import { buttonStyle, Notice } from '@/components/ui'
export const metadata = { title: 'ไม่มีสิทธิ์' }
export default function Forbidden() { return <main id="main" className="mx-auto max-w-[530px] space-y-4 p-4 pt-10"><h1 className="text-heading font-semibold">บัญชีนี้เข้าส่วนนี้ไม่ได้</h1><Notice tone="warn">เข้าสู่ระบบด้วยบัญชีที่ได้รับมอบหมาย หรือติดต่อผู้ดูแลแพลตฟอร์ม</Notice><Link href="/" className={buttonStyle({ tone: 'herb', full: true })}>กลับหน้าแรก</Link></main> }
