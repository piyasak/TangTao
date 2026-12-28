import { notFound } from 'next/navigation'
import { Money, Notice, PageTitle } from '@/components/ui'
import { isDemo } from '@/server/config'
import { pageActor, readAs, uuidOr404 } from '@/server/page'
import { MockPay } from './client'
export const metadata = { title: 'หน้าชำระเงินจำลอง' }
export default async function DemoPay({ params }: { params: Promise<{ id: string }> }) {
  if (!isDemo()) notFound()
  const id = uuidOr404((await params).id)
  const actor = await pageActor(null, `/pay/demo/${id}`)
  const o = await readAs(actor, tx => tx.maybe('select id, code, total_satang from orders where id = $1 and customer_id = $2', [id, actor.id]))
  if (!o) notFound()
  return <main id="main" className="mx-auto max-w-[530px] space-y-4 p-4"><PageTitle title="หน้าชำระเงินจำลอง">ใช้แทนหน้าของผู้รับชำระเงิน ไม่มีการตัดเงินจริง</PageTitle><p className="flex items-end justify-between rounded-[20px] border border-line bg-white p-4"><span>#{o.code}</span><Money satang={o.total_satang} className="text-total font-semibold" /></p><MockPay orderId={o.id} /><Notice>ทุกปุ่มส่ง webhook ที่ลงลายเซ็นแล้วเข้าระบบ เหมือนที่ผู้รับชำระเงินจริงทำ</Notice></main>
}
