import { mutation } from '@/server/http'
import { returnAction, returnInput } from '@/server/services/returns'
export const POST = mutation(returnInput, ({ db, actor, body, params }) => db.tx(tx => returnAction(tx, actor, params.id!, body)))
