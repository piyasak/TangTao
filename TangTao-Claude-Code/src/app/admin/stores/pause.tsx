'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Busy, ErrorNote, Sheet, useAction } from '@/components/action'
import { Button, Field, inputStyle } from '@/components/ui'
export function PauseButton({ branchId, name }: { branchId: string; name: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const { run, pending, error } = useAction()
  return <><Button full onClick={() => setOpen(true)}>เสนอพักร้าน</Button><Sheet open={open} onOpenChange={setOpen} title={`พัก ${name}`} description="หยุดรับออเดอร์ใหม่ ออเดอร์ที่รับแล้วทำต่อ" side="center"><form className="space-y-3" onSubmit={e => { e.preventDefault(); void run<{ proposalId: string }>('/api/admin/proposals', { action: 'store_pause', payload: { branchId, pause: true }, reason }, { refresh: false, onOk: d => router.push(`/admin/approvals/${d.proposalId}`) }) }}><Field label="เหตุผล"><input className={inputStyle} required minLength={3} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></Field><ErrorNote error={error} /><Button type="submit" tone="herb" full disabled={pending}><Busy on={pending}>สร้างข้อเสนอเพื่อตรวจ</Busy></Button></form></Sheet></>
}
