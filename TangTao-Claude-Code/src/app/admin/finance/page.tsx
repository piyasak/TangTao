import { ReasonButton } from '@/components/action'
import { Badge, Card, Empty, Money, Notice, PageTitle, Row, StatusBadge } from '@/components/ui'
import { LEDGER_TH, STATEMENT_TH } from '@/domain/labels'
import { bangkokAt, dateTimeTh, fullDateTh } from '@/domain/time'
import { pageActor, readAs } from '@/server/page'
import { ReconcileButton } from './client'
export const metadata = { title: 'การเงิน' }
export default async function Finance() {
  const actor = await pageActor('founder', '/admin/finance')
  const d = await readAs(actor, async tx => ({
    balances: await tx.q<{ account: string; amount: number }>('select account, sum(amount_satang)::bigint as amount from journal_lines group by account order by account'),
    recon: await tx.q('select * from reconciliations order by ran_at desc limit 5'),
    statements: await tx.q('select s.*, s.business_date::text as day, m.name from statements s join merchants m on m.id = s.merchant_id order by s.business_date desc, m.name limit 30'),
    payable: await tx.q(`select c.beneficiary_id, p.display_name, c.kind, sum(c.amount_satang) filter (where c.status = 'payable')::bigint as payable, sum(c.amount_satang) filter (where c.status in ('pending','eligible'))::bigint as waiting from commissions c join profiles p on p.id = c.beneficiary_id group by 1,2,3 order by 2`),
  }))
  return (
    <>
      <PageTitle title="การเงิน" action={<ReconcileButton />}>ระบบบันทึกและตรวจยอด แต่ไม่โอนเงิน โอนที่ธนาคารก่อนแล้วค่อยบันทึกเลขอ้างอิง</PageTitle>
      <div className="mb-4 grid gap-4 xl:grid-cols-3 xl:items-start">
        <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">ยอดคงเหลือตามบัญชี</h2><dl>{d.balances.map(b => <Row key={b.account} label={LEDGER_TH[b.account]}><Money satang={b.account === 'processor_clearing' ? b.amount : -b.amount} /></Row>)}</dl></Card>
        <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">กระทบยอดล่าสุด</h2>{d.recon.length ? <ul className="divide-y divide-line">{d.recon.map(r => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{dateTimeTh(r.ran_at)}<span className="block text-label text-muted">ตรวจ {r.payments_checked} รายการ</span></span>{r.mismatches ? <Badge tone="bad">ไม่ตรง {r.mismatches}</Badge> : <Badge tone="good">ตรงกันหมด</Badge>}</li>)}</ul> : <Empty title="ยังไม่เคยกระทบยอด" />}</Card>
        <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">ส่วนแบ่งคู่ค้า</h2>{d.payable.length ? <ul className="space-y-4">{d.payable.map(p => <li key={p.beneficiary_id + p.kind}><p className="font-medium">{p.display_name} · {p.kind === 'affiliate' ? 'Affiliate' : 'Agency'}</p><dl><Row label="รอครบกำหนด"><Money satang={p.waiting ?? 0} /></Row><Row label="พร้อมจ่าย" strong><Money satang={p.payable ?? 0} /></Row></dl>{(p.payable ?? 0) > 0 && <ReasonButton className="mt-1 w-full" label="บันทึกว่าโอนแล้ว" title={`บันทึกการโอนให้ ${p.display_name}`} description="ใช้หลังโอนที่ธนาคารและตรวจหลักฐานแล้ว ปุ่มนี้ไม่โอนเงิน" confirm="บันทึกเลขอ้างอิง" extra={{ name: 'externalRef', label: 'เลขอ้างอิงจากธนาคาร' }} url="/api/admin/commissions" body={{ beneficiaryId: p.beneficiary_id, expectedSatang: p.payable }} />}</li>)}</ul> : <Empty title="ยังไม่มีส่วนแบ่ง" />}</Card>
      </div>
      <h2 className="mb-2 text-[1.1875rem] font-semibold">รายงานรายวันแยกร้าน</h2>
      {d.statements.some(s => s.status === 'blocked') && <Notice tone="warn" className="mb-3">รายงานที่พักไว้จะปิดได้เมื่อยอดของร้านนั้นตรงกันทั้งหมด</Notice>}
      {d.statements.length ? <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{d.statements.map(s => <li key={s.id}><Card ops><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{s.name}<span className="block text-label font-normal text-muted">{fullDateTh(bangkokAt(s.day))}</span></h3><StatusBadge status={s.status} labels={STATEMENT_TH} /></div><dl><Row label="ค่าอาหาร"><Money satang={s.food_satang} /></Row><Row label="ค่าส่ง"><Money satang={s.delivery_satang} /></Row><Row label="ค่าบริการ"><Money satang={s.fee_satang} /></Row>{s.other_satang !== 0 && <Row label="ค่าเสียหายเตา"><Money satang={s.other_satang} /></Row>}<Row label="สุทธิร้าน" strong><Money satang={s.net_satang} /></Row></dl>
        {['draft', 'blocked'].includes(s.status) ? <ReasonButton className="mt-2 w-full" tone="herb" label="ตรวจแล้ว ปิดรอบ" title={`ปิดรอบ ${s.name}`} url={`/api/admin/statements/${s.id}`} body={{ action: 'approve', version: s.version }} /> : s.status === 'approved' ? <ReasonButton className="mt-2 w-full" label="บันทึกเลขอ้างอิงการโอน" title="บันทึกว่าโอนแล้ว" description="ปุ่มนี้ไม่โอนเงิน" extra={{ name: 'externalRef', label: 'เลขอ้างอิงจากธนาคาร' }} url={`/api/admin/statements/${s.id}`} body={{ action: 'record_paid', version: s.version }} /> : <p className="mt-2 text-label text-muted">อ้างอิง {s.external_ref}</p>}</Card></li>)}</ul> : <Empty title="ยังไม่มีรายงาน" />}
    </>
  )
}
