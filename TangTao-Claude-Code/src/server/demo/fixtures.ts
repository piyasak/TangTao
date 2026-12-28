/** Fixed ids so tests, screenshots and the walkthrough always refer to the same people and stores. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const DEMO_START = '2026-12-28T16:00:00+07:00'
export const P = { ploy: id(1), nan: id(2), somchai: id(3), malee: id(4), beam: id(5), jane: id(6), founder: id(7), lek: id(8), new1: id(9) }
export const M = { lomwong: id(101), suan: id(102), jaew: id(103), lek: id(104), khrua: id(105) }
export const B = { lomwong: id(201), suan: id(202), jaew: id(203), lek: id(204), khrua: id(205) }
export const MENU = { grill: id(301), sauce: id(302), shabu: id(303), jaew: id(304), grillXl: id(305), khrua: id(306) }
export const LINK = { grill: id(401) }
export const LINE_FOUNDER = 'U00000000000000000000000000000demo'
export const PERSONAS = [
  { key: 'customer', id: P.ploy, label: 'ลูกค้า', name: 'พลอย', home: '/shop', about: 'สั่งอาหาร ยืมเตา ติดตามออเดอร์' },
  { key: 'customer2', id: P.nan, label: 'ลูกค้าคนที่สอง', name: 'น่าน', home: '/shop', about: 'ใช้ทดสอบเตาตัวสุดท้ายและการแยกข้อมูล' },
  { key: 'merchant', id: P.somchai, label: 'ร้านครัวล้อมวง', name: 'สมชาย', home: '/merchant', about: 'รับคิว เตรียมอาหาร ตรวจคืนเตา' },
  { key: 'merchant2', id: P.malee, label: 'ร้านชาบูบ้านสวน', name: 'มาลี', home: '/merchant', about: 'อีกร้านที่ไม่เกี่ยวข้องกัน มีเตาตัวเดียว' },
  { key: 'merchant3', id: P.lek, label: 'ร้านเตาเล็ก (ร้านใหม่)', name: 'เล็ก', home: '/merchant', about: 'ยังไม่มีเมนู ใช้ลองตั้งร้านและส่งตรวจ' },
  { key: 'agency', id: P.beam, label: 'Agency', name: 'บีม', home: '/agency', about: 'ดูแลร้านที่ได้รับมอบหมาย' },
  { key: 'affiliate', id: P.jane, label: 'Affiliate', name: 'เจน', home: '/affiliate', about: 'สร้างลิงก์และดูค่าตอบแทน' },
  { key: 'founder', id: P.founder, label: 'Founder', name: 'ผู้ดูแลแพลตฟอร์ม', home: '/admin', about: 'งานด่วน การเงิน และ Grok' },
] as const
export type PersonaKey = (typeof PERSONAS)[number]['key']
