import { mutation } from '@/server/http'
import { createQuote, quoteInput } from '@/server/services/orders'
export const POST = mutation(quoteInput, ({ db, actor, body }) => db.tx(tx => createQuote(tx, actor, body)), { status: 201 })
