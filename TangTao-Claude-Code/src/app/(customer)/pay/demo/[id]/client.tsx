'use client'
import { useRouter } from 'next/navigation'
import { ErrorNote, useAction } from '@/components/action'
import { Button } from '@/components/ui'
export function MockPay({ orderId }: { orderId: string }) {
  const router = useRouter()
  const { run, pending, error } = useAction()
  const pay = (outcome: string) => run('/api/demo', { action: 'pay', orderId, outcome }, { refresh: false, onOk: () => { router.push(`/orders/${orderId}?from=payment`); router.refresh() } })
  return <div className="space-y-3"><Button tone="chili" full disabled={pending} onClick={() => pay('success')}>จำลองว่าจ่ายสำเร็จ</Button><Button full disabled={pending} onClick={() => pay('fail')}>จำลองว่าจ่ายไม่สำเร็จ</Button><Button full disabled={pending} onClick={() => pay('duplicate')}>จำลองว่าแจ้งผลซ้ำสองครั้ง</Button><Button full disabled={pending} onClick={() => router.push(`/orders/${orderId}?from=payment`)}>กลับไปก่อนได้รับผล</Button><ErrorNote error={error} /></div>
}
