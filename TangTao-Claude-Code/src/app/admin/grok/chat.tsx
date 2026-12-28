'use client'
import { Send } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Busy, ErrorNote, useAction } from '@/components/action'
import { Badge, Button, buttonStyle, Card, Field, inputStyle } from '@/components/ui'
import { cn } from '@/lib/cn'
export interface ChatMessage { id: number; conversationId: string; author: 'founder' | 'assistant'; source: 'web' | 'line'; body: string; at: string; sourceAt: string | null; meta: { mode?: string; proposalId?: string | null; evidenceRefs?: string[]; tools?: { tool: string; level: string; ok: boolean }[] } }
const ASK = ['สรุปเมื่อวาน', 'ตามร้านที่ช้าให้หน่อย', 'เงินผิดปกติมีไหม', 'โปรวันศุกร์งบ 2,000', 'ระบบเป็นยังไงบ้าง']
export function Chat({ messages }: { messages: ChatMessage[] }) {
  const [text, setText] = useState('')
  const { run, pending, error } = useAction()
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }) }, [messages.length])
  const last = messages.findLast(m => m.source === 'web')?.conversationId
  // The text is cleared only after the server has it, so a failed send can be retried.
  const send = (t: string) => run('/api/ops/chat', { text: t, ...(last ? { conversationId: last } : {}) }, { onOk: () => setText('') })
  return (
    <Card ops className="flex flex-col gap-3">
      <div ref={log} role="log" aria-label="บทสนทนา" tabIndex={0} className="max-h-[60dvh] min-h-60 space-y-3 overflow-y-auto">
        {!messages.length && <p className="py-8 text-center text-muted">เริ่มจากคำถามด้านล่าง หรือพิมพ์เองได้เลย</p>}
        {messages.map(m => <div key={m.id} data-author={m.author} className={cn('max-w-[88%] rounded-xl p-3', m.author === 'founder' ? 'ml-auto w-fit bg-herb text-white' : 'bg-cream')}>
          <p className="whitespace-pre-wrap">{m.body}</p>
          {m.author === 'assistant' && <div className="mt-2 space-y-2 border-t border-line pt-2 text-label text-muted"><p>{m.meta.mode === 'mock' ? 'ตอบโดยตัวจำลอง' : m.meta.mode === 'fallback' ? 'รายงานคงที่' : 'ตอบโดย Grok'}{m.sourceAt ? ` · ข้อมูล ณ ${m.sourceAt}` : ''}</p>{!!m.meta.evidenceRefs?.length && <p className="break-all">อ้างอิง {m.meta.evidenceRefs.join(', ')}</p>}{!!m.meta.tools?.length && <p className="flex flex-wrap gap-1">{m.meta.tools.map((t, i) => <Badge key={i} tone={t.ok ? 'good' : 'bad'}>{t.tool}</Badge>)}</p>}{m.meta.proposalId && <Link href={`/admin/approvals/${m.meta.proposalId}`} className={buttonStyle({ tone: 'herb' })}>เปิดข้อเสนอเพื่อตรวจ</Link>}</div>}
          <p className={cn('mt-1 text-label', m.author === 'founder' ? 'text-white/85' : 'text-muted')}>{m.at}{m.source === 'line' ? ' · จาก LINE' : ''}</p>
        </div>)}
        {pending && <p role="status" className="text-muted">กำลังตรวจข้อมูล</p>}
      </div>
      <ul className="flex flex-wrap gap-2">{ASK.map(q => <li key={q}><Button disabled={pending} onClick={() => send(q)}>{q}</Button></li>)}</ul>
      <ErrorNote error={error} />
      <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); if (text.trim()) void send(text.trim()) }}><div className="min-w-0 flex-1"><Field label="ข้อความ"><input className={inputStyle} maxLength={1000} value={text} onChange={e => setText(e.target.value)} placeholder="เช่น คืนเงิน TT105 ค่าอาหาร 50" /></Field></div><Button type="submit" tone="herb" disabled={pending || !text.trim()} aria-label="ส่งข้อความ"><Busy on={pending}>{!pending && <Send aria-hidden className="size-5" />}</Busy></Button></form>
    </Card>
  )
}
export function BudgetForm({ current }: { current: number }) {
  const [v, setV] = useState(String(current / 1_000_000))
  const { run, pending, error, dialog } = useAction()
  return <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); void run('/api/admin/settings', { action: 'ai_budget', microUsd: Math.round(Number(v) * 1_000_000), reason: 'ปรับเพดานงบ AI' }) }}><div className="flex-1"><Field label="ตั้งเพดานใหม่ (USD)"><input className={inputStyle} type="number" min={0} max={50} step="0.01" required value={v} onChange={e => setV(e.target.value)} /></Field><ErrorNote error={error} /></div><Button type="submit" disabled={pending}>บันทึก</Button>{dialog}</form>
}
