import { ReasonButton } from '@/components/action'
import { Badge, Card, Money, PageTitle, Row, StatusBadge } from '@/components/ui'
import { MERCHANT_STATUS_TH } from '@/domain/labels'
import { pageActor, readAs } from '@/server/page'
import { PauseButton } from './pause'
export const metadata = { title: 'ร้านค้า' }
export default async function Stores() {
  const actor = await pageActor('founder', '/admin/stores')
  const rows = await readAs(actor, tx => tx.q(`select m.id, m.name, m.status, m.version, m.review_reason, m.contact_phone, b.id as branch_id, b.is_open, b.paused_by_ops, b.pause_reason, b.delivery_fee_satang, b.deposit_satang, a.name_th, pa.status as payment,
    (select count(*)::int from equipment where branch_id = b.id and condition <> 'retired') as stoves, (select json_agg(json_build_object('name', name, 'price', price_satang) order by price_satang) from menus where branch_id = b.id and active) as menus
    from merchants m join branches b on b.merchant_id = m.id join areas a on a.id = b.area_id left join merchant_payment_accounts pa on pa.merchant_id = m.id order by (m.status = 'submitted') desc, m.name`))
  return <><PageTitle title="ร้านค้า">ร้านที่รอตรวจอยู่บนสุด การเปลี่ยนบัญชีรับเงินทำนอกระบบนี้</PageTitle><ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{rows.map(s => <li key={s.branch_id} data-store={s.name}><Card ops className="flex h-full flex-col gap-2"><h2 className="text-[1.1875rem] font-semibold">{s.name}</h2><div className="flex flex-wrap gap-2"><StatusBadge status={s.status} labels={MERCHANT_STATUS_TH} />{s.paused_by_ops ? <Badge tone="bad">พักโดยผู้ดูแล</Badge> : s.is_open ? <Badge tone="good">เปิดขาย</Badge> : <Badge>ปิดอยู่</Badge>}</div>
    <dl className="text-label"><Row label="พื้นที่">{s.name_th}</Row><Row label="โทร"><a className="underline" href={`tel:${s.contact_phone}`}>{s.contact_phone}</a></Row><Row label="ช่องทางรับเงิน">{s.payment === 'ready' ? 'พร้อม' : 'ยังไม่พร้อม'}</Row><Row label="ค่าส่ง / มัดจำ"><Money satang={s.delivery_fee_satang} /> / <Money satang={s.deposit_satang} /></Row><Row label="เตา">{s.stoves}</Row></dl>
    <ul className="text-label">{(s.menus as { name: string; price: number }[] | null)?.map(m => <li key={m.name} className="flex justify-between gap-2"><span>{m.name}</span><Money satang={m.price} /></li>) ?? <li>ยังไม่มีเมนู</li>}</ul>{s.review_reason && <p className="text-label text-muted">บันทึกล่าสุด: {s.review_reason}</p>}{s.pause_reason && <p className="text-label text-chili">เหตุผลที่พัก: {s.pause_reason}</p>}
    <div className="mt-auto space-y-2">{s.status === 'submitted' && <div className="grid gap-2 sm:grid-cols-2"><ReasonButton tone="herb" label="อนุมัติร้าน" title={`อนุมัติ ${s.name}`} url={`/api/admin/merchants/${s.id}/review`} body={{ decision: 'approve', version: s.version }} /><ReasonButton label="ขอให้แก้ไข" title="ขอให้ร้านแก้ไข" description="ร้านจะเห็นเหตุผลนี้" url={`/api/admin/merchants/${s.id}/review`} body={{ decision: 'request_changes', version: s.version }} /></div>}
      {s.status === 'approved' && (s.paused_by_ops ? <ReasonButton tone="herb" className="w-full" label="ให้รับออเดอร์อีกครั้ง" title={`เปิด ${s.name} อีกครั้ง`} url="/api/admin/settings" body={{ action: 'unpause_store', branchId: s.branch_id }} /> : <PauseButton branchId={s.branch_id} name={s.name} />)}</div></Card></li>)}</ul></>
}
