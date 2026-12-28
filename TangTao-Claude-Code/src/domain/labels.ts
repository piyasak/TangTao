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
