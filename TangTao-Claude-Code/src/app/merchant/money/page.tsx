import { Card, Empty, Money, PageTitle, Row, Stat, StatusBadge } from '@/components/ui'
import { STATEMENT_TH } from '@/domain/labels'
import { bangkokAt, fullDateTh } from '@/domain/time'
import { pageActor, readAs } from '@/server/page'
import { BranchPicker, myBranch } from '../branch'
export const metadata = { title: 'รายได้ร้าน' }

export default async function MerchantMoney({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const actor = await pageActor('merchant', '/merchant/money')
  const q = (await searchParams).branch
  const d = await readAs(actor, async tx => {
    const { branch, all } = await myBranch(tx, actor, q)
    return { branch, all, rows: await tx.q('select *, business_date::text as day from statements where merchant_id = $1 order by business_date desc limit 31', [branch.merchant_id]), balance: await tx.one<{ net: number }>(`select coalesce(-sum(amount_satang), 0)::bigint as net from journal_lines where merchant_id = $1 and account = 'merchant_payable'`, [branch.merchant_id]) }
  })
  return (
    <>
      <BranchPicker all={d.all as never} current={d.branch.id} path="/merchant/money" />
      <PageTitle title="รายได้ร้าน">ตัวเลขมาจากบัญชีรายการ หักค่าบริการแพลตฟอร์มแล้ว แต่ยังไม่หักค่าประมวลผลชำระเงิน มัดจำไม่ใช่รายได้</PageTitle>
      <div className="mb-4 grid gap-4 sm:grid-cols-2"><Stat label="ยอดสะสมสุทธิของร้าน" value={<Money satang={d.balance.net} />} /><Stat label="รายงานที่ปิดแล้ว" value={d.rows.length} note="ปิดทุกวัน 22.30 น." /></div>
      {d.rows.length ? <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{d.rows.map(s => <li key={s.id}><Card ops><div className="mb-2 flex items-center justify-between gap-2"><h2 className="font-semibold">{fullDateTh(bangkokAt(s.day))}</h2><StatusBadge status={s.status} labels={STATEMENT_TH} /></div><dl><Row label="ค่าอาหาร"><Money satang={s.food_satang} /></Row><Row label="ค่าส่ง"><Money satang={s.delivery_satang} /></Row><Row label="ค่าบริการ"><Money satang={s.fee_satang} /></Row>{s.other_satang !== 0 && <Row label="ค่าเสียหายเตา"><Money satang={s.other_satang} /></Row>}<Row label="สุทธิ" strong><Money satang={s.net_satang} /></Row></dl>{s.external_ref && <p className="text-label text-muted">อ้างอิง {s.external_ref}</p>}</Card></li>)}</ul> : <Empty title="ยังไม่มีรายงาน">รายงานแรกจะออกหลังปิดวัน 22.30 น.</Empty>}
    </>
  )
}
