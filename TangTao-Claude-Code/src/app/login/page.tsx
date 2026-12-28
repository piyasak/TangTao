import { redirect } from 'next/navigation'
import { PageTitle } from '@/components/ui'
import { config, isDemo } from '@/server/config'
import { safeNext } from '@/server/page'
import { getActor } from '@/server/session'
import { LoginForms } from './forms'
export const metadata = { title: 'เข้าสู่ระบบ' }
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next)
  if (await getActor()) redirect(next)
  if (isDemo()) redirect('/demo')
  const c = config()
  return <main id="main" className="mx-auto max-w-[530px] space-y-6 p-4 pt-8"><PageTitle title="เข้าสู่ระบบ">ลูกค้าใช้บัญชี LINE ร้านและคู่ค้าใช้อีเมลที่ผู้ดูแลผูกไว้ให้</PageTitle><LoginForms next={next} liffId={c.line.provider === 'line' ? c.line.liffId : null} operators={!!c.supabase.url} /></main>
}
