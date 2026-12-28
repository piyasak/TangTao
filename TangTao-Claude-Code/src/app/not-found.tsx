import Link from 'next/link'
import { buttonStyle, Empty } from '@/components/ui'
export default function NotFound() { return <main id="main" className="mx-auto max-w-[530px] space-y-4 p-4 pt-10"><Empty title="ไม่พบหน้านี้">ลิงก์อาจหมดอายุ หรือบัญชีนี้ไม่มีสิทธิ์ดู</Empty><Link href="/" className={buttonStyle({ tone: 'herb', full: true })}>กลับหน้าแรก</Link></main> }
