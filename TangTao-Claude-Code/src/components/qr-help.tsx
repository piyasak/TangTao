import { QrCode } from 'lucide-react'

/** What happens on the payment page, said before the customer leaves for it. */
export function QrHelp({ card }: { card: boolean }) {
  return (
    <div><p className="flex items-center gap-2 font-semibold"><QrCode aria-hidden className="size-5 shrink-0" />สแกน QR พร้อมเพย์{card && ' หรือจ่ายด้วยบัตร'}</p>
    <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-label"><li>กดปุ่มชำระ เลือก “พร้อมเพย์” (PromptPay)</li><li>ใส่อีเมลที่ใช้จริง เผื่อต้องแจ้งเรื่องคืนเงิน</li><li>สแกนด้วยแอปธนาคาร ถ้ามีมือถือเครื่องเดียว บันทึกภาพ QR แล้วเลือกรูปในแอปธนาคาร</li></ol><p className="mt-1 text-label text-muted">จ่ายครั้งเดียวพอ อย่าสแกน QR เดิมซ้ำ</p></div>
  )
}
