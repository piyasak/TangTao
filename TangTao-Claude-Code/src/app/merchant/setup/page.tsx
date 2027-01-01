import { CheckCircle2, Circle } from 'lucide-react'
import { ActionButton } from '@/components/action'
import { MenuPhoto } from '@/components/menu-photo'
import { Badge, Card, Empty, Money, Notice, PageTitle, StatusBadge } from '@/components/ui'
import { CATEGORY_TH, MERCHANT_STATUS_TH, SECTION_TH, SECTIONS } from '@/domain/labels'
import { BANGKOK, pinOf } from '@/domain/geo'
import { bangkokAt, bangkokDate, dateTimeTh, dayTh, shiftDate, timeTh } from '@/domain/time'
import { creditsLeft } from '@/server/ai/menu'
import { config, isDemo } from '@/server/config'
import { getDb } from '@/server/db'
import { now, pageActor, readAs } from '@/server/page'
import { upcomingSlots } from '@/server/services/catalog'
import { readiness } from '@/server/services/partners'
import { BranchPicker, myBranch } from '../branch'
import { ALaCarteForm, MenuForm, MenuSwitch, ProfileForm, SlotForm, SlotRow, StoveForm } from './forms'
import { LineAlerts } from './line'

export const metadata = { title: 'ตั้งร้านและเมนู' }
export default async function Setup({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const actor = await pageActor('merchant', '/merchant/setup')
  const at = await now()
  const q = (await searchParams).branch
  const d = await readAs(actor, async tx => {
    const { branch, all } = await myBranch(tx, actor, q)
    return { branch, all, menus: await tx.q('select m.*, p.ai as photo_ai from menus m left join menu_photos p on p.id = m.photo_id where m.branch_id = $1 order by m.kind desc, m.active desc, m.price_satang', [branch.id]), stoves: await tx.q('select id, code, condition from equipment where branch_id = $1 order by code', [branch.id]), phones: await tx.q('select id, created_at from store_line_alerts where branch_id = $1 and active order by created_at, id', [branch.id]), credits: await creditsLeft(tx, branch.merchant_id), slots: await tx.q(`select id, starts_at, capacity, active from slots where branch_id = $1 and starts_at > $2 order by starts_at limit 200`, [branch.id, at]) }
  })
  const b = d.branch // already proven to be one of this member's branches
  const { ready, left } = await (await getDb()).tx(async tx => ({ ready: await readiness(tx, b.id), left: await upcomingSlots(tx, [b.id], at) }))
  const list: [keyof typeof ready, string][] = [['menu', 'มีชุดอาหารที่เปิดขายอย่างน้อยหนึ่งชุด'], ['slot', 'มีรอบขายข้างหน้า'], ['payment', 'ช่องทางรับเงินพร้อม (ผู้ดูแลเชื่อมให้)'], ['approved', 'ผู้ดูแลอนุมัติร้านแล้ว']]
  const url = `/api/merchant/${b.id}/config`
  const g = config().grok
  const ai = { text: g.provider !== 'disabled', photo: g.provider === 'mock' || !!g.imageModel, credits: d.credits, approved: b.merchant_status === 'approved' }
  const allSet = list.every(([k]) => ready[k])
  const days = Array.from({ length: 14 }, (_, i) => shiftDate(bangkokDate(at), i)).map((d): [string, string] => [d, dayTh(bangkokAt(d), at)])
  const rounds = [...new Set(d.slots.map(s => bangkokDate(new Date(s.starts_at))))].map(date => ({ date, slots: d.slots.filter(s => bangkokDate(new Date(s.starts_at)) === date) }))
  const day = ({ date, slots }: (typeof rounds)[number]) => <li key={date} className="py-3"><h3 className="font-semibold">{dayTh(bangkokAt(date), at)}</h3><ul>{slots.map(s => <SlotRow key={`${s.id}:${s.capacity}:${s.active}`} url={url} s={{ id: s.id, day: dayTh(s.starts_at, at), time: timeTh(s.starts_at), capacity: s.capacity, active: s.active, left: left.find(x => x.id === s.id)?.left ?? null }} />)}</ul></li>
  const [sets, singles] = [d.menus.filter(m => m.kind === 'set'), d.menus.filter(m => m.kind === 'addon')]
  const item = (m: (typeof d.menus)[number]) => {
    const row = { id: m.id, version: m.version, category: m.category, kind: m.kind, name: m.name, description: m.description, price: m.price_satang, per: m.price_per, grams: m.grams_per_person, active: m.active, section: m.section, photo: m.photo_id ? { id: m.photo_id, ai: m.photo_ai } : null }
    return <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">{row.photo && <MenuPhoto small photo={row.photo} name={m.name} />}<div className="min-w-40 flex-1"><p className="font-medium">{m.name}</p><p className="text-label text-muted"><Money satang={m.price_satang} /> {m.kind === 'set' ? `${m.price_per === 'set' ? 'ต่อชุด' : 'ต่อคน'} · ${CATEGORY_TH[m.category]} · ${m.grams_per_person.toLocaleString('en-US')} กรัม` : 'ต่อชิ้น'}</p>{!m.active && <Badge>ปิดขาย</Badge>}{!row.photo && <Badge tone="warn">ยังไม่มีรูป</Badge>}</div><div className="ml-auto flex shrink-0 gap-2"><MenuSwitch url={url} m={row} /><MenuForm key={m.version} url={url} ai={ai} m={row} /></div></li>
  }
  const codes = d.stoves.map(s => Number(/(\d+)\s*$/.exec(s.code)?.[1] ?? 0))
  const nextStove = `เตา ${String(Math.max(0, ...codes) + 1).padStart(2, '0')}`
  const profile = <ProfileForm url={url} b={{ version: b.version, name: b.name, phone: b.phone, address: b.address, fee: b.delivery_fee_satang, deposit: b.deposit_satang, delivery: b.delivery_enabled, pickup: b.pickup_enabled, returnTime: String(b.return_time).slice(0, 5), pin: pinOf(b), radiusM: b.delivery_radius_m, center: pinOf({ lat: b.area_lat, lng: b.area_lng }) ?? BANGKOK }} />
  return (
    <>
      <BranchPicker all={d.all as never} current={b.id} path="/merchant/setup" />
      <PageTitle title="ตั้งร้านและเมนู"><StatusBadge status={b.merchant_status} labels={MERCHANT_STATUS_TH} />{ai.text && ai.approved && <span className="ml-2">เครดิต AI เหลือ <b className="tnum">{d.credits}</b></span>}</PageTitle>
      {b.merchant_status === 'changes_requested' && <Notice tone="bad" title="ผู้ดูแลขอให้แก้ไข" className="mb-4">{b.review_reason}</Notice>}
      <div className="grid gap-4 xl:grid-cols-2">
        {!allSet && <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">พร้อมเปิดขายหรือยัง</h2><ul className="space-y-2">{list.map(([k, t]) => <li key={k} className="flex gap-2">{ready[k] ? <CheckCircle2 aria-label="เสร็จแล้ว" className="mt-0.5 size-5 shrink-0 text-herb" /> : <Circle aria-label="ยังไม่เสร็จ" className="mt-0.5 size-5 shrink-0 text-muted" />}{t}</li>)}</ul>
          {['draft', 'changes_requested'].includes(b.merchant_status) && <div className="mt-4"><ActionButton full url={url} body={{ action: 'submit' }}>ส่งให้ผู้ดูแลตรวจ</ActionButton></div>}</Card>}
        <Card ops><div className="mb-2 flex items-center justify-between gap-2"><h2 className="text-[1.1875rem] font-semibold">ชุดอาหาร</h2><MenuForm url={url} ai={ai} /></div>
          {sets.length ? <ul className="divide-y divide-line">{sets.map(item)}</ul> : <Empty title="ยังไม่มีเมนู">เริ่มจากชุดที่ขายดีที่สุดหนึ่งชุด</Empty>}</Card>
        <Card ops><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="text-[1.1875rem] font-semibold">สั่งแยก (à la carte)</h2><ALaCarteForm url={url} ai={ai} have={singles.map(m => m.name)} /></div>
          {singles.length ? SECTIONS.map(k => { const mine = singles.filter(m => m.section === k); return mine.length > 0 && <section key={k} className="mt-3"><h3 className="text-label font-semibold text-muted">{SECTION_TH[k]}</h3><ul className="divide-y divide-line">{mine.map(item)}</ul></section> }) : <Empty title="ยังไม่มีเมนูสั่งแยก">เช่น สามชั้น ผักรวม น้ำจิ้ม ลูกค้าเลือกเพิ่มจากชุดได้</Empty>}</Card>
        {config().line.storeAlerts && <Card ops><h2 id="line" className="mb-2 scroll-mt-4 text-[1.1875rem] font-semibold">แจ้งเตือนออเดอร์ทาง LINE</h2><LineAlerts url={`/api/merchant/${b.id}/line`} demo={isDemo()} phones={d.phones.map(p => ({ id: p.id, since: dateTimeTh(p.created_at) }))} /></Card>}
        <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">รอบขายและความจุ</h2><SlotForm url={url} days={days} />
          <ul className="mt-3 divide-y divide-line">{rounds.slice(0, 3).map(day)}</ul>
          {rounds.length > 3 && <details><summary className="flex min-h-12 items-center font-semibold underline underline-offset-4">ดูอีก {rounds.length - 3} วัน</summary><ul className="divide-y divide-line">{rounds.slice(3).map(day)}</ul></details>}</Card>
        <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">เตาให้ยืม</h2><ul className="mb-3 divide-y divide-line">{d.stoves.map(s => <li key={s.id} className="flex items-center justify-between gap-2 py-2"><span>{s.code}</span><span className="flex items-center gap-2">{s.condition === 'ready' ? <Badge tone="good">ใช้งาน</Badge> : s.condition === 'disputed' ? <Badge tone="bad">มีข้อพิพาท</Badge> : <Badge>เลิกใช้</Badge>}{s.condition !== 'disputed' && <ActionButton tone="plain" url={url} body={{ action: 'stove', id: s.id, retired: s.condition === 'ready' }}>{s.condition === 'ready' ? 'เลิกใช้' : 'ใช้อีกครั้ง'}</ActionButton>}</span></li>)}</ul><StoveForm key={nextStove} url={url} next={nextStove} /></Card>
        <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">ข้อมูลร้าน</h2>{allSet && pinOf(b) ? <><p>{b.phone} · ค่าส่ง <Money satang={b.delivery_fee_satang} /> · มัดจำเตา <Money satang={b.deposit_satang} /></p><details><summary className="flex min-h-12 items-center font-semibold underline underline-offset-4">แก้ไขข้อมูลร้าน</summary>{profile}</details></> : profile}</Card>
      </div>
    </>
  )
}
