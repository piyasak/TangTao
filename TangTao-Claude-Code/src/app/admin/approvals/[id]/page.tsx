import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AutoRefresh } from '@/components/shell'
import { Card, Money, Notice, PageTitle, Row, StatusBadge } from '@/components/ui'
import { auditTh, PROPOSAL_ACTION_TH, PROPOSAL_STATUS_TH } from '@/domain/labels'
import { dateTimeTh, timeTh } from '@/domain/time'
import { now, pageActor, readAs, uuidOr404 } from '@/server/page'
import { Decide } from './decide'
export const metadata = { title: 'ตรวจข้อเสนอ' }
const MONEY_LABEL: Record<string, string> = { refundTotal: 'คืนลูกค้ารวม', food: 'ค่าอาหาร', delivery: 'ค่าส่ง', deposit: 'มัดจำ', platformFeeChange: 'ค่าบริการเปลี่ยน', affiliateChange: 'ส่วนแบ่ง Affiliate เปลี่ยน', agencyChange: 'ส่วนแบ่ง Agency เปลี่ยน', depositHeld: 'มัดจำที่พักไว้', toMerchant: 'ให้ร้าน', budget: 'เพดานงบ' }
const TEXT_LABEL: Record<string, string> = { order: 'ออเดอร์', store: 'ร้าน', openOrders: 'ออเดอร์ที่ยังทำอยู่', name: 'แคมเปญ', area: 'พื้นที่', startsAt: 'เริ่ม', endsAt: 'สิ้นสุดก่อน' }
export default async function Approval({ params }: { params: Promise<{ id: string }> }) {
  const id = uuidOr404((await params).id)
  const actor = await pageActor('founder', `/admin/approvals/${id}`)
  const at = await now()
  const { p, audits } = await readAs(actor, async tx => ({ p: await tx.maybe('select * from proposals where id = $1', [id]), audits: await tx.q(`select id, action, reason, at from audit_log where target_type = 'proposal' and target_id = $1 order by id`, [id]) }))
  if (!p) notFound()
  const expired = p.status === 'proposed' && new Date(p.expires_at) <= at
  return (
    <div className="max-w-[720px] space-y-4">
      {['approved', 'executing'].includes(p.status) && <AutoRefresh seconds={3} />}
      <Link href="/admin/approvals" className="inline-flex min-h-12 items-center underline underline-offset-4">← คิวอนุมัติ</Link>
      <PageTitle title={`ข้อเสนอ: ${PROPOSAL_ACTION_TH[p.action]}`}><StatusBadge status={expired ? 'expired' : p.status} labels={PROPOSAL_STATUS_TH} /></PageTitle>
      <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">ผลกระทบ</h2><dl>{Object.entries(p.impact as Record<string, unknown>).filter(([k]) => k in TEXT_LABEL).map(([k, v]) => <Row key={k} label={TEXT_LABEL[k]}>{k.endsWith('At') ? dateTimeTh(String(v)) : String(v)}</Row>)}{Object.entries(p.impact as Record<string, number>).filter(([k]) => k in MONEY_LABEL).map(([k, v]) => <Row key={k} label={MONEY_LABEL[k]} strong={k === 'refundTotal'}><Money satang={v} /></Row>)}</dl>{p.impact.note && <Notice className="mt-3">{p.impact.note}</Notice>}</Card>
      <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">ที่มา</h2><dl><Row label="เหตุผล">{p.reason}</Row><Row label="เสนอโดย">{p.proposed_by === 'ai' ? 'Grok (AI)' : 'ผู้ดูแล'}</Row><Row label="หลักฐาน">{(p.evidence_refs as string[]).join(', ')}</Row><Row label="ใช้ได้ถึง">{timeTh(p.expires_at)}</Row><Row label="เวอร์ชันข้อมูล">{p.target_version}</Row><Row label="รหัสรายละเอียด"><span className="break-all">{p.payload_hash.slice(0, 16)}</span></Row></dl></Card>
      {p.status === 'proposed' && !expired ? <Decide id={p.id} version={p.version} hash={p.payload_hash} /> : expired ? <Notice tone="warn" title="หมดอายุแล้ว">กลับไปที่เคสหรือแชตเพื่อเสนอใหม่จากข้อมูลล่าสุด</Notice> : p.status === 'failed' ? <Notice tone="bad" title="ทำงานไม่สำเร็จ">{p.outcome?.error === 'STALE' ? 'ยอดเปลี่ยนก่อนเริ่มทำงาน ระบบจึงไม่ทำรายการ เสนอใหม่จากข้อมูลล่าสุด' : 'ยังไม่มีการเปลี่ยนยอด ตรวจที่หน้างานอัตโนมัติ'}</Notice> : null}
      <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">ประวัติ</h2><ul className="space-y-2">{audits.map(a => <li key={a.id}>{auditTh(a.action)}<span className="block text-label text-muted">{dateTimeTh(a.at)}{a.reason ? ` · ${a.reason}` : ''}</span></li>)}</ul></Card>
    </div>
  )
}
