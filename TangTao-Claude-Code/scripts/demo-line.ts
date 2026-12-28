// Sends a correctly signed LINE webhook to the local demo, as the founder would from the private Ops OA.
// Usage: npm run demo:line -- "สรุปเมื่อวาน"
import { createHmac, randomUUID } from 'node:crypto'
import { DEMO_LINE_SECRET } from '../src/server/config'
import { LINE_FOUNDER } from '../src/server/demo/fixtures'

async function main() {
  const text = process.argv.slice(2).join(' ') || 'สรุปเมื่อวาน'
  const body = JSON.stringify({ destination: 'demo', events: [{ type: 'message', mode: 'active', timestamp: Date.now(), webhookEventId: randomUUID(), deliveryContext: { isRedelivery: false }, source: { type: 'user', userId: LINE_FOUNDER }, message: { type: 'text', id: '1', text } }] })
  const res = await fetch(`http://localhost:${process.env.PORT ?? 3000}/api/webhooks/line`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-line-signature': createHmac('sha256', DEMO_LINE_SECRET).update(body).digest('base64') }, body })
  console.log(res.status, await res.text())
  console.log('ดูคำตอบที่ /admin/grok และข้อความจำลองที่ /admin/jobs')
  if (!res.ok) process.exit(1)
}
void main()
