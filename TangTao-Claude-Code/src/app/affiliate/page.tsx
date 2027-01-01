import { Card, Empty, Money, PageTitle, Row, Stat, StatusBadge } from '@/components/ui'
import { COMMISSION_TH } from '@/domain/labels'
import { applyBp } from '@/domain/money'
import { bangkokAt, bangkokDate, dateTh, shiftDate } from '@/domain/time'
import { getDb } from '@/server/db'
import { now, pageActor, readAs } from '@/server/page'
import { LinkMaker } from './links'
export default async function Affiliate() {
  const actor = await pageActor('affiliate', '/affiliate')
  const at = await now()
  const from = bangkokAt(shiftDate(bangkokDate(at), -6))
  const d = await readAs(actor, async tx => ({
    sets: await tx.q(`select m.id, m.name, m.price_satang, m.price_per, b.name as branch from menus m join branches b on b.id = m.branch_id where m.kind = 'set' and m.active and b.is_open and not b.paused_by_ops order by b.name, m.price_satang`),
    links: await tx.q('select l.id, l.code, l.menu_id, (select count(*)::int from referral_clicks c where c.link_id = l.id and c.clicked_at >= $2) as clicks from affiliate_links l where l.affiliate_id = $1 and l.active', [actor.id, from]),
    shares: await tx.q(`select c.id, c.status, c.amount_satang, c.is_adjustment, c.payable_at, c.created_at from commissions c where c.beneficiary_id = $1 and c.kind = 'affiliate' order by c.created_at desc limit 100`, [actor.id]),
  }))
  const { bp } = await (await getDb()).tx(tx => tx.one<{ bp: number }>('select affiliate_share_bp as bp from rate_versions where effective_from <= $1 order by effective_from desc limit 1', [at]))
  const sum = (...st: string[]) => d.shares.filter(s => st.includes(s.status)).reduce((t, s) => t + s.amount_satang, 0)
  const confirmed = d.shares.filter(s => !s.is_adjustment && s.status !== 'reversed').length
  return (
    <>
      <PageTitle title="เลือกชุดไปแชร์">ได้ส่วนแบ่ง {bp / 100}% ของค่าอาหารสุทธิ ไม่รวมค่าส่งและมัดจำ นับลิงก์ล่าสุดภายใน 7 วันก่อนสั่ง</PageTitle>
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-5"><Stat label="คลิก 7 วัน" value={d.links.reduce((t, l) => t + l.clicks, 0)} /><Stat label="ออเดอร์ที่ยืนยัน" value={confirmed} /><Stat label="รอรับ" value={<Money satang={sum('pending', 'eligible')} />} /><Stat label="พร้อมจ่าย" value={<Money satang={sum('payable')} />} /><Stat label="ปรับคืน" value={d.shares.filter(s => s.status === 'reversed' || s.is_adjustment).length} note="รายการ" /></div>
      <div className="grid gap-4 xl:grid-cols-[3fr_2fr] xl:items-start">
        {d.sets.length ? <LinkMaker sets={d.sets.map(s => ({ id: s.id, name: s.name, branch: s.branch, price: s.price_satang, whole: s.price_per === 'set', share: applyBp(s.price_satang * (s.price_per === 'set' ? 1 : 4), bp), code: d.links.find(l => l.menu_id === s.id)?.code ?? null }))} /> : <Empty title="ยังไม่มีชุดที่เปิดขาย" />}
        <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">รายการค่าตอบแทน</h2>{d.shares.length ? <ul className="divide-y divide-line">{d.shares.map(s => <li key={s.id} className="py-2"><dl><Row label={<span className="flex flex-wrap items-center gap-2">{dateTh(s.created_at)}<StatusBadge status={s.status} labels={COMMISSION_TH} /></span>}><Money satang={s.amount_satang} /></Row></dl>{s.status === 'eligible' && s.payable_at && <p className="text-label text-muted">พร้อมจ่าย {dateTh(s.payable_at)} ถ้าไม่มีข้อพิพาท</p>}</li>)}</ul> : <Empty title="ยังไม่มีค่าตอบแทน">แชร์ลิงก์แรกเพื่อเริ่มนับ</Empty>}</Card>
      </div>
    </>
  )
}
