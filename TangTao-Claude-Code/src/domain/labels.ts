import type { OrderStatus } from './order-machine'
export const ORDER_STATUS_TH: Record<OrderStatus, string> = {
  awaiting_payment: 'รอชำระเงิน', awaiting_store: 'รอร้านรับออเดอร์', accepted: 'ร้านรับแล้ว', preparing: 'กำลังเตรียมอาหาร',
  ready: 'เตรียมเสร็จแล้ว', delivered: 'ส่งมอบแล้ว', cancelled: 'ยกเลิกแล้ว',
}
export const PAYMENT_STATUS_TH: Record<string, string> = { pending: 'รอตรวจสอบการชำระ', failed: 'ชำระไม่สำเร็จ', paid: 'ชำระแล้ว', partially_refunded: 'คืนเงินบางส่วน', refunded: 'คืนเงินครบแล้ว' }
export const HOLD_STATUS_TH: Record<string, string> = {
  held: 'ล็อกชั่วคราว', reserved: 'จองแล้ว', out: 'อยู่กับลูกค้า', inspecting: 'รอตรวจสภาพ', cleaning: 'กำลังทำความสะอาด', disputed: 'มีข้อพิพาท', released: 'พร้อมใช้', expired: 'หมดเวลาล็อก',
}
export const COMMISSION_TH: Record<string, string> = { pending: 'รอส่งมอบ', eligible: 'อยู่ในช่วงพัก 7 วัน', payable: 'พร้อมจ่าย', recorded_paid: 'บันทึกจ่ายแล้ว', reversed: 'ปรับคืน' }
export const MERCHANT_STATUS_TH: Record<string, string> = { draft: 'ร่าง', submitted: 'รอตรวจ', approved: 'อนุมัติแล้ว', changes_requested: 'ขอแก้ไข' }
export const PROPOSAL_STATUS_TH: Record<string, string> = { proposed: 'รออนุมัติ', approved: 'อนุมัติแล้ว', executing: 'กำลังทำงาน', succeeded: 'สำเร็จ', rejected: 'ปฏิเสธ', expired: 'หมดอายุ', failed: 'ล้มเหลว' }
export const PROPOSAL_ACTION_TH: Record<string, string> = { refund: 'คืนเงิน', campaign: 'แคมเปญ', store_pause: 'พักร้าน', resolve_dispute: 'ปิดข้อพิพาทเตา' }
export const JOB_STATUS_TH: Record<string, string> = { queued: 'รอคิว', running: 'กำลังทำ', sending: 'กำลังส่ง', succeeded: 'สำเร็จ', sent: 'ส่งแล้ว', dead: 'ล้มเหลวถาวร', cancelled: 'ยกเลิก' }
export const CATEGORY_TH: Record<string, string> = { grill: 'หมูกระทะ', shabu: 'ชาบู', jaew: 'แจ่วฮ้อน' }
export const CHANNEL_TH: Record<string, string> = { direct: 'ลิงก์ร้าน', marketplace: 'ตลาดกลาง', affiliate: 'ผู้แนะนำ' }
export const SEVERITY_TH: Record<number, string> = { 1: 'ด่วนที่สุด', 2: 'ด่วน', 3: 'ปกติ', 4: 'ติดตาม' }
export const STATEMENT_TH: Record<string, string> = { draft: 'รอผู้ดูแลตรวจ', blocked: 'พักตรวจยอด', approved: 'ปิดรอบแล้ว', recorded_paid: 'บันทึกโอนแล้ว' }
export const TICKET_STATUS: Record<string, string> = { open: 'รอตัดสินใจ', rechecking: 'กำลังตรวจซ้ำ', resolved: 'ปิดแล้ว' }
export const LEDGER_TH: Record<string, string> = { processor_clearing: 'เงินที่ผู้รับชำระถืออยู่', merchant_payable: 'ส่วนของร้าน', platform_revenue: 'รายได้แพลตฟอร์ม', affiliate_payable: 'ส่วนแบ่ง Affiliate', agency_payable: 'ส่วนแบ่ง Agency', deposit_liability: 'มัดจำที่ต้องคืน', suspense: 'เงินพักตรวจ' }
const AUDIT_TH: Record<string, string> = {
  'agency.followup': 'บันทึกการติดตามร้าน', 'ai.create_ticket': 'AI เปิดเคส', 'ai.draft_campaign': 'AI ร่างแคมเปญ', 'ai.enqueue_reminder': 'AI เตือนร้าน', 'auth.step_up': 'ยืนยันตัวตนซ้ำ', 'commission.recorded_paid': 'บันทึกการโอนส่วนแบ่ง', 'job.replayed': 'ทำงานอัตโนมัติซ้ำ',
  'refund.succeeded': 'คืนเงินสำเร็จ', 'merchant.approve': 'อนุมัติร้าน', 'merchant.request_changes': 'ขอให้ร้านแก้ไข', 'order.accept': 'รับออเดอร์', 'order.prepare': 'เริ่มเตรียม', 'order.ready': 'เตรียมเสร็จ', 'order.deliver': 'ส่งมอบ', 'order.dispatch': 'เลือกวิธีส่ง', 'order.reject': 'ปฏิเสธออเดอร์', 'order.cancel': 'ยกเลิกออเดอร์',
  'proposal.refund.created': 'เสนอคืนเงิน', 'proposal.resolve_dispute.created': 'เสนอผลข้อพิพาท', 'proposal.store_pause.created': 'เสนอพักร้าน', 'proposal.campaign.created': 'เสนอแคมเปญ', 'proposal.approved': 'อนุมัติข้อเสนอ', 'proposal.rejected': 'ปฏิเสธข้อเสนอ', 'proposal.executing': 'เริ่มทำตามข้อเสนอ', 'proposal.succeeded': 'ทำตามข้อเสนอสำเร็จ', 'proposal.expired': 'ข้อเสนอหมดอายุ', 'proposal.failed': 'ทำตามข้อเสนอไม่สำเร็จ',
  'return.receive': 'รับเตาคืน', 'return.inspect': 'ตรวจสภาพเตา', 'return.clean': 'ทำความสะอาดเตา', 'settings.stop': 'หยุด AI และข้อความอัตโนมัติ', 'settings.resume': 'เปิดระบบอัตโนมัติ', 'settings.ai_budget': 'ปรับเพดานงบ AI', 'settings.unpause_store': 'ให้ร้านรับออเดอร์อีกครั้ง',
  'statement.approve': 'ปิดรอบรายงาน', 'statement.record_paid': 'บันทึกการโอนให้ร้าน', 'store.profile': 'แก้ข้อมูลร้าน', 'store.menu': 'แก้เมนู', 'store.slot': 'แก้รอบขาย', 'store.stove': 'แก้รายการเตา', 'store.open': 'เปิดหรือปิดรับออเดอร์', 'store.submit': 'ส่งร้านให้ตรวจ', 'ticket.recheck': 'ส่งตรวจซ้ำ', 'ticket.resolve': 'ปิดเคส', 'ticket.post_missing_deposit': 'บันทึกมัดจำที่ตกหล่น',
}
export const auditTh = (a: string) => AUDIT_TH[a] ?? a
/** What one AI answer costs a store. Approval brings 100, enough for 5 pictures; text is free so it never eats into them. */
export const AI_CREDITS = { text: 0, photo: 20 } as const
/** À la carte sections in the order a hot-pot menu is read. */
export const SECTIONS = ['pork', 'beef', 'meat', 'seafood', 'vegetable', 'noodle', 'sauce', 'drink', 'other'] as const
export type Section = (typeof SECTIONS)[number]
export const SECTION_TH: Record<Section, string> = { pork: 'หมู', beef: 'เนื้อวัว', meat: 'ไก่และอื่น ๆ', seafood: 'ทะเลและลูกชิ้น', vegetable: 'ผักและเห็ด', noodle: 'เส้น ข้าว ไข่', sauce: 'น้ำจิ้มและน้ำซุป', drink: 'เครื่องดื่ม', other: 'ของใช้และอื่น ๆ' }
