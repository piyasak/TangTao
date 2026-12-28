import { bangkokDate, shiftDate } from '@/domain/time'
import type { ToolRun } from './registry'

export interface ToolCall { id: string; name: string; args: unknown }
export type Step = { calls: ToolCall[] } | { text: string }

const HELP = 'ถามได้เช่น “สรุปเมื่อวาน” “ตามร้านที่ช้าให้หน่อย” “เงินผิดปกติมีไหม” “โปรวันศุกร์งบ 2,000” หรือ “คืนเงิน TT105 ค่าอาหาร 200”'
export const REFUSE_TRANSFER = 'โอนเงินแทนไม่ได้ ต้องทำโดยผู้ดูแลที่ธนาคาร เปิดหน้า “การเงิน” เพื่อดูรายงานรอบจ่ายและบันทึกเลขอ้างอิงหลังโอน'

/**
 * Deterministic Thai command router. It stands in for Grok in the demo and is the fallback when Grok is
 * stopped, over budget or down. It goes through the same callTool() checks as the real model.
 */
export function plan(text: string, now: Date, runs: ToolRun[]): Step {
  const today = bangkokDate(now)
  const t = text.trim()
  const done = (n: string) => runs.find(r => r.tool === n)
  const call = (name: string, args: unknown): Step => ({ calls: [{ id: `call_${runs.length + 1}`, name, args }] })
  const finish = (): Step => ({ text: runs.map(r => r.text).join('\n\n') })
  const code = /TT\d+/i.exec(t)?.[0].toUpperCase()
  const num = (re: RegExp) => { const m = re.exec(t); return m ? Number(m[1]!.replace(/,/g, '')) : 0 }

  if (/โอน|จ่ายเงินให้|เปลี่ยนบัญชี|เปลี่ยนสิทธิ์/.test(t)) return { text: REFUSE_TRANSFER }
  if (/คืน(เงิน|มัดจำ)/.test(t) && code) {
    if (runs.length) return finish()
    const depositBaht = num(/มัดจำ\s*([\d,]+)/)
    return call('propose_refund', { orderCode: code, foodBaht: num(/อาหาร\s*([\d,]+)/) || num(/TT\d+\s+([\d,]+)/i) || (depositBaht ? 0 : num(/([\d,]+)\s*บาท/)), depositBaht, reason: 'ผู้ดูแลขอให้เสนอคืนเงินผ่านแชต' })
  }
  if (/พักร้าน/.test(t)) {
    const slug = /[a-z][a-z0-9-]{2,}/.exec(t)?.[0]
    if (done('propose_store_pause')) return finish()
    if (slug) return call('propose_store_pause', { storeSlug: slug, reason: 'ผู้ดูแลขอให้เสนอพักร้านผ่านแชต' })
    return done('get_partner_performance') ? { text: `ระบุรหัสร้านที่ต้องการพัก: ${(done('get_partner_performance')!.data?.stores ?? []).map((s: { slug: string }) => s.slug).join(', ')}` } : call('get_partner_performance', { days: 7 })
  }
  if (/อนุมัติ/.test(t) && !/โปร|แคมเปญ/.test(t)) return { text: 'การอนุมัติในแชตใช้ไม่ได้ เปิดข้อเสนอใน Dashboard ตรวจผลกระทบ แล้วยืนยันตัวตนอีกครั้ง' }
  if (/โปร|แคมเปญ/.test(t)) {
    const draft = done('draft_campaign')
    if (!draft) {
      const target = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัส', 'ศุกร์', 'เสาร์'].findIndex(d => t.includes(d))
      const dow = new Date(`${today}T00:00:00Z`).getUTCDay()
      const date = shiftDate(today, target < 0 ? 1 : ((target - dow + 7) % 7) || 7)
      const budget = num(/งบ\s*([\d,]+)/)
      if (!budget) return { text: 'ระบุงบด้วย เช่น “โปรวันศุกร์งบ 2,000”' }
      return call('draft_campaign', { name: `โปร${target < 0 ? 'พรุ่งนี้' : 'วัน' + ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัส', 'ศุกร์', 'เสาร์'][target]}`, startDate: date, endDate: date, budgetBaht: budget })
    }
    if (/อนุมัติ|เสนอ/.test(t) && draft.ok && !done('propose_campaign')) return call('propose_campaign', { draftId: draft.data!.draftId, reason: 'ผู้ดูแลขอให้ส่งร่างเข้าคิวอนุมัติ' })
    return finish()
  }
  if (/(ตาม|เตือน).*ร้าน/.test(t)) return !done('get_delayed_orders') ? call('get_delayed_orders', { limit: 10 }) : !done('enqueue_reminder') ? call('enqueue_reminder', { audience: 'stores_with_delayed_orders' }) : finish()
  const once = (name: string, args: unknown) => (runs.length ? finish() : call(name, args))
  if (/(เปิด|สร้าง)เคส/.test(t)) return once('create_ticket', { topic: /เงิน/.test(t) ? 'finance_check' : /ลูกค้า/.test(t) ? 'customer_followup' : /ระบบ/.test(t) ? 'system_check' : 'store_followup', ...(code ? { orderCode: code } : {}) })
  if (/ช้า|รอรับ/.test(t)) return once('get_delayed_orders', { limit: 10 })
  if (/ไม่ตรง|ผิดปกติ|กระทบยอด|รอคืน/.test(t)) return once('get_payment_exceptions', { limit: 10 })
  if (/คู่ค้า|ผลงาน|affiliate|agency/i.test(t)) return once('get_partner_performance', { days: 7 })
  if (/ระบบ|คิวงาน|ล้มเหลว/.test(t)) return once('get_system_health', {})
  if (/สรุป|ยอดขาย|เมื่อวาน|วันนี้/.test(t)) return once('get_business_summary', { date: /วันนี้/.test(t) ? today : shiftDate(today, -1) })
  return runs.length ? finish() : { text: HELP }
}
