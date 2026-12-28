import { ReasonButton } from '@/components/action'
import { Badge, Card, Notice, PageTitle, Row } from '@/components/ui'
import { dateTimeTh } from '@/domain/time'
import { aiSpend } from '@/server/ai/chat'
import { config } from '@/server/config'
import { now, pageActor, readAs } from '@/server/page'
import { getDb } from '@/server/db'
import { BudgetForm, Chat, type ChatMessage } from './chat'
export const metadata = { title: 'ผู้ช่วย Grok' }
export default async function Grok() {
  const actor = await pageActor('founder', '/admin/grok')
  const at = await now()
  const d = await readAs(actor, async tx => ({ messages: (await tx.q('select id, conversation_id, author, source, body, meta, at from chat_messages where founder_id = $1 order by id desc limit 30', [actor.id])).reverse(), runs: await tx.q('select id, tool, level, status, error_code, at from tool_runs order by at desc, id limit 15'), stop: await tx.one('select stop_reason from app_settings') }))
  const spend = await (await getDb()).tx(tx => aiSpend(tx, at))
  const g = config().grok
  const used = spend.budget ? Math.min(100, Math.round((spend.spent / spend.budget) * 100)) : 0
  const usd = (m: number) => `$${(m / 1_000_000).toFixed(4)}`
  return (
    <>
      <PageTitle title="ผู้ช่วย Grok" action={spend.enabled ? <ReasonButton tone="danger" label="หยุด AI และข้อความอัตโนมัติ" title="หยุดระบบอัตโนมัติ" description="มีผลทันที ข้อความที่รอคิวจะถูกยกเลิก ร้านและการชำระเงินทำงานต่อ" confirm="หยุดเดี๋ยวนี้" url="/api/admin/settings" body={{ action: 'stop' }} /> : <ReasonButton tone="herb" label="เปิดระบบอีกครั้ง" title="เปิดระบบอัตโนมัติ" description="ต้องยืนยันตัวตน ข้อความที่ยกเลิกไปแล้วจะไม่ถูกส่ง" confirm="เปิดระบบ" url="/api/admin/settings" body={{ action: 'resume' }} />}>ถามข้อมูลหรือให้เตรียมข้อเสนอ การอนุมัติทำในคิวอนุมัติเท่านั้น</PageTitle>
      {!spend.enabled && <Notice tone="bad" title="หยุดอยู่" className="mb-4">{d.stop.stop_reason} · ยังถามรายงานคงที่ได้</Notice>}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start">
        <Chat messages={d.messages.map(m => ({ id: m.id, conversationId: m.conversation_id, author: m.author, source: m.source, body: m.body, meta: m.meta, at: dateTimeTh(m.at), sourceAt: m.meta?.sourceAt ? dateTimeTh(m.meta.sourceAt) : null })) as ChatMessage[]} />
        <div className="space-y-4">
          <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">งบและสถานะ</h2><dl><Row label="ตัวประมวลผล">{g.provider === 'xai' ? g.model : g.provider === 'mock' ? 'จำลอง (ไม่เรียก Grok จริง)' : 'ยังไม่ได้ตั้งค่า'}</Row><Row label="ใช้วันนี้"><span className="tnum">{usd(spend.spent)}</span></Row><Row label="เพดานต่อวัน"><span className="tnum">{usd(spend.budget)}</span></Row></dl><div role="progressbar" aria-label="สัดส่วนงบที่ใช้" aria-valuemin={0} aria-valuemax={100} aria-valuenow={used} className="my-2 h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-herb" style={{ width: `${used}%` }} /></div><p className="mb-3 text-label text-muted">ครบเพดานแล้วระบบใช้รายงานคงที่แทน</p><BudgetForm current={spend.budget} /></Card>
          <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">การใช้เครื่องมือล่าสุด</h2>{d.runs.length ? <ul className="divide-y divide-line">{d.runs.map(r => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0 break-all">{r.tool} <span className="text-label text-muted">{r.level} · {dateTimeTh(r.at)}</span></span>{r.status === 'succeeded' ? <Badge tone="good">สำเร็จ</Badge> : <Badge tone="bad">{r.status === 'denied' ? 'ไม่อนุญาต' : 'ไม่สำเร็จ'}</Badge>}</li>)}</ul> : <p className="text-muted">ยังไม่มีการเรียกเครื่องมือ</p>}</Card>
        </div>
      </div>
    </>
  )
}
