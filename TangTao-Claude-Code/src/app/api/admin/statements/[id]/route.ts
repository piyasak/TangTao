import { mutation } from '@/server/http'
import { statementAction, statementInput } from '@/server/services/finance'
export const POST = mutation(statementInput, ({ db, actor, body, params }) => db.tx(tx => statementAction(tx, actor, params.id!, body)))
