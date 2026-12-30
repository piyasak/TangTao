import Link from 'next/link'
import { AutoRefresh } from '@/components/shell'
import { Badge, Empty, Money, Notice, PageTitle, Stat, StatusBadge } from '@/components/ui'
import { SEVERITY_TH, TICKET_STATUS } from '@/domain/labels'
import { bangkokDate, dateTimeTh } from '@/domain/time'
import { now, pageActor, readAs } from '@/server/page'
import { businessSummary, operationsMetrics } from '@/server/services/finance'
import { waitingDeposits } from '@/server/services/returns'
import { getDb } from '@/server/db'
import { ReconcileButton } from './finance/client'


const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : 'ยังไม่มีข้อมูล')
export default async function Inbox({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const actor = await pageActor('founder', '/admin')
  const all = (await searchParams).show === 'follow'
  const at = await now()
  const d = await readAs(actor, async tx => ({
    cases: await tx.q(`select t.id, t.title, t.severity, t.status, t.opened_at, b.name as store, (t.detail->>'difference')::bigint as difference from tickets t left join branches b on b.id = t.branch_id where t.status <> 'resolved' and t.needs_founder = $1 order by t.severity, t.opened_at limit 50`, [!all]),
    follow: (await tx.one(`select count(*)::int as n from tickets where status <> 'resolved' and not needs_founder`)).n as number,
    deposits: await waitingDeposits(tx, at),
    sync: await tx.maybe('select ran_at, mismatches, payments_checked from reconciliations order by ran_at desc limit 1'), settings: await tx.one('select automation_enabled, stop_reason from app_settings'),
  }))
  // Aggregates read the demo clock, which no browser role may touch; the founder check above already ran.
  const { today, m } = await (await getDb()).tx(async tx => ({ today: await businessSummary(tx, bangkokDate(at)), m: await operationsMetrics(tx) }))
  return (
    <>
      <AutoRefresh seconds={20} />
      <PageTitle title="งานที่ต้องตัดสินใจ">{d.sync ? `กระทบยอดล่าสุด ${dateTimeTh(d.sync.ran_at)} · ตรวจ ${d.sync.payments_checked} รายการ` : 'ยังไม่เคยกระทบยอด'}</PageTitle>
      {!d.settings.automation_enabled && <Notice tone="bad" title="AI และข้อความอัตโนมัติหยุดอยู่" className="mb-4">{d.settings.stop_reason} · ร้านรับออเดอร์และรับชำระเงินได้ตามปกติ <Link className="underline" href="/admin/grok">ไปหน้าสวิตช์</Link></Notice>}
      {d.deposits.oldest && <Notice tone="warn" title={`เงินรออนุมัติคืน ${d.deposits.count} รายการ`} className="mb-4">รวม <Money satang={d.deposits.totalSatang} /> · นานสุดรอตั้งแต่ {dateTimeTh(d.deposits.oldest)} <Link className="inline-flex min-h-12 items-center underline" href={`/admin/cases/${d.deposits.items[0]!.ticketId}`}>เปิดรายการที่รอนานสุด</Link></Notice>}
      <nav aria-label="มุมมองเคส" className="mb-3 flex flex-wrap gap-4"><Link href="/admin" aria-current={!all ? 'page' : undefined} className="flex min-h-12 items-center underline-offset-8 aria-[current]:font-semibold aria-[current]:underline">ต้องตัดสินใจ</Link><Link href="/admin?show=follow" aria-current={all ? 'page' : undefined} className="flex min-h-12 items-center underline-offset-8 aria-[current]:font-semibold aria-[current]:underline">ร้านจัดการอยู่ ({d.follow})</Link></nav>
      {d.cases.length ? <ul className="mb-6 divide-y divide-line rounded-xl border border-line bg-white">{d.cases.map(c => <li key={c.id}><Link href={`/admin/cases/${c.id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4 hover:bg-cream"><Badge tone={c.severity === 1 ? 'bad' : c.severity === 2 ? 'warn' : 'idle'}>{SEVERITY_TH[c.severity]}</Badge><span className="sm:order-last"><StatusBadge status={c.status} labels={TICKET_STATUS} /></span><span className="min-w-0 basis-full sm:flex-1 sm:basis-60"><b className="block font-semibold">{c.title}</b><span className="text-label text-muted">{c.store ?? 'ระบบ'} · เปิดเมื่อ {dateTimeTh(c.opened_at)}</span></span>{c.difference ? <span>ส่วนต่าง <Money satang={c.difference} className="font-semibold" /></span> : null}</Link></li>)}</ul>
        : <div className="mb-6"><Empty title="ไม่มีเรื่องค้าง">{d.sync ? `กระทบยอดสำเร็จล่าสุด ${dateTimeTh(d.sync.ran_at)}` : ''}</Empty></div>}
      <h2 className="mb-2 text-[1.1875rem] font-semibold">วันนี้</h2>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4"><Stat label="ยอดอาหารส่งมอบสุทธิ" value={<Money satang={today.gmvSatang} />} note={<>เมื่อวาน <Money satang={today.previous.gmvSatang} /></>} /><Stat label="ออเดอร์ส่งมอบ" value={today.orders} note={`เมื่อวาน ${today.previous.orders}`} /><Stat label="ค่าบริการหลังส่วนแบ่ง" value={<Money satang={today.platformNetSatang} />} /><Stat label="เคสค้าง" value={today.openCases} /></div>
      <h2 className="mb-2 mt-6 text-[1.1875rem] font-semibold">เป้าการทดลอง {m.days} วัน (ตั้งแต่ {dateTimeTh(m.from)})</h2>
      <div className="grid gap-3 md:grid-cols-3"><Stat label="ออเดอร์ที่ผู้ดูแลต้องช่วย" value={pct(m.intervened, m.orders)} note={`${m.intervened} จาก ${m.orders} ออเดอร์ · เป้าไม่เกิน 5%`} /><Stat label="งานอัตโนมัติสำเร็จโดยไม่แก้มือ" value={pct(m.automated_ok, m.automated)} note={`${m.automated_ok} จาก ${m.automated} งาน · เป้า 90% ขึ้นไป`} /><Stat label="เวลาที่ใช้ดูแลวันนี้" value={`${m.founder_minutes_today} นาที`} note="ประมาณจากช่วงที่มีการกดทำงาน · เป้าไม่เกิน 120" /></div>
      <div className="mt-4"><ReconcileButton /></div>
    </>
  )
}
