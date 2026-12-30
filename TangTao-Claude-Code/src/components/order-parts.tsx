import { carrierTh } from '@/domain/carriers'
import { ORDER_STATUS_TH, PAYMENT_STATUS_TH, HOLD_STATUS_TH } from '@/domain/labels'
import { dateTimeTh } from '@/domain/time'
import type { Tx } from '@/server/db'

export interface TimelineEvent { id: number; kind: string; from_status: string | null; to_status: string | null; actor_role: string; reason: string | null; at: Date }
/** Everything here is read through the viewer's own row level security. */
export async function loadOrder(tx: Tx, id: string) {
  const o = await tx.maybe('select * from orders where id = $1', [id])
  if (!o) return null
  return {
    o, lines: await tx.q('select name, qty, unit_satang, line_satang from order_lines where order_id = $1 order by unit_satang desc', [id]),
    contact: await tx.maybe('select * from order_contacts where order_id = $1', [id]), payment: await tx.one('select * from payments where order_id = $1', [id]),
    hold: await tx.maybe('select * from holds where order_id = $1', [id]), ret: await tx.maybe('select * from returns where order_id = $1', [id]),
    refunds: await tx.q('select * from refunds where order_id = $1 order by created_at', [id]), events: await tx.q<TimelineEvent>('select * from order_events where order_id = $1 order by id', [id]),
    evidence: await tx.q('select id, created_at from evidence where order_id = $1 order by created_at', [id]),
  }
}
export type OrderBundle = NonNullable<Awaited<ReturnType<typeof loadOrder>>>
const ROLE_TH: Record<string, string> = { customer: 'ลูกค้า', merchant: 'ร้าน', system: 'ระบบ', provider: 'ผู้รับชำระเงิน', founder: 'ผู้ดูแล' }
const text = (e: TimelineEvent) => e.kind === 'status' ? ORDER_STATUS_TH[e.to_status as keyof typeof ORDER_STATUS_TH] : e.kind === 'payment' ? PAYMENT_STATUS_TH[e.to_status!] : e.kind === 'equipment' ? `เตา: ${HOLD_STATUS_TH[e.to_status!]}` : e.kind === 'refund' ? 'คืนเงินสำเร็จ' : e.kind === 'return_scheduled' ? `นัดคืนเตา ${dateTimeTh(e.reason!)}` : e.kind === 'dispatch' ? `ส่งโดย ${carrierTh(e.to_status)}` : e.kind === 'issue' ? 'แจ้งปัญหา' : e.kind
export function Timeline({ events }: { events: TimelineEvent[] }) {
  return <ol className="space-y-3 border-l-2 border-line pl-4">{events.map(e => <li key={e.id} className="relative before:absolute before:-left-[1.4rem] before:top-2 before:size-2.5 before:rounded-full before:bg-herb"><p className="font-medium">{text(e)}</p><p className="text-label text-muted">{dateTimeTh(e.at)} · {ROLE_TH[e.actor_role] ?? e.actor_role}{e.reason && e.kind !== 'return_scheduled' ? ` · ${e.reason}` : ''}</p></li>)}</ol>
}
export function EvidenceList({ items }: { items: { id: string }[] }) {
  if (!items.length) return null
  // eslint-disable-next-line @next/next/no-img-element -- private, authorised file; must not go through the image optimiser cache
  return <ul className="flex flex-wrap gap-2">{items.map((e, i) => <li key={e.id}><a href={`/api/evidence/${e.id}`} target="_blank" rel="noreferrer"><img src={`/api/evidence/${e.id}`} alt={`รูปหลักฐาน ${i + 1}`} className="size-24 rounded-xl border border-line object-cover" /></a></li>)}</ul>
}
