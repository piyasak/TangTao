import { mutation } from '@/server/http'
import { dispatchInput, dispatchOrder } from '@/server/services/orders'
export const POST = mutation(dispatchInput, ({ db, actor, body, params }) => db.tx(tx => dispatchOrder(tx, actor, params.id!, body)))
