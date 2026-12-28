import Link from 'next/link'
import { Empty, PageTitle, StatusBadge } from '@/components/ui'
import { PROPOSAL_ACTION_TH, PROPOSAL_STATUS_TH } from '@/domain/labels'
import { dateTimeTh, timeTh } from '@/domain/time'
import { now, pageActor, readAs } from '@/server/page'
import { describeImpact } from '@/server/services/proposals'
export const metadata = { title: 'คิวอนุมัติ' }
export default async function Approvals() {
  const actor = await pageActor('founder', '/admin/approvals')
  const at = await now()
  const rows = await readAs(actor, tx => tx.q(`select * from proposals order by (status = 'proposed') desc, created_at desc limit 50`))
  const waiting = rows.some(p => p.status === 'proposed' && new Date(p.expires_at) > at)
  return <><PageTitle title="คิวอนุมัติ">ข้อเสนอแต่ละรายการใช้ได้ครั้งเดียว ภายใน 15 นาที และต้องยืนยันตัวตนก่อนอนุมัติ</PageTitle>
    {!waiting && <Empty title="ไม่มีข้อเสนอรออนุมัติ">ข้อเสนอจาก Grok และจากหน้าเคสจะมาอยู่ที่นี่</Empty>}
    {rows.length > 0 && <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-white">{rows.map(p => { const status = p.status === 'proposed' && new Date(p.expires_at) <= at ? 'expired' : p.status; return <li key={p.id}><Link href={`/admin/approvals/${p.id}`} className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-cream"><span className="min-w-0 flex-1 basis-60"><b className="block font-semibold">{PROPOSAL_ACTION_TH[p.action]} · {describeImpact(p.impact)}</b><span className="text-label text-muted">{p.proposed_by === 'ai' ? 'Grok เสนอ' : 'ผู้ดูแลเสนอ'} {dateTimeTh(p.created_at)}{status === 'proposed' ? ` · หมดอายุ ${timeTh(p.expires_at)}` : ''}</span></span><StatusBadge status={status} labels={PROPOSAL_STATUS_TH} /></Link></li> })}</ul>}</>
}
