import { mutation } from '@/server/http'
import { transitionInput, transitionOrder } from '@/server/services/orders'
export const POST = mutation(transitionInput, ({ db, actor, body, params }) => db.tx(tx => transitionOrder(tx, actor, params.id!, body)))
