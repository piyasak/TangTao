import { ReasonButton } from '@/components/action'
import { Badge, Card, Empty, PageTitle, Row, StatusBadge } from '@/components/ui'
import { JOB_STATUS_TH } from '@/domain/labels'
import { dateTimeTh } from '@/domain/time'
import { pageActor, readAs } from '@/server/page'
import { SCHEDULE } from '@/server/services/jobs'
export const metadata = { title: 'งานอัตโนมัติ' }
const NAME: Record<string, string> = { payment_event: 'ผลการชำระเงิน', process_refund: 'คืนเงิน', refund_fee: 'คืนค่าบริการให้ร้าน', execute_proposal: 'ทำตามข้อเสนอที่อนุมัติ', expire_checkout: 'ปิดหน้าชำระที่หมดเวลา', daily_reconcile: 'กระทบยอด', morning_report: 'สรุปเช้า', deposit_reminder: 'เตือนมัดจำรออนุมัติ', close_day: 'ปิดรายงาน', founder_chat: 'แชตจาก LINE' }
export default async function Jobs() {
  const actor = await pageActor('founder', '/admin/jobs')
  const d = await readAs(actor, async tx => ({
    dead: await tx.q(`select id, 'jobs' as t, kind as name, last_error, attempts, replays, created_at from jobs where status = 'dead' union all select id, 'outbox', template, last_error, attempts, replays, created_at from outbox where status = 'dead' order by created_at desc limit 50`),
    jobs: await tx.q('select id, kind, status, attempts, run_at, last_error from jobs order by created_at desc, id limit 25'), out: await tx.q('select id, channel, template, body, status, last_error, created_at from outbox order by created_at desc, id limit 25'), tick: await tx.one('select last_tick_at from app_settings'),
  }))
  return (
    <>
      <PageTitle title="งานอัตโนมัติ">ลองใหม่อัตโนมัติสูงสุด 3 ครั้ง ถ้ายังไม่สำเร็จจะมารอที่นี่ · ตรวจตารางล่าสุด {d.tick.last_tick_at ? dateTimeTh(d.tick.last_tick_at) : 'ยังไม่เคย'}</PageTitle>
      <h2 className="mb-2 text-[1.1875rem] font-semibold">ล้มเหลวถาวร</h2>
      {d.dead.length ? <ul className="mb-6 space-y-3">{d.dead.map(j => <li key={j.id}><Card ops className="flex flex-wrap items-center justify-between gap-3 border-chili"><div className="min-w-0"><p className="font-semibold">{NAME[j.name] ?? j.name}</p><p className="text-label text-muted">{dateTimeTh(j.created_at)} · ลองแล้ว {j.attempts} ครั้ง · {j.last_error}</p></div><ReasonButton tone="herb" label="ทำซ้ำ" title="ทำงานนี้ซ้ำ" description="งานทุกชนิดมีเลขกันซ้ำ จึงไม่เกิดผลสองครั้ง" url={`/api/admin/jobs/${j.id}/replay`} body={{ table: j.t }} /></Card></li>)}</ul> : <div className="mb-6"><Empty title="ไม่มีงานที่ล้มเหลว" /></div>}
      <div className="grid gap-4 xl:grid-cols-3 xl:items-start">
        <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">ตารางเวลาไทย</h2><dl>{SCHEDULE.map(s => <Row key={s.kind} label={NAME[s.kind]}>{s.time.replace(':', '.')} น.</Row>)}</dl></Card>
        <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">งานล่าสุด</h2><ul className="divide-y divide-line">{d.jobs.map(j => <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{NAME[j.kind] ?? j.kind}<span className="block text-label text-muted">{dateTimeTh(j.run_at)}</span></span><StatusBadge status={j.status} labels={JOB_STATUS_TH} /></li>)}</ul></Card>
        <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">ข้อความล่าสุด</h2><ul className="divide-y divide-line">{d.out.map(m => <li key={m.id} className="py-2"><p className="line-clamp-3 whitespace-pre-line">{m.body}</p><p className="mt-1 flex flex-wrap items-center gap-2 text-label text-muted"><Badge tone="info">{m.channel === 'in_app' ? 'ในแอป' : m.channel === 'line_store' ? 'LINE ร้าน' : 'LINE ผู้ดูแล'}</Badge><StatusBadge status={m.status} labels={JOB_STATUS_TH} />{m.last_error}</p></li>)}</ul></Card>
      </div>
    </>
  )
}
