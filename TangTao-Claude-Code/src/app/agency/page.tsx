import Link from 'next/link'
import { Badge, buttonStyle, Card, Empty, Money, PageTitle, Stat, StatusBadge } from '@/components/ui'
import { MERCHANT_STATUS_TH } from '@/domain/labels'
import { DAY, dateTimeTh } from '@/domain/time'
import { now, pageActor, readAs } from '@/server/page'
import { Outreach } from './outreach'
const FILTERS = [['', 'ทั้งหมด'], ['nomenu', 'ยังไม่มีเมนู'], ['idle', 'ไม่ขยับเกิน 2 วัน']] as const
export default async function Agency({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const actor = await pageActor('agency', '/agency')
  const show = (await searchParams).show ?? ''
  const at = await now()
  const { shops, shares, notes } = await readAs(actor, async tx => ({
    shops: await tx.q(`select m.id, m.name, m.status, m.contact_phone, m.last_active_at, a.has_contract, exists(select 1 from branches b where b.merchant_id = m.id and b.is_open and not b.paused_by_ops) as open,
      (select count(*)::int from menus mn join branches b on b.id = mn.branch_id where b.merchant_id = m.id and mn.active and mn.kind = 'set') as menus from agency_assignments a join merchants m on m.id = a.merchant_id where a.agency_id = $1 and a.active order by m.name`, [actor.id]),
    shares: await tx.q<{ status: string; amount: number }>(`select status, sum(amount_satang)::bigint as amount from commissions where beneficiary_id = $1 and kind = 'agency' group by status`, [actor.id]),
    notes: await tx.q('select distinct on (merchant_id) merchant_id, created_at, outcome from agency_followups where agency_id = $1 order by merchant_id, created_at desc', [actor.id]),
  }))
  const idle = (s: { last_active_at: Date | null }) => !s.last_active_at || at.getTime() - new Date(s.last_active_at).getTime() > 2 * DAY
  const list = shops.filter(s => (show === 'nomenu' ? s.menus === 0 : show === 'idle' ? idle(s as never) : true))
  const sum = (...st: string[]) => shares.filter(s => st.includes(s.status)).reduce((t, s) => t + s.amount, 0)
  return (
    <>
      <PageTitle title="ร้านที่ดูแล">เห็นเฉพาะร้านที่ได้รับมอบหมาย ไม่มีข้อมูลลูกค้าหรือบัญชีรับเงิน</PageTitle>
      <div className="mb-4 grid gap-4 sm:grid-cols-3"><Stat label="เปิดขาย" value={`${shops.filter(s => s.open).length} / ${shops.length}`} /><Stat label="รายได้รอยืนยัน" value={<Money satang={sum('pending', 'eligible')} />} note="พัก 7 วันหลังส่งมอบ" /><Stat label="พร้อมจ่าย" value={<Money satang={sum('payable')} />} note="ผู้ดูแลโอนนอกระบบ" /></div>
      <nav aria-label="กรองร้าน" className="mb-4 flex flex-wrap gap-2">{FILTERS.map(([k, t]) => <Link key={k} href={k ? `/agency?show=${k}` : '/agency'} aria-current={show === k ? 'page' : undefined} className={buttonStyle({ tone: show === k ? 'herb' : 'plain' })}>{t}</Link>)}</nav>
      {list.length ? <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{list.map(s => { const n = notes.find(x => x.merchant_id === s.id); return <li key={s.id} data-shop={s.name}><Card ops className="h-full space-y-2"><h2 className="text-[1.1875rem] font-semibold">{s.name}</h2><div className="flex flex-wrap gap-2"><StatusBadge status={s.status} labels={MERCHANT_STATUS_TH} />{s.open ? <Badge tone="good">เปิดขาย</Badge> : <Badge>ยังไม่เปิดขาย</Badge>}{s.menus === 0 && <Badge tone="bad">ยังไม่มีเมนู</Badge>}</div><p className="text-label text-muted">ใช้งานล่าสุด {s.last_active_at ? dateTimeTh(s.last_active_at) : 'ยังไม่เคย'}{s.has_contract ? ' · มีสัญญา 1%' : ' · ยังไม่มีสัญญา'}</p>{n && <p className="text-label">ติดตามล่าสุด {dateTimeTh(n.created_at)}{n.outcome ? ` · ${n.outcome}` : ''}</p>}<Outreach merchantId={s.id} name={s.name} missingMenu={s.menus === 0} /></Card></li> })}</ul> : <Empty title="ไม่มีร้านในตัวกรองนี้" />}
    </>
  )
}
