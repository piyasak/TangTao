import { mutation } from '@/server/http'
import { readVisitor } from '@/server/session'
import { createOrder, orderInput } from '@/server/services/orders'
export const POST = mutation(orderInput, async ({ db, actor, body, req }) => {
  const visitor = await readVisitor()
  return db.tx(tx => createOrder(tx, actor, body, req.headers.get('idempotency-key') ?? '', visitor))
}, { status: 201 })
