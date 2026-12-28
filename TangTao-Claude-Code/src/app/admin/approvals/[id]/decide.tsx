'use client'
import { useState } from 'react'
import { Busy, ErrorNote, useAction } from '@/components/action'
import { Button, Card, Field, inputStyle } from '@/components/ui'
export function Decide({ id, version, hash }: { id: string; version: number; hash: string }) {
  const [reason, setReason] = useState('')
  const { run, pending, error, dialog } = useAction()
  const send = (decision: 'approve' | 'reject') => run(`/api/approvals/${id}/decision`, { decision, version, payloadHash: hash, reason })
  return <Card ops className="space-y-3"><Field label="เหตุผลของการตัดสินใจ" hint="บันทึกในประวัติ แก้ภายหลังไม่ได้"><input className={inputStyle} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></Field><ErrorNote error={error} /><div className="grid gap-2 sm:grid-cols-2"><Button tone="herb" disabled={pending || reason.trim().length < 3} onClick={() => send('approve')}><Busy on={pending}>อนุมัติข้อเสนอนี้</Busy></Button><Button tone="danger" disabled={pending || reason.trim().length < 3} onClick={() => send('reject')}>ปฏิเสธ</Button></div>{dialog}</Card>
}
