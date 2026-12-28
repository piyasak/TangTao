'use client'
import { useState } from 'react'
import { Busy, ErrorNote, Sheet, useAction } from '@/components/action'
import { Button, Field, inputStyle, Notice } from '@/components/ui'
export function Outreach({ merchantId, name, missingMenu }: { merchantId: string; name: string; missingMenu: boolean }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(missingMenu ? `สวัสดีครับ ${name} ให้เราช่วยลงเมนูชุดแรกไหมครับ ใช้เวลาไม่นาน ส่งรูปเมนูกับราคาต่อคนมาได้เลย` : `สวัสดีครับ ${name} ช่วงนี้มีรอบไหนอยากเปิดเพิ่มไหมครับ เราช่วยตรวจเมนูและความจุให้ได้`)
  const [outcome, setOutcome] = useState('')
  const [copied, setCopied] = useState('')
  const { run, pending, error } = useAction()
  return (
    <>
      <Button full tone="herb" onClick={() => setOpen(true)}>เตรียมข้อความติดตาม</Button>
      <Sheet open={open} onOpenChange={setOpen} title={`ติดตาม ${name}`} description="แก้ข้อความได้ ระบบไม่ส่งให้ ต้องคัดลอกไปส่งเอง">
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); void run('/api/agency/followups', { merchantId, draft, ...(outcome ? { outcome } : {}) }, { onOk: () => setOpen(false) }) }}>
          <Field label="ข้อความ"><textarea className={inputStyle} rows={6} required maxLength={1000} value={draft} onChange={e => setDraft(e.target.value)} /></Field>
          <Button full onClick={async () => { try { await navigator.clipboard.writeText(draft); setCopied('คัดลอกแล้ว') } catch { setCopied('คัดลอกอัตโนมัติไม่ได้ เลือกข้อความแล้วคัดลอกเอง') } }}>คัดลอกข้อความ</Button>{copied && <p role="status" className="text-label">{copied}</p>}
          <Field label="ผลการติดตาม (ไม่บังคับ)"><input className={inputStyle} maxLength={200} value={outcome} onChange={e => setOutcome(e.target.value)} /></Field>
          <Notice>บันทึกนี้เก็บเป็นประวัติเท่านั้น ยังไม่มีข้อความถูกส่ง</Notice><ErrorNote error={error} /><Button type="submit" tone="herb" full disabled={pending}><Busy on={pending}>บันทึกว่าติดตามแล้ว</Busy></Button>
        </form>
      </Sheet>
    </>
  )
}
