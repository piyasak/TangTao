import { mutation } from '@/server/http'
import { ticketAction, ticketInput } from '@/server/services/admin'
export const POST = mutation(ticketInput, ({ db, actor, body, params }) => ticketAction(db, actor, params.id!, body))
