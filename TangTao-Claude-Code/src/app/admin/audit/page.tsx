import Link from 'next/link'
import { Badge, buttonStyle, Empty, PageTitle } from '@/components/ui'
import { auditTh } from '@/domain/labels'
import { dateTimeTh } from '@/domain/time'
import { pageActor, readAs } from '@/server/page'
export const metadata = { title: 'ประวัติ' }
export default async function Audit({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  const actor = await pageActor('founder', '/admin/audit')
  const before = Number((await searchParams).before) || Number.MAX_SAFE_INTEGER
  const rows = await readAs(actor, tx => tx.q('select a.*, p.display_name from audit_log a left join profiles p on p.id = a.actor_id where a.id < $1 order by a.id desc limit 50', [before]))
  return <><PageTitle title="ประวัติ">แก้หรือลบไม่ได้ แม้แต่จากฐานข้อมูล</PageTitle>
    {rows.length ? <ul className="divide-y divide-line rounded-xl border border-line bg-white">{rows.map(a => <li key={a.id} className="p-4"><div className="flex flex-wrap items-center gap-2"><Badge tone={a.actor_type === 'ai' ? 'info' : 'idle'}>{a.actor_type === 'ai' ? 'AI' : (a.display_name ?? 'ระบบ')}</Badge><b className="font-semibold">{auditTh(a.action)}</b><span className="text-label text-muted">{dateTimeTh(a.at)}</span></div>{a.reason && <p>{a.reason}</p>}{(a.before_state || a.after_state) && <details><summary className="flex min-h-12 items-center text-label underline underline-offset-4">ดูสถานะก่อนและหลัง</summary><pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-xl bg-cream p-3 text-label">{JSON.stringify({ before: a.before_state, after: a.after_state }, null, 1)}</pre></details>}</li>)}</ul> : <Empty title="ไม่มีประวัติเพิ่มเติม" />}
    {rows.length === 50 && <Link className={`${buttonStyle({})} mt-4`} href={`/admin/audit?before=${rows.at(-1)!.id}`}>ดูก่อนหน้านี้</Link>}</>
}
